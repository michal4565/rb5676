# Orion Runbook: guide for anyone who changes this code

Read this first, whether you are a developer or an AI assistant. Then open the one guide in `skills/` that fits the task.

## What the app does

A team releases Orion (Red Hat Developer Hub, called RHDH, and its services) on OpenShift. Two kinds of information make one runbook:

- **Procedures**: Word documents that rarely change. They hold the steps.
- **The release**: a Jira ticket (RFP) and a Confluence page that are different every time. They say what is deployed, when and with which changes.

The app joins them. People then work through the steps, record results, sign off and close the runbook.

The app only **reads** Jira and Confluence. It never deploys, never changes a cluster, and never writes to Vault or ServiceNow.

## How a runbook is made

```
Word file ─ server/documents/to-html.js ─ steps.js ─ import.js ─────────────────┐
                                                                                ├─ server/runbook/generate.js ─ saved runbook
Jira, Confluence ─ server/sources/ ─ server/runbook/draft.js + from-ticket.js ──┘                                     │
                   (a person checks the result on the New release page)                                               │
                                                                                                                      │
browser or Word file ─ server/runbook/view.js (fills <NAMES>, lists what is missing) ─────────────────────────────────┘
```

A saved runbook holds a copy of its steps, so a later change to a document does not change it. Saving **Edit release** builds it again; steps with the same key keep their progress.

## Where things are

| Path | What it holds |
|---|---|
| `server/index.js`, `app.js` | Start, and how the parts are joined |
| `server/config.js` | Every setting from `.env` |
| `server/auth/` | Sign-in (LDAP), sessions, levels |
| `server/routes/` | The addresses the browser calls, one file for each subject |
| `server/documents/` | Word file to steps. `write.js` goes the other way: steps typed in the app become a Word file |
| `server/sources/` | Reading Jira and Confluence |
| `server/runbook/` | Making, checking, showing and exporting a runbook. `outline.js` decides the content and order of the finished file; `export-word.js` and `export-html.js` only draw it. `finish.js` is "mark all done" and its undo, `links.js` makes tickets and tools clickable, `refresh.js` takes over changed Word documents, `needs.js` says which procedures a release needs and which are missing |
| `server/store/` | Saving: memory, local files, Postgres |
| `server/catalog.js` | The first list of services, and the default settings |
| `server/activity.js` | The record of who used the app and what they did, for the Usage page |
| `server/redact.js` | Removes passwords and tokens from text |
| `web/src/` | The screens (React), one file for each screen. Shared parts are in `lib.jsx`. `release-form.jsx` holds the questions of a release (`release-steps.jsx` and `release-target.jsx` are its pages, `procedures.jsx` the box for one procedure), `start-panel.jsx` the two ways to work, `follow.jsx` one step at a time, `speak.jsx` the microphone |
| `starter-documents/` | Built-in examples, used until a real document is uploaded |
| `test/` | Tests, and `demo.js` with made-up data |

## Rules that must stay true

1. Deployment order is services first, then RHDH. It can be changed in Settings.
2. The value of a secret is never stored, shown or logged. Only its name. See `cleanVariable` in `server/runbook/release.js`.
3. Text from outside goes through `redact.js` and `html.js` before it is saved or shown.
4. A change is allowed by the server, not by hiding a button. Levels are checked in `server/auth/routes.js`.
5. When something is not certain, show a warning and let a person decide. Never guess a build, a version or a sha512 value.
6. Settings of the app start with `RUNBOOK_`.
7. A new action that changes something also calls `activity.record(...)`, without secret values.
8. Only free, open source libraries.
9. The numbers of parts and steps are the same in the app and in a downloaded file. Both come from `outline.js`.

## Style

- Plain English, short sentences, American spelling, on the screen and in comments.
- A comment says why, or what a hard line does. No comment for what is easy to see.
- Small functions with full names. Run `npm run format` before you finish.
- Colors, fonts and sizes are set once, at the top of `web/src/style.css`.

## Guides

| Task | Guide |
|---|---|
| Run it, test it, find a problem | `skills/run-and-test.md` |
| Jira or Confluence changed, or a new field is needed | `skills/read-a-new-field.md` |
| Add a kind of document, or change how steps are placed | `skills/change-the-steps.md` |
| Change a screen | `skills/change-a-screen.md` |
| Move the app to another computer | `skills/move-the-app.md` |
| Rules for services and Word files | `docs/HOW-TO-UPDATE.md` |
| Sign-in | `docs/LDAP-LOGIN.md` |

`docs/HOW-TO-UPDATE.md` is the one guide for users, and the app shows it under **How to update**. When a rule or a button for services or documents changes, change that guide in the same commit, and add a line under "What is new".
