# Add a kind of document, or change where steps go

`server/runbook/generate.js` builds the phases. Read `generate` first: the list `phases` is the order of the runbook.

## Add a kind of document

1. `server/documents/roles.js`: add it to `ROLES`, and add a line to `guessRole` for its file name. The order of those lines matters: the first match wins.
2. `server/runbook/generate.js`: write a small function like `rollback`, and add it to the list `phases` at the right place. `when` is `before`, `during`, `after` or `if-needed`.
3. Optional: an example in `starter-documents/`.
4. Test it in `test/app.test.js`.

The Procedures page shows the new kind by itself.

## Which service a document is for

`server/documents/scope.js` reads it from the file name (`readName`), with the list of services of that moment. Nothing about it is stored, so a new or renamed service works at once. Only what a person chose on the Procedures page is stored, in `services` and `adds` of the document. `chooser` in the same file then picks the documents: the service's own first, else the general one.

The rules for users are in `docs/HOW-TO-UPDATE.md`. A test checks the table of file names in it.

## How a step finds its place

| Found in the step | Where it goes |
|---|---|
| Title has "go / no-go" (pre-deployment) | Just before the window, with the steps after it |
| Deployment step before the first title with "PROD" | Before the window, as build and UAT |
| `CHG tag: post-check`, or a title that starts with "Verify" (config) | After the deployment |
| Title has "after success" | The last phase, only when a variable is renamed or removed |
| Heading speaks of RHDH, of services, or of both | Only used for that target |

The first four are at the top of `generate.js`. The last one is `scope` in `server/documents/steps.js`.

## Step keys

A step is known by `phase~document~step id`. Progress is kept by that key when a runbook is built again. If you change how keys are made, open runbooks lose their progress on the next save.
