# Orion Runbook

Makes a deployment runbook for each release. It joins your Word procedures, which rarely change, with the Jira release ticket and the Confluence page, which change every time. The team works through the runbook in the browser, signs off, and closes it.

It only **reads** Jira and Confluence. It never runs a pipeline, changes a cluster, or writes to Vault or ServiceNow.

## Start it

You need Node.js 22 or newer.

```powershell
npm ci
npm run build
Copy-Item .env.example .env
npm start
```

Fill in `.env` before `npm start`, then open http://localhost:4600.

To try it with made-up data and no settings: `npm run build`, then `npm run demo`.

## First-time setup

1. **Sign-in**: fill in the LDAP lines in `.env`. See [docs/LDAP-LOGIN.md](docs/LDAP-LOGIN.md).
2. **Procedures**: upload your Word files, any number of them, for all services or for one. All rules are in [docs/HOW-TO-UPDATE.md](docs/HOW-TO-UPDATE.md), which the app shows under **How to update**.
3. **Settings**: enter the namespace and the missing service details.
4. **Deployment history**: add the build that runs in PROD today for each service. Without it, a runbook cannot name the build to roll back to.
5. **Jira and Confluence**: add the addresses and tokens to `.env`, restart, then choose **Test the connections** under Settings.

## Each release

1. **Releases, New release**. Enter the Jira ticket number of the release ticket (RFP). The app remembers it for next time.

   **The release ticket is the source of truth.** The app reads its description, opens every Jira ID in it, and shows what it understood: which services are deployed, and whether the configuration, a secret or the database changes, for which service, and why. A "No" in the release ticket is followed. If a Jira ID says something else, the app tells you.

   **Confluence is optional.** Enter the page number and a text to look for, such as `December 29`. The page adds branches, test results and dates. It never adds a service or a change: what only the page names is offered as a button.

   What the app reads best in the release ticket, one on each line: `Deployable Service : names`, `Jira(PR) List :` with one `ABC-123 : short text` on each line below it, `Secret/Config Update : Yes` with the names below it, such as `- CIMS Service: CIMS_URL`, `Database update : No`, `Restart Required : Yes`, `Release Branch : name`, `PROD Release Date : date`.

   **Jira e-mail** is filled in as first.last@`RUNBOOK_EMAIL_DOMAIN` for the person who signed in. Change it if Jira does not accept it: it must belong to the person who made the token. The one that works is kept for everybody.

   The page number is in Confluence under the menu "...", Page Information: the number after `pageId=`.
2. Answer the questions. The app fills in what it found.
   - **What is deployed**: the services and RHDH, in order.
   - **Vault, configuration, database**: yes or no for each. With yes, the app shows the steps it has. If there are none, or the document has a mistake, a red box says so: upload the Word file there, or write the steps.
   - **Change number, window, people**: also the downtime and the time zone.
   - **Check and create**: everything on one page, with what is still missing at the top.
3. Do the deployment in one of the two ways below. "Fix before PROD" lists what is still wrong, with a button to the place where you fix it.
4. Developers and platform engineers add updates. Then sign off and close it.

## Two ways to work

**In the app, step by step.** Choose **Start**. You see one step at a time and click **Done, next step**, **It failed** or **Skip it**. After each deployment the app asks how it went. You can stop at any time and go on later. **Add a step after this** puts in a step of your own; it stays when the runbook is built again, and it is in the downloaded file too.

**With a file.** Download Word, PDF or HTML and follow it, on the screen or on paper. Each step has boxes to tick and the link **Record it in the app**, which opens that same step. When you are done, come back and record the results: the numbers in the app are the same as in the file. The app reminds you until the results are recorded.

The links use the address from which the file was downloaded. When the app runs on a server, set `RUNBOOK_APP_URL` in `.env`. A link with `localhost` only works on the computer that runs the app.

## The microphone

Text boxes have a microphone button: click, speak, click again. The words appear in the box, and you can still change them. It works in Chrome and Edge, on `localhost` or over HTTPS.

The browser turns the speech into text. Unless it can do that on the computer itself, Chrome sends the sound to Google and Edge sends it to Microsoft. If your company does not allow that, set `RUNBOOK_SPEECH=off` in `.env`, and the buttons are gone. Never say a password or a token.

## Finish with few clicks

A runbook opens with only its main headings: pre-deployment checks, DEV, UAT, go or no-go, PROD, COB, and the checks after the deployment. Each heading has its own button that marks all of it done, and **Mark everything done** does all headings. The steps stay closed until you open a heading.

The same buttons are at the top of every other page of the runbook, also in step by step.

You can write a comment first. It is optional, and is kept with each deployment and with the first step of each part.

In step by step, **Whole part done** finishes all steps of the part you are in. On the Overview:

- **Mark all done** or **Mark all successful** finishes a whole heading. It marks the steps and records the result of each service.
- Open a heading to finish one service, or tick several and mark them together.
- Inside a part, tick some steps, or choose **Mark all done**. You can still go through the steps one by one.
- **Undo** takes the last click back.

A failed step or deployment is never changed by these buttons. PROD and COB ask for the change number once. Sign-offs stay with each person.

## The Dashboard

**Dashboard** shows the PROD deployments of the last 6, 12 or 24 months: every service month by month in 3D (drag to turn it, or choose **Table**), releases in each month, the most deployed services, and the next releases. There is nothing to fill in. It uses the results recorded in the runbooks and in **Deployment history**.

## The finished runbook as a file

Open a runbook and choose **Word**, **PDF** or **HTML** under **Take the runbook with you**. All three have the same content:

1. Change number, type of deployment, builds, main and secondary deployer, dates.
2. Contents. It says yes or no for Vault, configuration and database, with a link to the steps. Every line is a link, and every section ends with **Back to top**.
3. What is being deployed, and whether Vault, configuration or the database changes.
4. The steps in order: before the window, during it, testing after it, and rollback.
5. Where to record the results in the app.
6. Sign-offs, and at the very end every Jira ticket with its link.

Every finished step shows its result, who signed it off and when, in the time zone of the runbook. Choose the **Time zone** under Release details. A new runbook starts with the zone of your computer.

Jira tickets are links when `JIRA_BASE` is set. Lightspeed, Harness and ServiceNow are links when `RUNBOOK_LIGHTSPEED_URL`, `RUNBOOK_HARNESS_URL` and `RUNBOOK_SERVICENOW_URL` are set in `.env`.

**PDF** opens the print window of the browser: choose "Save as PDF" as the printer. The names of your Word procedures and the list of missing things are only in the app, not in the file.

Changed a document? Open the runbook and choose **Use the new text**. Changed the ticket? Open **Edit release** and save. Finished steps stay finished.

## Who uses it

Administrators have a **Usage** page: how many people use the app now, today and this week, when each person was last here, and what each one did. The records are kept with the other data, and can be downloaded for Excel. They start on the day this version is installed.

## Without a connection to Jira or Confluence

Run these in Git Bash, and paste the answers under "Paste the curl answers instead".

```bash
curl -s -u "$JIRA_EMAIL:$JIRA_PAT" -H "Accept: application/json" "$JIRA_BASE/rest/api/3/issue/ABC-123?expand=names"
curl -sS -H "Authorization: Bearer $CONF_PAT" -H "Accept: application/json" "$CONF_BASE/rest/api/content/PAGE_ID?expand=body.storage,version"
```

`?expand=names` matters: without it Jira shows `customfield_12345` in place of names such as "Restart Required".

## Company certificate or proxy

If the app says a certificate is not trusted, set `RUNBOOK_CA_FILE` in `.env` to the company certificate file. Do not use `NODE_TLS_REJECT_UNAUTHORIZED=0`: it turns off the check of every server.

For a proxy, set this in the terminal before `npm start`:

```powershell
$env:NODE_USE_ENV_PROXY = "1"; $env:HTTPS_PROXY = "http://proxy:8080"
```

## Where data is kept

- Everything is always written to `data/`.
- With `DATABASE_URL` set, it is also saved in Postgres. If Postgres stops, work continues on the local files, and the changes are copied when it returns. The top bar shows this.
- Run **one** copy of the app for each database.

## Security

- The value of a secret is never stored, only its name.
- Text that looks like a password or token is removed from everything the app reads. This is a safety net and can miss some. It cannot look inside screenshots.
- The app refuses to let other computers connect while sign-in is off.
- For other people on the network, put HTTPS in front of the app, so that passwords are not sent in plain text.

## For developers

Start with [AGENTS.md](AGENTS.md). It explains the logic, the folders and the rules, and points to short guides in `skills/`.

| Command | What it does |
|---|---|
| `npm test` | Runs all tests with made-up data |
| `npm run format` | Gives all code the same layout |
| `npm run all-code` | Writes the whole app to `ALL_APP_CODE.txt`. See [skills/move-the-app.md](skills/move-the-app.md) |

`Dockerfile`, `docker-compose.yml` and `deploy/openshift.yaml` are a first version and have not been tested on a cluster.

All libraries are free and open source.
