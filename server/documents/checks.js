// Looks for mistakes in the documents themselves. The Procedures page lists them.
import { textOf } from '../html.js';
import { ROLES } from './roles.js';

/** Problems worth fixing in the documents themselves. */
export function checkDocs(docs) {
  const out = [];
  const spaces = new Map();
  for (const role of Object.keys(ROLES).filter((r) => r !== 'reference')) {
    const same = docs.filter((d) => d.role === role).map((d) => d.name);
    if (same.length > 1)
      out.push({
        level: 'warn',
        doc: same.join(', '),
        text: `Two or more documents are used for "${ROLES[role]}". The runbook will show the steps of all of them.`,
      });
  }
  for (const d of docs) {
    const text = textOf(d.html);
    for (const m of text.matchAll(/(?:\s-n|--namespace)[\s=]+([a-z0-9][a-z0-9-]{4,})/g)) {
      if (!spaces.has(m[1])) spaces.set(m[1], new Set());
      spaces.get(m[1]).add(d.name);
    }
    if (/v1\/kv|X-Vault-Token/i.test(text) && /"data"\s*:\s*\[/.test(text)) {
      out.push({
        level: 'stop',
        doc: d.name,
        text: 'The Vault write command sends "data" as a list [ ]. Vault KV version 2 expects one object { }. Check this before anyone runs it.',
      });
    }
    if (/X-Vault-Token/i.test(text) && /--request\s+POST/i.test(text)) {
      out.push({
        level: 'warn',
        doc: d.name,
        text: 'A Vault POST replaces the whole secret. Any key left out of the command is dropped from the new version. List the existing key names first, or use PATCH.',
      });
    }
    if (/\bone TAB\b|indent[^.\n]{0,30}\btab\b/i.test(text)) {
      out.push({
        level: 'warn',
        doc: d.name,
        text: 'The document says to indent YAML with a TAB. YAML does not allow tabs. Say "two spaces" instead.',
      });
    }
    if (/output\.json/.test(text) && /client_token/.test(text) && !/rm\s+(-f\s+)?output\.json/.test(text)) {
      out.push({
        level: 'warn',
        doc: d.name,
        text: 'The Vault login writes a live token to output.json and the document never deletes that file. Add a clean-up step.',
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
        doc: [...new Set(near.flatMap((n) => [...spaces.get(n)]))].join(', '),
        text: `Your documents use different spellings of the namespace: ${near.join(' and ')}. Only one can be right.`,
      });
  }
  return out;
}
