# Incident Assistant (Codegeist 2026, Apps for Software Teams)

A Forge app with a Rovo agent that turns a Jira incident into a blameless postmortem, builds response playbooks from past resolved incidents, and publishes both to Confluence.

## Install

### [➜ Install Incident Assistant](https://developer.atlassian.com/console/install/ea30639a-d866-4d06-b5b0-89f3a5972c67?signature=AYABeBWkxKMXLq30MJ4TtF7idHYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBWzGL7%2FmMgYJqapmB6u4EEAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDF6tWN0GDrOdNRNmZQIBEIA7gLb3wdhfbRCWBVCAs2J86KzBxaGa16g8Lc14KZ2CEc5Sw1DENvD0hcxVH8TZivVTmQF9qOilUoS3u8kAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1P3sKzVSE%2FRj2JdZ%2B0QzrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMCUkhcKqh4akCyqMLAgEQgDtixX7p0ABczNMZ1H6VdmujNiwqSFbPTp%2Bc9n1asSWgaENCSSt9JHDsrC0QJ9nsPxYbH4mgLLv0W3xEdwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbr5PURSBryk6fmSGYTtFqsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw%2BrRnSZk9QTTM7Y2sCARCAO6FsGkGLx6ezsRaRk2BtPK86GGAuFj7ydiZo175wkUn4gX%2Fx%2FTUxcg%2B9Tjel4GA4peOoVTRv4k%2FRPwd8AgAAAAAMAAAQAAAAAAAAAAAAAAAAAOvwMJuHNyZ8h0OSoeCvWwv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJktwVwauxS58D2gPx22ILSmnLilS8lOeIv%2FnO4BPLP1cNZSSxcLCYaKCUeosLJ4Z4h5p949mEp6O3ZtJsA2oUsTnM%3D&product=jira&product=confluence)

**Requirements**
- An Atlassian Cloud site with **Jira and Confluence** and **Rovo enabled** (Standard, Premium or Enterprise plan; free developer sites don't include Rovo).
- **Site admin** rights.

**Steps**
1. Open the install link above, choose your site and install the app in **Jira**.
2. Install it in **Confluence** on the same site too. The app reads incidents from Jira and publishes pages to Confluence, so it needs both.
3. No incidents to try it on? Import the ready-made ones: [`sample-data/`](sample-data/README.md) has a CSV and a 5-minute import guide.
4. Open a resolved incident and use the **Incident Postmortem** panel: **Generate postmortem with Rovo** or **Create playbook from similar incidents**.

## How it works

1. On a Jira issue, the **Incident Postmortem** panel has a **Generate postmortem with Rovo** button.
2. The button opens Rovo chat with the **Incident Assistant** agent.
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
