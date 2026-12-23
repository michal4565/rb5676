# Update Secrets in Vault (HCV / CyberArk) for RHDH

Starter text. Upload your own Word document with the same name to replace it. Copied from photos of your document.

## Warnings

- Never put the secret value in source code, `values.yaml`, GitHub, manifests, Teams, Jira, the CHG, the release sheet, a tag message or a screenshot. Use the variable name only.
- Never print the value to check it.
- A Vault change cannot be rolled back by the Harness rerun.


### STEP SEC-01 — Decide if it is sensitive
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: RFP ticket and the developer's message
- Do: If the variable is a token, password or key, use this procedure. If it is a plain value such as a URL, use the ConfigMap procedure.
- Expected: The decision is written in the runbook.
- If not: Ask the developer. If unsure, treat it as sensitive.

### STEP SEC-02 — Get the value safely
- Meta: v1 | Last tested: not tested | CHG tag: none
- Where: TBD (approved way to hand over a secret, OI-63)
- Do: TBD
- Expected: You hold the value only as long as you need it.
- If not: Do not accept the value in Teams or e-mail.

### STEP SEC-03 — Write it to Vault, for every environment
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Vault path `<VAULT_PATH>`
- Do: Create or update the secret for UAT, PROD and COB (and DEV if needed). Exact steps: TBD (OI-57).
- Expected: The secret exists in each environment.
- If not: Ask the group that owns Vault access (TBD).
- Evidence: Screenshot showing the name only, value hidden.

### STEP SEC-04 — Check that the secret exists
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: TBD (a check that shows the name but not the value).
- Expected: The name is present in UAT, PROD and COB.

### STEP SEC-05 — Add the mapping in values.yaml
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: `helm/values.yaml`, under `upstream.backstage.appConfig`
- Do: In the right section add `<KEY>: ${<VARIABLE_NAME>}`. Search the section first so you do not create a duplicate key.
- Expected: The diff shows one new line.
- If not: Remove the duplicate.

### STEP SEC-06 — Check the secret reaches the pod
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: UAT first
- Do: Let the normal release run. Check in the UI the feature that uses the secret. Do not print the value.
- Expected: The feature works. The pod is ready.
- If not: Check the name matches in Vault and in `values.yaml`.
