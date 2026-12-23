# Change a screen

| Screen | File in `web/src/` |
|---|---|
| Menu, sign-in state, messages, list of addresses | `main.jsx` |
| Sign in | `signin.jsx` |
| Releases | `releases.jsx` |
| New release, Edit release | `release-form.jsx` |
| Runbook: header and list of phases | `runbook.jsx` |
| Runbook: first page | `runbook-overview.jsx` |
| Runbook: steps | `runbook-steps.jsx` |
| Runbook: updates, sign-off, closing | `runbook-signoff.jsx` |
| Procedures | `documents.jsx` |
| Deployment history | `history.jsx` |
| Settings, people | `settings.jsx` |

## How screens work

- `useLoad('/runbooks')` gets data and `<Loaded state={state}>` shows it, the error, or a loading box.
- `run(() => api('POST', ...), 'Saved')` sends a change and shows the message or the error.
- `useApp()` gives `canEdit` and `isAdmin`. Use them to hide controls. The server checks again.
- Use the shared parts in `lib.jsx`: `Page`, `Section`, `Table`, `Field`, `Note`, `State`.

## Look

- Calm and dense, like an operations console. White sections with a thin border, small corners, no decoration.
- A state is an icon and a word (`<State>`), never only a color.
- Colors, fonts and sizes come from the top of `style.css`. Do not write a color anywhere else.
- Check light and dark, a phone width of 390, and printing.
