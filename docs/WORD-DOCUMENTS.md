# Your Word documents

The runbook is built from your own Word files. You do not convert anything.

## Upload them

1. Open the app and choose **Procedures** in the top menu.
2. Drag all your `.docx` files onto **Drop your Word files here**, or click **Choose Word files** and select them all.
3. Read the result. It shows, for each file, what it is used for and how many steps and pictures were found.
4. Look at the table. If **Used for** is wrong, choose the right one from the list.
5. Click a document name to see the steps that were found.

A file with the same name becomes the next version. To use a file with a new name, click **Replace** in its row.

## No Word file? Write the steps in the app

Choose **Write the steps** on the Procedures page, or **Write the steps here** in the questions of a release. For each step, type what to do. Where, what you should see, and what to do if it goes wrong are optional. The microphone types what you say.

The steps are saved as a normal Word file in the `documents` folder, for example `Database changes - written in the app.docx`. Later you can choose **Change the steps** in the app, or open the file in Word. Never type a password or a token.

A step that is needed for one release only does not belong here: use **Add a step** inside that runbook.

## Fix a problem

Under the table, **Problems in your documents** lists what is wrong and how to fix it. "Must fix" can break something in PROD. "Check" is advice.

1. Open the Word file, make the change and save it.
2. Next to the problem, choose **Upload the fixed file**.
3. The check runs by itself. A fixed problem leaves the list, and a green box names it.

## Change a document: text and pictures

**Automatic:** keep your Word files in the `documents` folder of the app (or the folder in `RUNBOOK_DOCS_DIR`). Open a file there, change the text, add or remove pictures, and save. The app reads it again within a few seconds.

**By hand:** upload the changed file on the Procedures page. A file that was uploaded from another folder is a copy, so changing the original alone changes nothing here.

What happens to your runbooks:

- **Preparing:** the runbook takes over the new text and pictures by itself.
- **Deploying or waiting for updates:** it shows **Newer procedures are available**, and changes only when you choose **Use the new text**. The steps never change in the middle of a deployment.
- **Closed:** it stays as it was.

Finished steps stay finished.

## File names that are recognized

| File | Used for |
|---|---|
| Pre-Deployment.docx | Pre-deployment |
| deploy-rhdh-uat-prod-cob.docx | RHDH deployment |
| Service-Deployment.docx | Service deployment |
| Post-Deployment.docx | Post-deployment |
| Service-Config-Changes.docx | Service config changes |
| Update-hcv-secrets.docx | Vault secrets |
| Config-Update.docx | Config and secret commands |
| a name with "rollback" or "backout" | Rollback |
| a name with "database" | Database changes |

Until you upload your own, a built-in example is used, and the runbook says so.

## Screenshots

Pictures inside the document stay next to their step, in the runbook and in the Word, PDF and HTML files you can save from it. PNG and JPG work. If the page says a picture could not be shown, open the document in Word, copy the picture, use Paste Special and choose PNG.

Text inside a screenshot cannot be read. If a command is only in a picture, also write it as text. Check screenshots for passwords and tokens before you upload: the app removes them from text, but not from pictures.

## Write steps so they are found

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
