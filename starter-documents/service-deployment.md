# Service Deployment

Starter text. Upload your own Word document with the same name to replace it. It was written from the project brief and page 10 of your document.


### STEP SVC-DEP-01 — Check the pull request
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: Repository of the service: `<SERVICE_REPO>`
- Do: Check that the PR goes into `main` and is approved.
- Expected: The PR is approved and its checks pass.
- If not: Ask the developer.

### STEP SVC-DEP-02 — Merge into main
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: Finish the secret and config steps of this service first.
- Do: Merge the PR.
- Expected: Lightspeed creates a build.
- If not: Check the pipeline of the service in Lightspeed.

### STEP SVC-DEP-03 — Note the build number
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Lightspeed, pipeline `<service>`
- Do: Note the build number and enter it in this runbook.
- Expected: The build is successful.
- If not: Stop. Send the build log to the developer.

### STEP SVC-DEP-04 — Deploy PROD
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: From here you change production. Continue only inside the change window.
- Where: Harness, release pipeline of `<service>`. Exact pipeline name: TBD
- Do: Click **Run**, then **Use existing Input Sets**. Select the input set of build `<BUILD_NUMBER>`. Click **Apply Input Set**. Enter `<CHG_NUMBER>` and click **Run Pipeline**.
- Expected: The deployment starts.
- If not: Stop. Check the change number and its window.
- Evidence: Screenshot of the Harness run.

### STEP SVC-DEP-05 — Check the PROD pods
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: PROD cluster
- Do: Run `oc get pods -n <NAMESPACE> | grep <DEPLOYMENT_NAME>`.
- Expected: The new pods are ready and are not restarting.
- If not: Tell `<BACKOUT_OWNER>`.
- Evidence: Screenshot of the pods.

### STEP SVC-DEP-06 — Deploy and check COB
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Harness and the COB cluster
- Do: Repeat the last two steps for COB with the same build.
- Expected: The pods in COB are ready.
- If not: Tell `<BACKOUT_OWNER>`.
