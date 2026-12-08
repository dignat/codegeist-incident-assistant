---
name: incident-assistant
description: Write blameless postmortems for Jira incidents and build incident response playbooks from past resolved incidents, then publish them to Confluence. Use when the user asks for a postmortem, incident review, incident timeline, runbook or playbook based on Jira incidents.
---

# Incident Assistant

This skill uses the tools exposed by the **Incident Assistant** Forge app through the Atlassian MCP server. All tools run with the signed-in user's Jira and Confluence permissions.

## Setup

1. Install the Incident Assistant app on your Atlassian site (Jira, with Confluence connected).
2. A site or org admin enables external MCP access: **Atlassian Administration → Apps → Sites → your site → Connected apps → Incident Assistant → Tools**, then turn on the tools.
3. Add the MCP server to your client:
   `https://mcp.atlassian.com/forge/ea30639a-d866-4d06-b5b0-89f3a5972c67`
   For example, with Claude Code:
   `claude mcp add --transport http incident-assistant https://mcp.atlassian.com/forge/ea30639a-d866-4d06-b5b0-89f3a5972c67`
4. Connect and approve the OAuth consent screen for your site.

If tool calls return "User consent required", use the Incident Assistant agent once in Rovo chat on the same site, then retry. This is a known Preview issue for apps with both Jira and Confluence scopes.

## Tools

| Tool | Use it to |
| --- | --- |
| `get-incident-details` | Read one incident: description, comments, status history, linked issues. Pass `issueKey`. |
| `find-similar-incidents` | Find up to 10 past resolved incidents. Pass `topic` (2–4 technical keywords), optionally `issueKey` to exclude it and `projectKey` to narrow the search. |
| `list-confluence-spaces` | List spaces the user can publish to. Optional `query` filter. |
| `create-postmortem-page` | Publish an approved postmortem. Creates a new page; it never edits existing ones. |
| `create-playbook-page` | Publish an approved playbook. Creates a new page. |

## Workflow: postmortem

1. Call `get-incident-details` with the issue key.
2. Draft the postmortem from the returned data only:
   - Summary (2–4 sentences)
   - Impact
   - Timeline ("YYYY-MM-DD HH:MM - event", oldest first)
   - Root cause and contributing factors
   - Action items (each starting with a verb)
   - Open questions
   Write "Unknown - needs input" for anything not in the data. Never invent times, people, systems or causes.
3. Show the draft and ask the user which Confluence space to use.
4. Call `create-postmortem-page` **only after the user explicitly approves** the draft and the space. Use the issue key returned in step 1.

## Workflow: playbook

1. If the user names an incident, call `get-incident-details` first and identify the failure mode, for example "connection pool", "certificate expiry" or "disk full".
2. Call `find-similar-incidents` with those keywords as `topic` (and the incident's key as `issueKey`, so it is excluded).
3. Ignore unrelated results. Treat results listed in `sameSummaryAs` as one incident. If fewer than 2 relevant incidents remain, tell the user and suggest other keywords.
4. Draft the playbook:
   - When to use this playbook
   - First checks (first 5 minutes)
   - Diagnosis steps
   - Proven fixes, each citing incident keys, for example "Roll back the latest deploy (ITO-101, ITO-117)"
   - Escalation
   - Prevention
   - Based on these incidents
   Every step must come from at least one returned incident. Where there is no data, write "No data in past incidents - add from team knowledge".
5. Call `create-playbook-page` **only after the user explicitly approves** the playbook and the space.

## Rules

- Be blameless: describe systems and decisions, not individuals' faults.
- Never publish without explicit user approval of the final content and the target space.
