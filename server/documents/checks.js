// Looks for mistakes in the documents themselves. The Procedures page lists them, with how to fix each one.
// The checks run on the newest text every time, so a problem is gone as soon as a corrected file is uploaded.
import { textOf } from '../html.js';
import { ROLES } from './roles.js';

/** Problems worth fixing in the documents themselves. */
export function checkDocs(docs) {
  const out = [];
  const spaces = new Map();
  for (const d of docs.filter((x) => x.unknown))
    out.push({
      level: 'warn',
      docs: [d],
      text: `${d.name} seems to be for a service called "${d.unknown}", which is not in your list of services. It is not used.`,
      fix: 'Add that service under Settings, or choose above which service the document is for.',
    });
  // Several documents are fine when each one is for another service, or only adds steps.
  const inPlace = docs.filter((d) => d.role !== 'reference' && !d.adds && !d.unknown);
  const groups = Map.groupBy(inPlace, (d) => `${d.role} ${[...(d.services || [])].sort()}`);
  for (const same of groups.values()) {
    const { role } = same[0];
    if (same.length > 1)
      out.push({
        level: 'warn',
        docs: same,
        text: `Two or more documents are used for "${ROLES[role]}". The runbook will show the steps of all of them.`,
        fix: 'Keep one, or put the name of the service in the file name when each is for another service. Choose Stop using for the other one, or change what it is used for.',
      });
  }
  for (const d of docs) {
    const text = textOf(d.html);
    for (const m of text.matchAll(/(?:\s-n|--namespace)[\s=]+([a-z0-9][a-z0-9-]{4,})/g)) {
      if (!spaces.has(m[1])) spaces.set(m[1], new Set());
      spaces.get(m[1]).add(d);
    }
    if (/v1\/kv|X-Vault-Token/i.test(text) && /"data"\s*:\s*\[/.test(text)) {
      out.push({
        level: 'stop',
        docs: [d],
        text: 'The Vault write command sends "data" as a list [ ]. Vault KV version 2 expects one object { }. Check this before anyone runs it.',
        fix: 'In Word, change "data": [ ... ] to "data": { ... } in the Vault command.',
      });
    }
    if (/X-Vault-Token/i.test(text) && /--request\s+POST/i.test(text)) {
      out.push({
        level: 'warn',
        docs: [d],
        text: 'A Vault POST replaces the whole secret. Any key left out of the command is dropped from the new version. List the existing key names first, or use PATCH.',
        fix: 'In Word, add a step before it that lists the key names, or use PATCH with the header Content-Type: application/merge-patch+json. Then write PATCH in the command.',
      });
    }
    if (/\bone TAB\b|indent[^.\n]{0,30}\btab\b/i.test(text)) {
      out.push({
        level: 'warn',
        docs: [d],
        text: 'The document says to indent YAML with a TAB. YAML does not allow tabs. Say "two spaces" instead.',
        fix: 'In Word, replace "one TAB" with "two spaces".',
      });
    }
    if (/output\.json/.test(text) && /client_token/.test(text) && !/rm\s+(-f\s+)?output\.json/.test(text)) {
      out.push({
        level: 'warn',
        docs: [d],
        text: 'The Vault login writes a live token to output.json and the document never deletes that file. Add a clean-up step.',
        fix: 'In Word, add the command rm -f output.json after the token is used.',
      });
    }
  }
  if (spaces.size > 1) {
    const near = [...spaces.keys()].filter((a) =>
      [...spaces.keys()].some((b) => a !== b && a.slice(-8) === b.slice(-8)),
    );
    if (near.length)
      out.push({
        level: 'stop',
        docs: [...new Set(near.flatMap((n) => [...spaces.get(n)]))],
        text: `Your documents use different spellings of the namespace: ${near.join(' and ')}. Only one can be right.`,
        fix: 'In Word, use Find and Replace to write the right namespace in all of them.',
      });
  }
  return out.map((p) => ({ ...p, docs: p.docs.map(({ id, name }) => ({ id, name })) }));
}
