# Service Config Changes (all Orion services except RHDH)

Starter text. Upload your own Word document with the same name to replace it. Copied from photos of your document, pages 1 to 5.

## Rules

1. **A secret never leaves Vault.** No token, password or key in a values file, ConfigMap, PR, RFP, CHG, Teams message, e-mail or screenshot. Use the variable name only.
2. **Sensitive goes to Vault. Not sensitive goes to the values files and the ConfigMap.** If unsure, treat it as sensitive.
3. **Add first, remove last.** A rollback reruns the previous build. That build still reads the old variables. Remove old variables only after the release is Verified and tagged.
4. **A rollback does not undo Vault or ConfigMap changes.** This is why rule 3 exists.
5. **Each environment has its own value.** Never copy a value from DEV to PROD.
6. **The same name everywhere.** One spelling in Vault, the values files, the ConfigMap and the app config.
7. **The RFP is the source.** If it says Yes, the variable names must be listed in the RFP.
8. **A change can need a restart.** Look at "Restart Required" in the RFP.


### STEP SVC-CFG-01 — List the changes
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Where: RFP, and the developer
- Do: Fill the variable table. Give each variable a type (A to E).
- Expected: Every variable has a type, a sensitive answer and, for A and C, four values.
- If not: Ask the developer. Do not guess a value.

### STEP SVC-CFG-02 — Check the plan against the rules
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Check that no type D or E change removes anything now (rule 3). Check that no value for one environment is copied from another (rule 5).
- Expected: The plan removes nothing in this release.
- If not: Move the removals to SVC-CFG-12.

### STEP SVC-CFG-03 — Sensitive variables: write to Vault (types B and D)
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Vault path `<VAULT_PATH>`
- Do: Create or update each secret in UAT, PROD and COB (and DEV if needed). Get the value in the approved way (TBD, OI-63). Never print it.
- Expected: The secret exists in each environment.
- If not: Ask the group that owns Vault access (TBD).
- Evidence: Screenshot with the name only, value hidden.

### STEP SVC-CFG-04 — Check that the secret exists
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Check the name in each environment, without showing the value. Method: TBD.
- Expected: The name is present in UAT, PROD and COB.
- If not: Do not merge the PR.

### STEP SVC-CFG-05 — Not sensitive: add the value in each environment file (types A, C, D)
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: The values file of each environment in `<SERVICE_REPO>`
- Do: In each file add `<NAME>: '<VALUE>'` with the same indent as the lines around it, and the value for that environment.
- Expected: One new line in each environment file.
- If not: Fix the indent. Check the name is not already there.

### STEP SVC-CFG-06 — Add the reference in the app config
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: Base values file or app config of the service (TBD)
- Do: Add `<KEY>: ${<NAME>}` in the right section. For type D, **add** the new line and keep the old one.
- Expected: One new line. No duplicate key.

### STEP SVC-CFG-07 — Add the variable to the ConfigMap template (not sensitive only)
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: A token must not be in the ConfigMap (rule 1).
- Where: The ConfigMap template of the service
- Do: Under `data:` add `<NAME>: {{ .Values.<NAME> | quote }}`.
- Expected: One new line.

### STEP SVC-CFG-08 — Check the diff
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Search the changes for `<NAME>`.
- Expected: It appears once in each environment file, once in the app config, once in the ConfigMap template. A removal never appears.
- If not: Add what is missing.
- Evidence: Screenshot of the diff.

### STEP SVC-CFG-09 — Put the changes in the release PR
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Do: Include them in the same PR as the code.
- Expected: The PR has the code and the config change, with the RFP ID in the title.

### STEP SVC-CFG-10 — Check the value after each environment deploys
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: Terminal, cluster of the environment
- Do: Find the ConfigMap: `oc get configmap -n <NAMESPACE> | grep <SERVICE_NAME>`. Its name can end in a number (a Helm counter). Then run `oc get configmap <CONFIGMAP_NAME> -n <NAMESPACE> -o yaml` and find `<NAME>`. Never print a secret.
- Expected: The value matches the variable table for that environment.
- If not: Stop. Compare with the files. Tell the main deployer.
- Evidence: Screenshot of that line.

### STEP SVC-CFG-11 — Check the pods use the new value
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Do: If the RFP says Restart Required: Yes, check that the pods were restarted after the deploy (`oc get pods -n <NAMESPACE>`, AGE). Then check the feature that uses the setting.
- Expected: Pods are new, the feature works.
- If not: A ConfigMap change alone may not restart the pods (OI-130). Ask the process owner. Do not restart a PROD pod without the main deployer.

### STEP SVC-CFG-12 — Remove old variables (types D and E), after success only
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- When: The release status is Verified and the tag exists.
- Do: Open a clean-up PR that removes the old keys and values. Remove the old secrets from Vault for each environment. Whether a clean-up needs its own CHG: TBD.
- Expected: Old names appear nowhere in the repo or in Vault.
- If not: Leave them. An unused variable does no harm. A missing one can stop a rollback.
