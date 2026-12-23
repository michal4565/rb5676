# Rollback

Starter text. Upload your own Word document with the same name to replace it. No tested rollback procedure was available, so this must be tested in UAT before you rely on it.


### STEP RB-01 — Decide
- Meta: v1 | Last tested: not tested | CHG tag: none
- When: Pods do not become healthy, or a main function does not work.
- Do: Tell `<BACKOUT_OWNER>` what fails. The backout owner decides. Latest time to decide: TBD
- Expected: The decision is recorded in this runbook.
- If not: Keep checking and tell the team.

### STEP RB-02 — Run the previous build
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Warning: This does not undo Vault, ConfigMap, database or Keycloak changes.
- Where: Harness, release pipeline
- Do: Run the pipeline again with the last good build, `<PREVIOUS_BUILD>`. Which change number to use: TBD
- Expected: The pods of the previous build are ready.
- If not: Escalate. Contact list: TBD
- Evidence: Screenshot of the Harness run.

### STEP RB-03 — Check the result
- Meta: v1 | Last tested: not tested | CHG tag: post-check
- Do: Do the post-deployment checks again.
- Expected: Orion works as before the release.
- If not: Escalate. Contact list: TBD

### STEP RB-04 — Undo the change on main
- Meta: v1 | Last tested: not tested | CHG tag: implementation
- Do: Ask the developer to revert the release PR on `main`, so the next release does not deploy it again.
- Expected: `main` matches what runs in PROD.
- If not: Block the next release until it is fixed.
