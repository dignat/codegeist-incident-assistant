import api, { route } from '@forge/api';
import { resolveIssueKey } from './jira';

/**
 * Text from the LLM goes into Confluence storage format (XHTML), so every
 * value must be escaped to stop it from injecting markup.
 */
const escapeXml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const paragraphs = (text) =>
  String(text || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeXml(line)}</p>`)
    .join('');

// Lines may arrive as "- item" or "1. item"; strip the marker.
const bulletList = (text) => {
  const items = String(text || '')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return items.length ? `<ul>${items.map((i) => `<li>${escapeXml(i)}</li>`).join('')}</ul>` : '<p>None</p>';
};

/** Rovo action: list-confluence-spaces. */
export const listConfluenceSpaces = async (payload) => {
  const response = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=50`);
  if (!response.ok) {
    return { error: `Could not list Confluence spaces (HTTP ${response.status}). Confluence may not be connected to this app yet.` };
  }

  const { results = [] } = await response.json();
  const query = (payload.query || '').toLowerCase();

  return results
    .filter((s) => !query || s.name.toLowerCase().includes(query) || s.key.toLowerCase().includes(query))
    .map((s) => ({ key: s.key, name: s.name }));
};

/**
 * Create a Confluence page from storage-format XHTML. Shared by the
 * postmortem and playbook actions. Runs as the user, so Confluence checks
 * that they may create pages in the space.
 */
const createPage = async (spaceKey, title, body) => {
  // The v2 pages API needs the numeric space id, so look it up by key.
  const spaceResponse = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
  if (!spaceResponse.ok) {
    return { error: `Could not look up space ${spaceKey} (HTTP ${spaceResponse.status}).` };
  }
  const space = (await spaceResponse.json()).results?.[0];
  if (!space) {
    return { error: `No Confluence space with key ${spaceKey} was found, or the user cannot see it.` };
  }

  const createResponse = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId: space.id,
      status: 'current',
      title,
      body: { representation: 'storage', value: body },
    }),
  });

  if (!createResponse.ok) {
    const detail = await createResponse.text();
    return { error: `Confluence refused to create the page (HTTP ${createResponse.status}): ${detail.slice(0, 300)}` };
  }

  const page = await createResponse.json();
  return {
    pageId: page.id,
    title: page.title,
    url: page._links?.base && page._links?.webui ? `${page._links.base}${page._links.webui}` : null,
  };
};

/**
 * The LLM supplies the issue key and can get it wrong (for example a key
 * from earlier in the chat). Confirm it exists in Jira and fall back to the
 * issue the user is viewing; return null if neither resolves.
 */
const verifyIssue = async (payload) => {
  const candidates = [resolveIssueKey(payload), payload.context?.jira?.issueKey]
    .filter(Boolean)
    .map(String);
  for (const key of [...new Set(candidates)]) {
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`);
    if (response.ok) {
      const issue = await response.json();
      const siteUrl = payload.context?.jira?.url ? new URL(payload.context.jira.url).origin : null;
      return { key: issue.key, url: siteUrl ? `${siteUrl}/browse/${issue.key}` : null };
    }
  }
  return null;
};

/** Rovo action: create-postmortem-page. */
export const createPostmortemPage = async (payload) => {
  const { spaceKey, summary, impact, timeline, rootCause, actionItems } = payload;

  const issue = await verifyIssue(payload);
  if (!issue) {
    return { error: `Issue ${payload.issueKey} was not found on this site. Call get-incident-details again and use the key it returns.` };
  }
  // Correct the key in the title too if the agent used a wrong one.
  const title = payload.issueKey && payload.issueKey !== issue.key
    ? String(payload.title).split(payload.issueKey).join(issue.key)
    : payload.title;

  const incidentRef = issue.url
    ? `<a href="${escapeXml(issue.url)}">${escapeXml(issue.key)}</a>`
    : escapeXml(issue.key);

  const body = [
    `<p><strong>Incident:</strong> ${incidentRef}</p>`,
    '<h2>Summary</h2>', paragraphs(summary),
    '<h2>Impact</h2>', paragraphs(impact),
    '<h2>Timeline</h2>', bulletList(timeline),
    '<h2>Root cause and contributing factors</h2>', paragraphs(rootCause),
    '<h2>Action items</h2>', bulletList(actionItems),
  ].join('');

  return createPage(spaceKey, title, body);
};

/** Rovo action: create-playbook-page. */
export const createPlaybookPage = async (payload) => {
  const { spaceKey, title, appliesTo, firstChecks, diagnosis, fixes, escalation, prevention, sourceIncidents } = payload;

  const body = [
    '<p><em>Generated from past resolved incidents. Review before relying on it in production.</em></p>',
    '<h2>When to use this playbook</h2>', paragraphs(appliesTo),
    '<h2>First checks (first 5 minutes)</h2>', bulletList(firstChecks),
    '<h2>Diagnosis</h2>', bulletList(diagnosis),
    '<h2>Proven fixes</h2>', bulletList(fixes),
    '<h2>Escalation</h2>', bulletList(escalation),
    '<h2>Prevention</h2>', bulletList(prevention),
    '<h2>Based on these incidents</h2>', bulletList(sourceIncidents),
  ].join('');

  return createPage(spaceKey, title, body);
};
