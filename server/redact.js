// Stops passwords and tokens being stored. Names such as ${WS_MANAGER_TOKEN} are kept.
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, () => '[REMOVED: private key]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, () => '[REMOVED: token]'],
  [
    /\b(?:ghp|gho|ghs|ghu|github_pat|glpat|ATATT|xox[abp]|hvs|hvb)[-_.]?[A-Za-z0-9_\-=.]{16,}/g,
    () => '[REMOVED: token]',
  ],
  [/\bAKIA[0-9A-Z]{16}\b/g, () => '[REMOVED: key]'],
  [
    /(\b[\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|_pat)\w*(?:"|'|&quot;)?\s*[:=]\s*(?:"|'|&quot;)*)([^\s"'<>&,;]{6,})/gi,
    (m, lead, v) => (looksSecret(v) ? `${lead}[REMOVED: secret]` : m),
  ],
  [
    /(\b(?:Bearer|Basic)\s+)([A-Za-z0-9+/_\-.=]{16,})/g,
    (m, lead, v) => (looksSecret(v) ? `${lead}[REMOVED: token]` : m),
  ],
];

function looksSecret(v) {
  if (/^[$<{*[(]/.test(v) || /^sha(256|384|512)-/.test(v) || /^https?:/.test(v)) return false;
  if (/^[A-Z][A-Z0-9_]*$/.test(v) && v.includes('_')) return false; // a variable name
  return /\d/.test(v) && /[A-Za-z]/.test(v);
}

export function redact(text) {
  let count = 0;
  let out = String(text ?? '');
  for (const [re, fn] of RULES)
    out = out.replace(re, (...a) => {
      const r = fn(...a);
      if (r !== a[0]) count++;
      return r;
    });
  return { text: out, count };
}

/** Applies redact() to every string inside a value. */
export function redactDeep(value) {
  let count = 0;
  const walk = (v) => {
    if (typeof v === 'string') {
      const r = redact(v);
      count += r.count;
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value), count };
}
