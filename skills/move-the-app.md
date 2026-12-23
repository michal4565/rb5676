# Move the app to another computer

Two files carry the whole app: `ALL_APP_CODE.txt` (all code as text) and `recreate-app.sh`.

## On this computer

```
npm run all-code                 the whole app
npm run all-code -- --changed    only what changed since the last run
npm run all-code -- --check      show the names, write nothing
```

`.env`, `data/`, `node_modules/` and the uploaded Word files are never included.

## On the other computer

Put both files in an empty folder. In Git Bash:

```
bash recreate-app.sh
cp .env.example .env
npm ci
npm run build
npm start
```

For an update, use `bash recreate-app.sh -f`. It replaces code files, and never touches `.env` or `data/`. Add `--prune` to also delete files that are no longer part of the app.

To move runbooks and uploaded documents too, stop the app and copy the folder `data/`.
