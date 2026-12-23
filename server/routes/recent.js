// Remembers what each person entered on the New release page, so nobody has to type it twice.
import { docId } from '../documents/import.js';
import { suggestedEmail } from '../sources/jira-email.js';
import { redact } from '../redact.js';
import { now, str } from '../helpers.js';

const FIELDS = ['jiraKey', 'confluenceUrl', 'query', 'endText'];
const KEEP = 8;
const recordId = (user) => `person-${docId(user.username || user.name || 'anyone')}`;

export function addRecentRoutes(api, { store, config }) {
  /** Newest first. Somebody who is new here gets the page number that the team used last. */
  api.get('/recent', (req, res) => {
    const mine = store.get('recent', recordId(req.user))?.entries || [];
    const newest = store
      .list('recent')
      .flatMap((r) => r.entries)
      .filter((e) => e.confluenceUrl)
      .sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    res.json({
      entries: mine,
      teamPage: newest?.confluenceUrl || '',
      jiraEmail: suggestedEmail(store, config, req.user),
    });
  });

  api.delete('/recent', async (req, res) => {
    await store.put('recent', recordId(req.user), { entries: [] });
    res.json({ entries: [], teamPage: '' });
  });
}

/** The same ticket and text are kept once, with the newest page number. */
export async function remember(store, user, sent, title) {
  const entry = Object.fromEntries(FIELDS.map((key) => [key, redact(str(sent[key], 400)).text]));
  if (!entry.jiraKey && !entry.confluenceUrl) return;
  const old = store.get('recent', recordId(user))?.entries || [];
  const isSame = (e) => ['jiraKey', 'query'].every((key) => e[key] === entry[key]);
  const entries = [{ ...entry, title: str(title, 200), at: now() }, ...old.filter((e) => !isSame(e))].slice(0, KEEP);
  await store.put('recent', recordId(user), { entries });
}
