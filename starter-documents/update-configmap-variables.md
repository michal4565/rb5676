# Update ConfigMap Variables for RHDH

Starter text. Upload your own Word document with the same name to replace it. Written from photos of Config-Update, pages 3 to 5.


### STEP CM-01 — Collect a value for each environment
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Fill the variable table for DEV, UAT, PROD and COB.
- Expected: Four values, one for each environment.
- If not: Ask the developer.

### STEP CM-02 — Check the name
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Warning: A Vault key with the same name overrides the ConfigMap value.
- Do: Check that the name is not already in Vault or in the values files.
- Expected: The name is new.
- If not: Ask the developer which one to keep.

### STEP CM-03 — Add the value to each environment file
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: `helm/dev-values.yaml`, `helm/uat-values.yaml`, `helm/prod-values.yaml`, `helm/cob-values.yaml`
- Do: Add `<NAME>: '<VALUE>'` at the top level, with the same indent as the other keys.
- Expected: One new line in each file. No duplicate key.

### STEP CM-04 — Add it to the ConfigMap template
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: `helm/charts/backstage/templates/orion-app-cm.yaml`
- Do: Under `data:` add `<NAME>: {{ .Values.<NAME> | quote }}`.
- Expected: One new line.

### STEP CM-05 — Add the reference in values.yaml
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Where: `helm/values.yaml`, under `upstream.backstage.appConfig`
- Do: Add `<KEY>: ${<NAME>}`. Indent with spaces, never with a tab.
- Expected: One new line.

### STEP CM-06 — Check the diff
- Meta: v1 | Last tested: not tested | CHG tag: pre-test
- Do: Search the changes for `<NAME>`.
- Expected: Changes in 6 files, or 7 if there is a sandbox environment.
- If not: Add what is missing.
- Evidence: Screenshot of the diff.

### STEP CM-07 — Check the ConfigMap after the deployment
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Where: Terminal, cluster of the environment
- Do: Run `oc get configmap -n <NAMESPACE> | grep <CONFIGMAP_NAME>` to find the full name. Then run `oc get configmap <CONFIGMAP_FULL_NAME> -n <NAMESPACE> -o yaml` and find `<NAME>`.
- Expected: The value is right for this environment. A new pod has started, and the feature works in the UI.
- If not: Stop. Tell the main deployer.
- Evidence: Screenshot of that line.
