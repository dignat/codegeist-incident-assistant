#!/usr/bin/env node
/**
 * Creates a realistic sample incident in Jira for testing the postmortem agent:
 * an issue, a linked follow-up issue, a series of comments that read like an
 * incident channel, and status transitions.
 *
 * Usage (Node 24, no dependencies). Put the three variables in app/.env or export them:
 *   export JIRA_SITE=elizkatami.atlassian.net
 *   export JIRA_EMAIL=you@example.com
 *   export JIRA_API_TOKEN=...            # id.atlassian.com/manage-profile/security/api-tokens
 *   node scripts/create-sample-incident.mjs            # lists projects
 *   node scripts/create-sample-incident.mjs PROJKEY    # creates the incident
 *
 * Credentials are read from the environment only and never written anywhere.
 */

// Node does not read .env automatically; load it from the app root if present.
// Variables already set in the shell take precedence.
import { existsSync } from 'node:fs';
const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
const projectKey = process.argv[2];

if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN first (see the header of this file).');
  process.exit(1);
}

const base = `https://${JIRA_SITE.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`;

const jira = async (path, options = {}) => {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${path} -> HTTP ${response.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
};

// Plain text -> minimal Atlassian Document Format, one paragraph per line.
const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) => ({
    type: 'paragraph',
    content: line ? [{ type: 'text', text: line }] : [],
  })),
});

// No project given: list projects so the user can pick one.
if (!projectKey) {
  const projects = await jira('/rest/api/3/project/search?maxResults=50');
  console.log('Projects on this site (run again with a key):');
  for (const p of projects.values) console.log(`  ${p.key}\t${p.name}`);
  process.exit(0);
}

// Prefer an "Incident" or "Bug" issue type; fall back to whatever exists.
const meta = await jira(`/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
const types = (meta.issueTypes || meta.values || []).filter((t) => !t.subtask);
// Service Management names built-in types like "[System] Incident".
const pick = (name) => types.find((t) => t.name.replace(/^\[system\]\s*/i, '').toLowerCase() === name);
const issueType = pick('incident') || pick('bug') || pick('task') || types[0];
if (!issueType) throw new Error(`No usable issue types in project ${projectKey}.`);
console.log(`Using issue type: ${issueType.name}`);

const incident = await jira('/rest/api/3/issue', {
  method: 'POST',
  body: JSON.stringify({
    fields: {
      project: { key: projectKey },
      issuetype: { id: issueType.id },
      summary: 'Checkout API returning 500 errors for EU customers',
      labels: ['incident', 'sev2', 'checkout'],
      description: adf(
        [
          'Customer checkout requests in the EU region are failing with HTTP 500.',
          'Detected by the checkout-error-rate alert at 09:12 UTC.',
          'Roughly 35% of EU checkout attempts failing; US and APAC unaffected.',
          'Suspected trigger: payments-service v4.18.0 deploy at 08:55 UTC.',
        ].join('\n')
      ),
    },
  }),
});
console.log(`Created incident ${incident.key}`);

// Comments read like an incident channel; times are in the text because the
// API cannot backdate comments.
const comments = [
  '09:14 UTC - On-call acknowledged the alert. Checkout error rate at 35% in eu-west-1 only.',
  '09:21 UTC - Logs show "connection pool exhausted" from payments-service to the EU payments database.',
  '09:26 UTC - payments-service v4.18.0 was deployed at 08:55 UTC. It changed the DB pool config and the EU override was dropped, so the pool fell back to 5 connections instead of 50.',
  '09:31 UTC - Decision: roll back payments-service to v4.17.2 in eu-west-1.',
  '09:38 UTC - Rollback complete. Error rate dropping, now at 4%.',
  '09:47 UTC - Error rate back to baseline (0.2%). Monitoring for 30 minutes before closing.',
  '10:20 UTC - Stable for 30 minutes. Estimated impact: ~1,900 failed checkouts over 52 minutes. Support has been briefed. Follow-up created for config validation.',
];
for (const text of comments) {
  await jira(`/rest/api/3/issue/${incident.key}/comment`, { method: 'POST', body: JSON.stringify({ body: adf(text) }) });
}
console.log(`Added ${comments.length} comments`);

// Linked follow-up issue.
const followUp = await jira('/rest/api/3/issue', {
  method: 'POST',
  body: JSON.stringify({
    fields: {
      project: { key: projectKey },
      issuetype: { id: (pick('task') || issueType).id },
      summary: 'Validate per-region DB pool config in payments-service CI',
      description: adf('Add a CI check that fails the build if a regional config override is missing.'),
    },
  }),
});
try {
  await jira('/rest/api/3/issueLink', {
    method: 'POST',
    body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: incident.key }, outwardIssue: { key: followUp.key } }),
  });
  console.log(`Created and linked follow-up ${followUp.key}`);
} catch (error) {
  console.warn(`Created follow-up ${followUp.key} but could not link it: ${error.message}`);
}

// Walk the incident through the workflow (e.g. To Do -> In Progress -> Done)
// so the status history has entries. Workflows differ, so we just take the
// next available forward transition a few times.
await walkWorkflow(incident.key);

console.log(`\nDone: ${base}/browse/${incident.key}`);

/**
 * Workflows differ per project (software vs service management), so instead
 * of matching status names we use status categories: visit new "in progress"
 * statuses first, then finish on a "done" status.
 */
async function walkWorkflow(issueKey) {
  const visited = new Set();
  for (let step = 0; step < 6; step++) {
    const { transitions } = await jira(`/rest/api/3/issue/${issueKey}/transitions`);
    // Skip side-tracks like "Pending on reporter", "Backlog" or "Cancelled".
    const fresh = transitions.filter(
      (t) => !visited.has(t.to.name) && !/pending|waiting|backlog|cancel/i.test(`${t.name} ${t.to.name}`)
    );
    const isDone = (t) => t.to.statusCategory?.key === 'done';
    const isActive = (t) => t.to.statusCategory?.key === 'indeterminate';
    // Prefer resolving once the issue has been "in progress" at least once.
    const next = visited.size > 0 ? fresh.find(isDone) || fresh.find(isActive) : fresh.find(isActive) || fresh.find(isDone);
    if (!next) break;
    await jira(`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: next.id } }) });
    visited.add(next.to.name);
    console.log(`Moved to "${next.to.name}"`);
    if (next.to.statusCategory?.key === 'done') break;
  }
}
