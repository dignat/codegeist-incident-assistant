# Incident Assistant (Codegeist 2026, Apps for Software Teams)

A Forge app with a Rovo agent that turns a Jira incident into a blameless postmortem, builds response playbooks from past resolved incidents, and publishes both to Confluence.

## How it works

1. On a Jira issue, the **Incident Postmortem** panel has a **Generate postmortem with Rovo** button.
2. The button opens Rovo chat with the **Postmortem Writer** agent.
3. The agent calls `get-incident-details` to read the issue, comments, status history and linked issues, then drafts the postmortem in chat.
4. After the user approves the draft and picks a space, the agent calls `create-postmortem-page` to publish it to Confluence.

Playbooks: the **Create playbook from similar incidents** button (or a chat request like "create a playbook for connection pool incidents") makes the agent call `find-similar-incidents`, which searches resolved Jira issues with JQL, then draft a playbook whose every step cites the incidents it came from. `create-playbook-page` publishes it.

All API calls use `asUser()`, so users only see and create what their own permissions allow.

## Layout

| Path | Purpose |
| --- | --- |
| `manifest.yml` | Modules, scopes, Jira (required) + Confluence (optional) compatibility |
| `prompts/agent-prompt.txt` | Rovo agent behaviour |
| `src/frontend/index.jsx` | Issue panel (UI Kit) |
| `src/actions/jira.js` | `get-incident-details` action |
| `src/actions/similar.js` | `find-similar-incidents` action (JQL search, input sanitising, de-duplication) |
| `src/actions/confluence.js` | `list-confluence-spaces`, `create-postmortem-page`, `create-playbook-page` actions |
| `src/actions/adf.js` | Converts Jira rich text (ADF) to plain text |

## Develop

Requires Node 24 (`nvm use`).

```sh
npm install
forge lint
forge deploy --non-interactive -e development
forge install --non-interactive --site one-atlas-nsty.atlassian.net --product jira -e development
```

Confluence is an optional product, so connect it after the Jira install:

```sh
forge install --non-interactive -p Confluence -s one-atlas-nsty.atlassian.net -e development
```

Use `forge tunnel` for live reload of code changes. Changes to `manifest.yml` need a redeploy, and scope changes need `forge install --upgrade`.

## Test site

Rovo is not available on free developer sites, so development uses the Forge demo site
`one-atlas-nsty.atlassian.net` (enterprise Jira, Confluence, JSM and Rovo; expires 2027-03-07).
Run `forge site provision` to see its status. Sample incident: `node scripts/create-sample-incident.mjs ITO`. Related past incidents for playbooks: `node scripts/create-sample-incident.mjs ITO --past`.

## MCP tools

All five actions are also exposed as MCP tools through a `rovo:mcp` module:

- **Rovo Studio:** create a custom agent, then **Tools → Add tools → Connected apps → Incident Assistant**.
- **External MCP clients** (Claude Code, Cursor, etc.): a site admin first enables the tools in **Atlassian Administration → Apps → Sites → your site → Connected apps → Incident Assistant**. Then add `https://mcp.atlassian.com/forge/ea30639a-d866-4d06-b5b0-89f3a5972c67` as a remote MCP server and complete the OAuth consent.

[`skills/incident-assistant/SKILL.md`](skills/incident-assistant/SKILL.md) teaches third-party agents the postmortem and playbook workflows, including the rule to publish only after explicit user approval.
