# Pre-Deployment

Starter text. Upload your own Word document with the same name to replace it. It was written from the project brief.


### STEP PRE-01 — Check the release ticket
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: Jira, release ticket `<RFP_ID>`
- Do: Check that every change, service, plugin version, config change and secret change is listed.
- Expected: The list matches the "What is being deployed" table in this runbook.
- If not: Ask the developer. Update the runbook.

### STEP PRE-02 — Check the change ticket
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: ServiceNow, change `<CHG_NUMBER>`
- Do: Check that the change is approved by an authorised approver and by group management, and that the window is correct.
- Expected: The change is approved.
- If not: Stop. Do not deploy PROD or COB.
- Evidence: Screenshot of the approval.

### STEP PRE-03 — Write down the current PROD state
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: Terminal, PROD and COB clusters
- Do: Run `oc get pods -n <NAMESPACE>` and save the result. Note the build that runs now for each service.
- Expected: All pods are healthy before you start.
- If not: Find out why before you change anything.
- Evidence: Screenshot of the pod list.

### STEP PRE-04 — Check the rollback build
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: For each service, check that the last good build in this runbook can still be selected in the Harness release pipeline.
- Expected: The earlier build is available.
- If not: Stop. Agree a rollback with the backout owner.

### STEP PRE-05 — Go or no-go
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Check that the developer and QA have tested UAT. Then agree with `<BACKOUT_OWNER>` and the developers that the deployment can start.
- Expected: UAT is signed off, and everyone says go.
- If not: No-go. Write the reason.
