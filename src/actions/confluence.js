import api, { route } from '@forge/api';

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

/** Rovo action: create-postmortem-page. */
export const createPostmortemPage = async (payload) => {
  const { spaceKey, issueKey, title, summary, impact, timeline, rootCause, actionItems } = payload;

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

  const body = [
    `<p><strong>Incident:</strong> ${escapeXml(issueKey)}</p>`,
    '<h2>Summary</h2>', paragraphs(summary),
    '<h2>Impact</h2>', paragraphs(impact),
    '<h2>Timeline</h2>', bulletList(timeline),
    '<h2>Root cause and contributing factors</h2>', paragraphs(rootCause),
    '<h2>Action items</h2>', bulletList(actionItems),
  ].join('');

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
