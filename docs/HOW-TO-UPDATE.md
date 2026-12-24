# How to update services and procedures

This is the one guide for keeping the runbooks up to date. You can read it in the app too: choose **How to update** in the top menu. Everything here is done in the browser. No code is changed, and there is no limit on the number of services or documents.

## The five rules

1. **The file name decides.** It says what a document is for, and for which service.
2. **No service in the name means all services.** `Service-Deployment.docx` is for everybody. `CIMS-Deployment.docx` is only for the CIMS Service.
3. **A service's own document goes first.** It is used in place of the general one. All other services keep the general one.
4. **The word Special adds steps.** `CIMS-Special-Steps.docx` keeps the general steps and puts the special ones after them.
5. **No passwords or tokens**, not in the text and not in screenshots. Write the name of the variable only.

## I want to...

| What you want | What you do |
|---|---|
| Add a service | **Settings**, **Add a service**, fill in the names, **Save service** |
| Rename or change a service | **Settings**, choose the service, change it, **Save service** |
| Remove a service | **Settings**, choose the service, **Remove** |
| Add a document | **Procedures**, drop the Word file on the page |
| Change a document | **Procedures**, upload the file again with the same name, or choose **Replace** in its row |
| Remove a document | **Procedures**, **Stop using** in its row |
| Give a service its own steps | Put its name in the file name and upload the file |
| Write steps without Word | **Procedures**, **Write the steps**, and choose the service |
| Correct what a document is for | **Procedures**, change the lists in its row |

You need the level Administrator to change services. If you cannot see a button, ask an administrator.

## Name your files

Put the service first, then what the document is for. Capital letters, spaces, dashes and version numbers do not matter.

| File name | Used for | Which services |
|---|---|---|
| `Pre-Deployment.docx` | Pre-deployment | All services |
| `Service-Deployment.docx` | Service deployment | All services |
| `Service-Config-Changes.docx` | Service config changes | All services |
| `Update-hcv-secrets.docx` | Vault secrets | All services |
| `Config-Update.docx` | Config and secret commands (RHDH and services) | All services |
| `Database-Changes.docx` | Database changes | All services |
| `Post-Deployment.docx` | Post-deployment | All services |
| `Rollback.docx` | Rollback | All services |
| `deploy-rhdh-uat-prod-cob.docx` | RHDH deployment | RHDH |
| `CIMS-Deployment.docx` | Service deployment | CIMS Service |
| `CIMS.docx` | Service deployment | CIMS Service |
| `CIMS-Special-Steps.docx` | Service deployment | CIMS Service |
| `OneApproval-Config.docx` | Service config changes | OneApproval Service |
| `OneApproval-Vault-Secrets.docx` | Vault secrets | OneApproval Service |
| `Workspace-Manager-Rollback.docx` | Rollback | Workspace Manager |

- The name of the service is the one under **Settings**. The Lightspeed name and the deployment name work too.
- One file can be for two services: `CIMS-and-ETL-Deployment.docx`.
- If the name is not clear, the upload result says so. Choose the right service in the row of the document. Your choice then goes before the file name.

## Which document is used

| Part of the runbook | When a service has its own document |
|---|---|
| Deployment, configuration, Vault | Its own document is used **in place of** the general one |
| The same, with **Special** in the file name | General steps first, **then** the special ones |
| Checks before and after, database, rollback | General steps first, **then** those of the service |

The steps of a service only appear when that service is in the release.

## What the release ticket decides

The release ticket (RFP) is the source of truth. The app reads its description, then opens every Jira ID in it.

| Question | Where the answer comes from |
|---|---|
| Which services? | The line "Deployable Service" in the release ticket. Without it, the Jira IDs: their pull requests, components and text |
| Does the configuration, a secret or the database change? | The release ticket first, then its Jira IDs |
| For which service, and which names? | The lines that name a service or a variable, such as `CIMS Service: CIMS_URL` |
| Branches, test results, missing dates | The Confluence page. It never adds a service by itself |

- A "No" in the release ticket is followed. If a Jira ID says otherwise, you see it under **Please check**.
- If the ticket says "Yes" but not for which service, the app asks you.
- A service is only found when its name is in your list under **Settings**.

## Services: add, change, remove

**Add.** Fill in at least the name. The other fields fill in the commands in the steps, so a runbook shows the real deployment name and repository. A document that was waiting for this service is used at once.

**Change.** Commands in the runbooks use the new values. If you rename a service, check that the file names still contain its name, or choose the service in the row of the document.

**Remove.** The service is no longer offered for a new release. Its own documents are kept but not used, and the Procedures page says so in red. They are never used for another service by mistake.

## Documents: add, change, remove

**Add.** Open **Procedures** and drop up to 20 Word files at once. Read the result: it shows for each file what it is used for, for which service, and how many steps and pictures were found. Click a document name to see its steps.

**Change.** Upload the file again with the same name. It becomes the next version, and the older one stays in the list of versions. For a file with another name, choose **Replace** in the row.

**Remove.** Choose **Stop using**. A service without its own document goes back to the general one. If there is no general one either, the runbook shows in red which steps are missing.

**The documents folder.** Files in the `documents` folder of the app are followed by themselves. Save a file there and the app reads it within a few seconds. Take a file out and it is no longer used. A file you uploaded from another folder is a copy: after a change, upload it again.

## Write steps without Word

Choose **Write the steps** on the Procedures page, or **Write the steps here** in the questions of a release. Say which service the steps are for, then type what to do. The other boxes are optional. The microphone types what you say.

The steps are kept as a normal Word file in the `documents` folder. Later, choose **Change the steps** in the app or open the file in Word.

A step for one release only does not belong here. Use **Add a step** inside that runbook.

## What happens to runbooks you already have

| Runbook | What happens after an update |
|---|---|
| Preparing | Takes over the new steps by itself |
| Deploying, or waiting for updates | Shows **Newer procedures are available** and changes only when you choose **Use the new text** |
| Closed | Stays as it was |

Finished steps stay finished.

## Fix a problem

Under the table, **Problems in your documents** lists what is wrong and how to fix it. "Must fix" can break something in PROD. "Check" is advice.

1. Open the Word file, make the change and save it.
2. Next to the problem, choose **Upload the fixed file**.
3. A fixed problem leaves the list, and a green box names it.

## Write steps so the app finds them

Best:

```
STEP SVC-CFG-05 — Update the values file
  • Where: the service repository
  • Do: add the variable to every environment file
  • Expected: four files changed
  • If not: stop and ask the developer
  • Evidence: screenshot of the pull request
```

Also fine: lines that start with `[1]`, `[2]`, `[3]`. If a file has neither, every heading becomes one step.

- In a deployment document, the steps before the first title with "PROD" go before the change window.
- `CHG tag: post-check` puts a config step after the deployment.
- "after success only" in a title puts a step at the very end.
- These names are filled in for each release: `<NAMESPACE>` `<CHG_NUMBER>` `<RFP_ID>` `<RELEASE_BRANCH>` `<SERVICE_NAME>` `<SERVICE_REPO>` `<DEPLOYMENT_NAME>` `<CONFIGMAP_NAME>` `<VAULT_PATH>` `<BUILD_NUMBER>` `<PREVIOUS_BUILD>` `<DEPLOYER>` `<SECONDARY_DEPLOYER>`

An old `.doc` file has to be saved as `.docx` in Word first.

## Screenshots

Pictures stay next to their step, in the runbook and in the files you download. PNG and JPG work. If a picture could not be shown, copy it in Word, use Paste Special and choose PNG.

Text inside a picture cannot be read, so write a command as text too. The app removes passwords and tokens from text, but not from pictures: check them before you upload.

## What is new

**December 2026**
- The release ticket (RFP) decides what is deployed. The app opens every Jira ID in it and shows what it understood, with the reason.
- A document can be for one service. The file name says which one.
- The word Special in a file name adds steps after the general ones.
- A file that is taken out of the `documents` folder is no longer used.
- This guide can be read inside the app.
