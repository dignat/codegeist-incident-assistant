import api, { route } from '@forge/api';
import { adfToText } from './adf';
import { resolveIssueKey } from './jira';

const MAX_RESULTS = 10;

// Common words that add noise to a text search.
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'not', 'into', 'over',
  'after', 'when', 'error', 'errors', 'issue', 'incident', 'customers', 'users', 'returning',
]);

/**
 * Values from the LLM end up inside a JQL string. Keep only letters, digits,
 * dots and dashes so nothing can break out of the quoted value or add
 * operators to the query.
 */
const sanitizeJqlText = (text = '') =>
  String(text).replace(/[^\p{L}\p{N}.\- ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]+$/;
const LABEL_PATTERN = /^[A-Za-z0-9_.-]+$/;

/** Turn an issue summary into a handful of search keywords. */
const keywordsFrom = (summary = '') =>
  [...new Set(
    summary
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3 && !STOP_WORDS.has(word))
  )].slice(0, 6);

const truncate = (text, max) => (text && text.length > max ? `${text.slice(0, max)}…` : text);

/**
 * Rovo action: find-similar-incidents.
 * Finds resolved incidents either by a topic the user typed or by similarity
 * to an issue (the one passed in, or the one the user is viewing).
 * Results are condensed to stay well under the 5 MB action limit.
 */
export const findSimilarIncidents = async (payload) => {
  const topic = sanitizeJqlText(payload.topic);
  // The reference incident is excluded from results and sets the default
  // project. Without a topic, its summary and labels drive the search.
  const referenceKey = resolveIssueKey(payload);

  let searchText = topic;
  let labels = [];
  let projectKey = (payload.projectKey || '').trim().toUpperCase();

  if (referenceKey && (!searchText || !projectKey)) {
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${referenceKey}?fields=summary,labels,project`);
    if (!response.ok) {
      return { error: `Could not read ${referenceKey} (HTTP ${response.status}).` };
    }
    const reference = await response.json();
    projectKey = projectKey || reference.fields.project?.key || '';
    if (!searchText) {
      searchText = keywordsFrom(reference.fields.summary).join(' ');
      // Skip labels that every incident carries (incident, sev1...) - they match everything.
      labels = (reference.fields.labels || []).filter(
        (l) => LABEL_PATTERN.test(l) && !/^(sev\d|p\d|incident|outage|bug)$/i.test(l)
      );
    }
  }

  if (!searchText && labels.length === 0) {
    return { error: 'Need a topic or an incident to compare against. Ask the user what kind of incident the playbook is for.' };
  }

  // Build the JQL from validated pieces only.
  const base = ['statusCategory = Done'];
  if (PROJECT_KEY_PATTERN.test(projectKey)) base.push(`project = "${projectKey}"`);
  if (referenceKey) base.push(`key != "${referenceKey}"`);

  const labelClause = labels.length ? `labels in (${labels.map((l) => `"${l}"`).join(', ')})` : null;
  const terms = searchText.split(' ').filter(Boolean);

  // Jira's `text ~ "a b c"` needs every word to match. Start with that for
  // precise results; if it finds fewer than 3, add matches on any single word.
  const attempts = [
    [terms.length ? `text ~ "${terms.join(' ')}"` : null, labelClause],
    terms.length > 1 ? terms.map((t) => `text ~ "${t}"`) : [],
  ].map((matchers) => matchers.filter(Boolean)).filter((matchers) => matchers.length);

  const found = new Map();
  const queries = [];
  for (const matchers of attempts) {
    if (found.size >= 3) break;
    const jql = `${[...base, `(${matchers.join(' OR ')})`].join(' AND ')} ORDER BY updated DESC`;
    queries.push(jql);
    const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        maxResults: MAX_RESULTS * 2,
        fields: ['summary', 'description', 'status', 'priority', 'issuetype', 'labels', 'created', 'updated', 'resolutiondate', 'comment', 'issuelinks'],
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      return { error: `Jira search failed (HTTP ${response.status}): ${detail.slice(0, 300)}` };
    }
    for (const issue of (await response.json()).issues || []) {
      if (!found.has(issue.key)) found.set(issue.key, issue);
    }
  }

  // Collapse issues with identical summaries (repeated reports of the same
  // problem) so they don't crowd out distinct incidents.
  const bySummary = new Map();
  for (const issue of found.values()) {
    const summaryKey = (issue.fields.summary || '').trim().toLowerCase();
    const entry = bySummary.get(summaryKey);
    if (entry) entry.duplicates.push(issue.key);
    else bySummary.set(summaryKey, { issue, duplicates: [] });
  }
  const unique = [...bySummary.values()].slice(0, MAX_RESULTS);

  return {
    searchedFor: { topic: searchText, labels, project: projectKey || 'all projects', excluded: referenceKey, queries },
    count: unique.length,
    incidents: unique.map(({ issue, duplicates }) => {
      const f = issue.fields;
      const comments = f.comment?.comments || [];
      return {
        key: issue.key,
        sameSummaryAs: duplicates.length ? duplicates : undefined,
        summary: f.summary,
        type: f.issuetype?.name,
        priority: f.priority?.name,
        labels: f.labels,
        created: f.created,
        resolved: f.resolutiondate || f.updated,
        description: truncate(adfToText(f.description).trim(), 800),
        // The most recent comments usually hold the diagnosis and the fix.
        comments: comments.slice(-8).map((c) => truncate(adfToText(c.body).trim(), 400)),
        followUps: (f.issuelinks || [])
          .map((link) => link.outwardIssue || link.inwardIssue)
          .filter(Boolean)
          .map((other) => `${other.key}: ${other.fields?.summary}`),
      };
    }),
  };
};
