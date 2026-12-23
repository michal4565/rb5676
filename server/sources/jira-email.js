// The e-mail that is sent to Jira together with the token. Jira Cloud accepts a token only with the
// e-mail of the person who made it, which is usually first.last@company, not the user ID.
import { SourceError } from './http.js';
import { jiraAccount } from './jira.js';

const EMAIL = /^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/;
const simple = (word = '') =>
  word
    .normalize('NFD')
    .replace(/[^A-Za-z-]/g, '')
    .toLowerCase();

/** first.last@domain for this person. '' when there is no last name or no domain. */
export function emailFromName({ name = '', email = '' } = {}, domain = '') {
  const plain = name.replace(/[([].*$/, '').trim(); // without a remark such as "(Contractor)"
  const [last, first] = plain.split(',').map((x) => x.trim());
  const words = (first ? `${first} ${last}` : plain).split(/\s+/).map(simple).filter(Boolean);
  if (words.length < 2) return '';
  const [firstName, lastName] = [words[0], words.at(-1)];
  // The directory may already have the right address, such as sam1.rivera@company.
  const mailbox = email.split('@')[0].toLowerCase();
  const host = (domain || email.split('@')[1] || '').replace(/^@/, '').toLowerCase();
  const fits = mailbox.startsWith(firstName) && mailbox.endsWith(lastName) && mailbox.includes('.');
  return host ? `${fits ? mailbox : `${firstName}.${lastName}`}@${host}` : '';
}

/** The e-mail shown on the New release page: the one that worked last, else first.last of this person. */
export const suggestedEmail = (store, config, user) =>
  store.get('app', 'jira-email')?.email || emailFromName(user, config.emailDomain) || config.jira.email;

/**
 * Finds the e-mail that Jira accepts: first the given one, then JIRA_EMAIL from the .env file.
 * The one that works is kept for everybody, because all people use the same token.
 * Returns the connection to use from here on.
 */
export async function signInToJira(store, conf, given) {
  if (conf.auth !== 'basic' || !conf.base || !conf.token) return conf;
  if (given && !EMAIL.test(given)) throw new SourceError(`"${given}" is not an e-mail address.`, 400);
  let refused;
  for (const email of new Set([given, conf.email].filter(Boolean))) {
    const tried = { ...conf, email };
    try {
      await jiraAccount(tried);
    } catch (e) {
      if (e.status !== 401) throw e;
      refused ??= e;
      continue;
    }
    if (store.get('app', 'jira-email')?.email !== email) await store.put('app', 'jira-email', { email });
    return tried;
  }
  throw refused || new SourceError('Enter the Jira e-mail of the person who made the token.', 400);
}
