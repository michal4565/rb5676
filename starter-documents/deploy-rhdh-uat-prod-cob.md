# Deploy RHDH to UAT, PROD and COB

Starter text. Upload your own Word document with the same name to replace it. It was written from the project brief.


### STEP DEP-01 — Update the plugin versions
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: Each `- integrity:` line belongs to the `package:` line below it.
- Where: RHDH repository, plugin list under `global.dynamic.plugins`. Which values files hold the list for UAT, PROD and COB: TBD
- Do: For each plugin in the table above, change the version and the integrity value.
- Expected: The diff shows one version and one integrity change for each plugin.
- If not: Fix it before you open the PR.

### STEP DEP-02 — Merge the release PR into main
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: A merge into `main` builds and deploys UAT by itself. Finish all secret and config steps first.
- Where: RHDH repository
- Do: Open the PR into `main` with `<RFP_ID>` in the title. Get it approved and merge it.
- Expected: Lightspeed starts a build.
- If not: Check the pipeline of the repository in Lightspeed.

### STEP DEP-03 — Check the build
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Lightspeed, Manifests tab
- Do: Check that Trigger Branch is `main`. Note the build number and enter it in this runbook.
- Expected: The build is successful.
- If not: Stop. Send the build log to the developer.
- Evidence: Screenshot of the build.

### STEP DEP-04 — Check UAT
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: UAT cluster
- Do: Run `oc get pods -n <NAMESPACE> | grep <DEPLOYMENT_NAME>`.
- Expected: All 3 pods are ready. This takes about 20 to 30 minutes.
- If not: Read the log of the `install-dynamic-plugins` init container.

### STEP DEP-05 — Deploy PROD
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: From here you change production. Continue only inside the change window.
- Where: Harness, the pipeline that ends in `release`
- Do: Select build `<BUILD_NUMBER>`. Enter `<CHG_NUMBER>` in the change box and run the pipeline for PROD.
- Expected: Harness accepts the change number and starts the deployment.
- If not: Stop. Check that the change is approved and its window is open.
- Evidence: Screenshot of the Harness run.

### STEP DEP-06 — Watch the PROD pods
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: PROD cluster
- Do: Run `oc get pods -n <NAMESPACE> -w | grep <DEPLOYMENT_NAME>`.
- Expected: All 3 new pods are ready in about 20 to 30 minutes. Old pods serve users until then.
- If not: Tell `<BACKOUT_OWNER>` and decide on a rollback.
- Evidence: Screenshot of the pods.

### STEP DEP-07 — Deploy COB
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Harness, the pipeline that ends in `release`
- Do: Run the same build `<BUILD_NUMBER>` for COB with `<CHG_NUMBER>`.
- Expected: All pods in COB are ready.
- If not: Tell `<BACKOUT_OWNER>`.
- Evidence: Screenshot of the Harness run.
