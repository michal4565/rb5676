# Read a new field from Jira or Confluence

The release ticket (RFP) is the source of truth. `server/runbook/from-ticket.js` reads it and its Jira IDs, and decides which services are deployed and what changes. The Confluence page only adds details there. `from-page.js` is used only when there is no release ticket.

Example: the release ticket gets a new line, `Rollback Plan : text`.

1. **Read it.** `server/runbook/rfp.js`, `readRfp`: add `rollbackPlan: value(/^rollback plan$/i)`. The label is what stands before the colon.
   - A separate Jira field, not a line in the description: see `server/sources/jira.js`.
   - A row or column in the Confluence table: see `server/sources/confluence.js`.
2. **Put it in the draft.** `server/runbook/draft.js`: copy the value to the draft release.
3. **Allow it to be saved.** `server/runbook/release.js`, `cleanRelease`: add the field. A field that is not listed there is dropped.
4. **Show it.** `web/src/release-form.jsx` to edit it (also add it to `EMPTY_RELEASE`), and `web/src/runbook-overview.jsx` to show it. For the Word, PDF and HTML files: `factsOf` in `server/runbook/outline.js`.
5. **Use it in steps** (optional). `server/runbook/placeholders.js`, `valuesFor`: add `ROLLBACK_PLAN: r.rollbackPlan`. `<ROLLBACK_PLAN>` in a Word document is then filled in.
6. **Warn when it is missing** (optional). `server/runbook/gaps.js`.
7. **Test it.** Add the line to `rfp` in `test/fixtures.js` and check it in `test/parts.test.js`. Use made-up names, never real tickets.
