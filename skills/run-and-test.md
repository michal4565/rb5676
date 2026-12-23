# Run and test

```
npm ci             once, and after package.json changed
npm run build      after a change in web/
npm start          the real app, http://localhost:4600
npm run demo       made-up data in a temporary folder, http://localhost:4610
npm test           all tests
npm run format     same layout for all code
```

`npm run demo` prints which ticket and page to enter. While you change screens, run `npm start` and `npm run dev:web` side by side.

| Test file | Checks |
|---|---|
| `test/parts.test.js` | Reading documents, Jira, Confluence and the RFP |
| `test/app.test.js` | A whole release through the server, from import to closing |
| `test/ldap.test.js` | Sign-in and levels, against a small directory server inside the test |
| `test/store.test.js` | Saving, and Postgres going away and coming back |

The tests need no network. They do not prove that a real Jira, Confluence or directory answers in the same way, so try those once by hand.

## Where to look when something is wrong

- The server window shows errors and every sign-in.
- `data/records/` holds every record as readable JSON. Stop the app before you change one.
- "The web pages are not built yet": run `npm run build`.
