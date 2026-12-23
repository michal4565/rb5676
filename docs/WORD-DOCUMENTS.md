# Your Word documents

The runbook is built from your own Word files. You do not convert anything.

## Upload them

1. Open the app and choose **Procedures** in the top menu.
2. Drag all your `.docx` files onto **Drop your Word files here**, or click **Choose Word files** and select them all.
3. Read the result. It shows, for each file, what it is used for and how many steps and pictures were found.
4. Look at the table. If **Used for** is wrong, choose the right one from the list.
5. Click a document name to see the steps that were found.

A file with the same name becomes the next version. To use a file with a new name, click **Replace** in its row.

## Fix a problem

Under the table, **Problems in your documents** lists what is wrong and how to fix it. "Must fix" can break something in PROD. "Check" is advice.

1. Open the Word file, make the change and save it.
2. Next to the problem, choose **Upload the fixed file**.
3. The check runs by itself. A fixed problem leaves the list, and a green box names it.

The app reads the copy you uploaded, not the file on your computer, so changing the file alone changes nothing here. **Check again** repeats the check. It also reads new files from the documents folder, if you use one.

A runbook that was already built shows **Newer procedures are available**. Choose **Use the new text** there. Finished steps stay finished.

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
- These names are filled in for each release: `<NAMESPACE>` `<CHG_NUMBER>` `<RFP_ID>` `<RELEASE_BRANCH>` `<SERVICE_NAME>` `<SERVICE_REPO>` `<DEPLOYMENT_NAME>` `<CONFIGMAP_NAME>` `<VAULT_PATH>` `<BUILD_NUMBER>` `<PREVIOUS_BUILD>` `<DEPLOYER>` `<SECONDARY_DEPLOYER>` `<BACKOUT_OWNER>`

An old `.doc` file has to be saved as `.docx` in Word first.
