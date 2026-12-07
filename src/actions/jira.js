import api, { route } from '@forge/api';
import { adfToText } from './adf';

// Jira issue keys look like ABC-123.
const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

/**
 * Pick the issue key. The LLM fills `payload.issueKey` and may get it wrong,
 * so we validate it and fall back to the issue the user is viewing, which
 * Forge passes deterministically in `payload.context.jira`.
 */
export const resolveIssueKey = (payload) => {
  const fromInput = (payload.issueKey || '').trim().toUpperCase();
  if (ISSUE_KEY_PATTERN.test(fromInput)) return fromInput;

  const fromContext = payload.context?.jira?.issueKey;
  return fromContext ? String(fromContext) : null;
};

/**
 * Rovo action: get-incident-details.
 * Uses asUser() so Jira enforces the user's own permissions.
 */
export const getIncidentDetails = async (payload) => {
  const issueKey = resolveIssueKey(payload);
  if (!issueKey) {
    return { error: 'No valid issue key was given and no issue is open. Ask the user for the incident issue key.' };
  }

  const fields = 'summary,description,status,priority,issuetype,created,updated,resolutiondate,assignee,reporter,labels,issuelinks,comment';
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields}&expand=changelog`);

  if (!response.ok) {
    return { error: `Could not read ${issueKey} (HTTP ${response.status}). The issue may not exist or the user cannot see it.` };
  }

  const issue = await response.json();
  const f = issue.fields;

  // Keep only status changes from the history; they drive the timeline.
  const statusChanges = (issue.changelog?.histories || []).flatMap((history) =>
    history.items
      .filter((item) => item.field === 'status')
      .map((item) => ({
        at: history.created,
        by: history.author?.displayName,
        from: item.fromString,
        to: item.toString,
      }))
  );

  const comments = (f.comment?.comments || []).map((c) => ({
    at: c.created,
    by: c.author?.displayName,
    text: adfToText(c.body).trim(),
  }));

  const linkedIssues = (f.issuelinks || []).map((link) => {
    const other = link.outwardIssue || link.inwardIssue;
    return {
      relation: link.outwardIssue ? link.type?.outward : link.type?.inward,
      key: other?.key,
      summary: other?.fields?.summary,
      status: other?.fields?.status?.name,
    };
  });

  // Many sites never set a resolution, which leaves resolutiondate empty.
  // If the issue sits in a "done" status, use the last status change instead.
  const isDone = f.status?.statusCategory?.key === 'done';
  const lastStatusChange = statusChanges.reduce((latest, c) => (!latest || c.at > latest ? c.at : latest), null);
  const resolved = f.resolutiondate || (isDone ? lastStatusChange : null);
  const resolvedSource = f.resolutiondate ? 'resolution date' : resolved ? 'last status change' : null;

  return {
    key: issue.key,
    summary: f.summary,
    description: adfToText(f.description).trim(),
    type: f.issuetype?.name,
    status: f.status?.name,
    priority: f.priority?.name,
    labels: f.labels,
    created: f.created,
    updated: f.updated,
    resolved,
    resolvedSource,
    assignee: f.assignee?.displayName,
    reporter: f.reporter?.displayName,
    statusChanges,
    comments,
    linkedIssues,
  };
};
