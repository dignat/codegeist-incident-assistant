#!/usr/bin/env node
/**
 * Creates realistic sample incidents in Jira for testing the agent: issues,
 * linked follow-ups, comments that read like an incident channel, and status
 * transitions to a resolved state.
 *
 * Usage (Node 24, no dependencies). Put the three variables in app/.env or export them:
 *   JIRA_SITE=one-atlas-nsty.atlassian.net
 *   JIRA_EMAIL=you@example.com
 *   JIRA_API_TOKEN=...            # id.atlassian.com/manage-profile/security/api-tokens
 *
 *   node scripts/create-sample-incident.mjs              # lists projects
 *   node scripts/create-sample-incident.mjs ITO          # creates the main incident
 *   node scripts/create-sample-incident.mjs ITO --past   # creates 3 related past incidents (for playbooks)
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
const createPast = process.argv.includes('--past');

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

// ---------------------------------------------------------------------------
// Sample data. The main incident is the one to write a postmortem for. The
// past incidents share symptoms and fixes with it, so a playbook built from
// them has a real pattern to find (connection pool exhaustion after deploys).
// ---------------------------------------------------------------------------

const MAIN_INCIDENT = {
  summary: 'Checkout API returning 500 errors for EU customers',
  labels: ['incident', 'sev2', 'checkout', 'payments'],
  description: [
    'Customer checkout requests in the EU region are failing with HTTP 500.',
    'Detected by the checkout-error-rate alert at 09:12 UTC.',
    'Roughly 35% of EU checkout attempts failing; US and APAC unaffected.',
    'Suspected trigger: payments-service v4.18.0 deploy at 08:55 UTC.',
  ],
  comments: [
    '09:14 UTC - On-call acknowledged the alert. Checkout error rate at 35% in eu-west-1 only.',
    '09:21 UTC - Logs show "connection pool exhausted" from payments-service to the EU payments database.',
    '09:26 UTC - payments-service v4.18.0 was deployed at 08:55 UTC. It changed the DB pool config and the EU override was dropped, so the pool fell back to 5 connections instead of 50.',
    '09:31 UTC - Decision: roll back payments-service to v4.17.2 in eu-west-1.',
    '09:38 UTC - Rollback complete. Error rate dropping, now at 4%.',
    '09:47 UTC - Error rate back to baseline (0.2%). Monitoring for 30 minutes before closing.',
    '10:20 UTC - Stable for 30 minutes. Estimated impact: ~1,900 failed checkouts over 52 minutes. Support has been briefed. Follow-up created for config validation.',
  ],
  followUp: {
    summary: 'Validate per-region DB pool config in payments-service CI',
    description: 'Add a CI check that fails the build if a regional config override is missing.',
  },
};

const PAST_INCIDENTS = [
  {
    summary: 'Payments API timeouts during evening traffic peak',
    labels: ['incident', 'sev2', 'payments', 'database'],
    description: [
      '[Past incident, 2026-09-14] Payment authorisations timing out for ~20% of requests between 18:40 and 19:25 UTC.',
      'Alert: payments-latency-p99 above 5s.',
    ],
    comments: [
      '18:44 UTC - On-call paged. p99 latency 7s on payments-service, all regions.',
      '18:52 UTC - Dashboards show DB connection pool at 100% utilisation and threads waiting on connections.',
      '18:58 UTC - Traffic is 2.3x normal due to a marketing campaign. Pool size (40) was sized for normal load.',
      '19:05 UTC - Mitigation: scaled payments-service from 6 to 12 pods to spread load, and raised pool max to 60 via config hotfix.',
      '19:25 UTC - Latency back to normal. Impact: ~3,100 failed or retried payments over 45 minutes.',
      'Root cause: connection pool sized for baseline traffic; no alert on pool saturation.',
    ],
    followUp: {
      summary: 'Alert when payments DB connection pool utilisation exceeds 80%',
      description: 'Add a pool-saturation alert so we see exhaustion before latency spikes.',
    },
  },
  {
    summary: 'Order service 503s after config deploy dropped DB pool override',
    labels: ['incident', 'sev3', 'orders', 'database', 'deploy'],
    description: [
      '[Past incident, 2026-10-03] order-service returning 503 in us-east-1 after v2.9.0 deploy at 14:02 UTC.',
      'Alert: order-service-5xx-rate.',
    ],
    comments: [
      '14:09 UTC - On-call acknowledged. 503 rate 18% in us-east-1 only.',
      '14:15 UTC - Logs: "Timeout waiting for connection from pool". Pool max is 10, expected 40.',
      '14:19 UTC - v2.9.0 moved config to a new file format and the us-east-1 override was not migrated.',
      '14:22 UTC - Rolled back order-service to v2.8.4.',
      '14:30 UTC - 5xx rate back to baseline. Impact: ~600 failed order submissions over 28 minutes.',
      'Root cause: regional config override lost during config format migration; no validation of effective config at deploy time.',
    ],
    followUp: {
      summary: 'Log effective DB pool size at service startup',
      description: 'Print the resolved pool settings on startup so missing overrides are visible immediately.',
    },
  },
  {
    summary: 'Checkout latency spike caused by long-running reporting query',
    labels: ['incident', 'sev3', 'checkout', 'database'],
    description: [
      '[Past incident, 2026-11-11] Checkout p95 latency rose from 300ms to 4s for 35 minutes starting 10:05 UTC.',
      'Alert: checkout-latency-p95.',
    ],
    comments: [
      '10:09 UTC - On-call paged. Checkout slow in all regions, no errors yet.',
      '10:16 UTC - DB connection pool near exhaustion; connections held by slow queries.',
      '10:21 UTC - Found a new finance reporting job running a full-table scan on the primary payments database.',
      '10:24 UTC - Killed the reporting query and paused the job.',
      '10:40 UTC - Latency normal. Impact: slower checkouts, ~150 abandoned carts estimated.',
      'Root cause: reporting job pointed at the primary instead of the read replica, starving the checkout connection pool.',
    ],
    followUp: {
      summary: 'Move finance reporting jobs to the read replica',
      description: 'Point all reporting workloads at the read replica and block them on the primary.',
    },
  },
];

// ---------------------------------------------------------------------------

// No project given: list projects so the user can pick one.
if (!projectKey || projectKey.startsWith('--')) {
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
const incidentType = pick('incident') || pick('bug') || pick('task') || types[0];
const taskType = pick('task') || incidentType;
if (!incidentType) throw new Error(`No usable issue types in project ${projectKey}.`);
console.log(`Using issue type: ${incidentType.name}`);

const specs = createPast ? PAST_INCIDENTS : [MAIN_INCIDENT];
for (const spec of specs) {
  const key = await createIncident(spec);
  console.log(`Done: ${base}/browse/${key}\n`);
}

/** Create one incident with comments, a linked follow-up, and a resolved status. */
async function createIncident(spec) {
  const incident = await jira('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: incidentType.id },
        summary: spec.summary,
        labels: spec.labels,
        description: adf(spec.description.join('\n')),
      },
    }),
  });
  console.log(`Created incident ${incident.key}: ${spec.summary}`);

  // Times are in the comment text because the API cannot backdate comments.
  for (const text of spec.comments) {
    await jira(`/rest/api/3/issue/${incident.key}/comment`, { method: 'POST', body: JSON.stringify({ body: adf(text) }) });
  }
  console.log(`  Added ${spec.comments.length} comments`);

  const followUp = await jira('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: taskType.id },
        summary: spec.followUp.summary,
        description: adf(spec.followUp.description),
      },
    }),
  });
  try {
    await jira('/rest/api/3/issueLink', {
      method: 'POST',
      body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: incident.key }, outwardIssue: { key: followUp.key } }),
    });
    console.log(`  Created and linked follow-up ${followUp.key}`);
  } catch (error) {
    console.warn(`  Created follow-up ${followUp.key} but could not link it: ${error.message}`);
  }

  await walkWorkflow(incident.key);
  return incident.key;
}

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
    console.log(`  Moved to "${next.to.name}"`);
    if (next.to.statusCategory?.key === 'done') break;
  }
}
