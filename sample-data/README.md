# Sample incidents for testing

`sample-incidents.csv` holds realistic, resolved incidents for trying Incident Assistant without writing your own. All names and systems in it are fictional.

| Rows | What they are | Try |
| --- | --- | --- |
| 1 | **Checkout API 500s for EU customers** (7 timeline comments) | Postmortem |
| 2–4 | Three past incidents caused by **database connection pool exhaustion** (traffic peak, lost config override, runaway query) | Playbook from incident 1 |
| 5–7 | Three incidents caused by **expired certificates** (public gateway, internal mTLS, SMTP relay) | A second, different playbook from incident 5 |
| 101–107 | Follow-up tasks, each linked to its incident with "Relates" | Shown as prevention items |

Incidents are `Bug` issues with status `Done`; follow-ups are `Task` issues with status `To Do`. Each comment begins with its time (for example `09:14 UTC - ...`), because imported comments get the import date.

## Import (about 5 minutes, needs Jira admin)

1. **Create a project** to import into: **Projects → Create project → Software development → Kanban (or Scrum)**, company-managed if offered, key for example `INC`. Its default issue types (Bug, Task) and statuses (To Do, Done) match the file.
2. Go to **Settings (gear) → System → External system import → CSV**. (In some sites: **Settings → System → Import and export → External system import**.)
3. Upload `sample-incidents.csv`. Leave the delimiter as comma and the encoding as UTF-8.
4. **Project:** choose the project from step 1.
5. **Map fields:**

   | CSV column | Jira field |
   | --- | --- |
   | Issue Id | Issue Id |
   | Summary | Summary |
   | Issue Type | Issue Type |
   | Status | Status |
   | Description | Description |
   | Labels | Labels |
   | Comment | Comment Body |
   | Relates | Linked Issues → **Relates** |

   Tick **Map field value** for **Status** and **Issue Type**.
6. **Map values:** map `Done` to your project's done status (for example *Done* or *Completed*) and `To Do` to its first status. Map `Bug` and `Task` to the matching issue types.
7. Click **Validate**, check there are no errors, then **Begin import**.

The incidents must end up in a **done** status. The playbook search only looks at resolved issues.

## Try it

1. Open the imported **Checkout API returning 500 errors for EU customers** issue.
2. In the **Incident Postmortem** panel, click **Generate postmortem with Rovo**.
3. Click **Create playbook from similar incidents**. The agent should find the three connection-pool incidents.
4. Open **Public API returning TLS errors after gateway certificate expired** and click **Create playbook from similar incidents** again. This time it should find the other two certificate incidents and none of the connection-pool ones, which shows the search follows the actual cause rather than one fixed demo path.

The search index can take a minute to include newly imported issues.

## Alternative: script

`scripts/create-sample-incident.mjs` creates the first four incidents through the Jira REST API (needs an API token; see the comments at the top of the script).
