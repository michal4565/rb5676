# Post-Deployment

Starter text. Upload your own Word document with the same name to replace it. It was written from the project brief.


### STEP POST-01 — Check all pods
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: PROD and COB clusters
- Do: Run `oc get pods -n <NAMESPACE>`. Compare it with the list from before the deployment.
- Expected: No pod is failing or restarting.
- If not: Tell `<BACKOUT_OWNER>`.
- Evidence: Screenshot of the pod list.

### STEP POST-02 — Test the portal
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: Orion in the browser
- Do: Sign in. Open each section that this release changed. Full list of smoke tests: TBD
- Expected: Every page opens and works.
- If not: Write what fails and tell the developer.
- Evidence: Screenshot of each page.

### STEP POST-03 — Ask the developer to check
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Do: Ask each developer to test their change in PROD and to sign off in this runbook.
- Expected: The sign-off is recorded.
- If not: Do not close the runbook.

### STEP POST-04 — Create the release tag
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- When: Only after PROD and COB are verified.
- Do: Create the release tag on `main`. Tag name format: TBD
- Expected: The tag points at the deployed commit.
- If not: Ask the process owner.

### STEP POST-05 — Close the change
- Meta: v1 | Last tested: not tested | CHG tag: none
- Where: ServiceNow, change `<CHG_NUMBER>`
- Do: Add the evidence and close the change with the result.
- Expected: The change is closed.
- If not: Ask the process owner.
