// Reads facts out of the text of a ticket or a page: changes that are needed, plugin versions, dates, pull requests.
// Every fact keeps the text it came from, so a person can confirm it.

export const TOPICS = ['config', 'secret', 'database', 'restart'];
const TOPIC_RE = {
  config: /\bconfig(?:map|uration)?s?\b|\burls?\b|\b(?:env(?:ironment)? )?variables?\b/i,
  secret: /\bsecrets?\b|\bvault\b|\bhcv\b|\bcyberark\b/i,
  database: /\bdatabases?\b|(?<!tops )\bdb\b|\bschema\b|\bsql\b|\bliquibase\b|\bflyway\b/i,
  restart: /\brestart/i,
};
const ACTION = /\b(updat|chang|add|new\b|requir|need|rotat|creat|remov|renam|modif|migrat|alter|replac)/i;
const NO = /^(no|n|na|n\/a|none|not required|not needed|not applicable|false|nil|-)\b/i;
const YES = /^(yes|y|true|required|needed)\b/i;
// Words in a title that often mean a database script, even when nobody wrote "database".
const DB_WORDS = /\b(columns?|tables?|inserts?|migrations?|stored proc\w*)\b/i;
const RANK = { no: 0, check: 1, yes: 2 };

export function readFlags(text, from) {
  const out = {};
  const note = (t, v, line) => {
    const cur = out[t];
    const ev = { from, text: line.trim().slice(0, 240) };
    if (!cur) out[t] = { value: v, evidence: [ev] };
    else {
      if (RANK[v] > RANK[cur.value]) cur.value = v;
      cur.evidence.push(ev);
    }
  };
  for (const raw of String(text || '').split('\n')) {
    // "[REMOVED: secret]" was put there by redact.js. It does not mean that a secret changes.
    const line = raw
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\[REMOVED: [a-z ]+\]/g, '')
      .trim();
    if (!line || line.length > 1000) continue;
    const pair = line.match(/^[-*\s]*([^:|]{2,80}?)\s*[:|]\s*(.+)$/);
    for (const t of TOPICS) {
      if (pair && TOPIC_RE[t].test(pair[1])) {
        const v = pair[2].trim();
        note(t, NO.test(v) ? 'no' : YES.test(v) || ACTION.test(v) ? 'yes' : 'check', line);
      } else if (TOPIC_RE[t].test(line) && ACTION.test(line)) {
        note(t, /\b(no|not|without|doesn.t|don.t)\b/i.test(line) ? 'no' : 'yes', line);
      }
    }
  }
  return out;
}

export const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
export function extractPlugins(text) {
  const t = String(text || '');
  const found = [];
  const re =
    /(sha512-[A-Za-z0-9+/=]{20,})|((?:@[a-z0-9-]+\/)?[a-z][a-z0-9._-]*[a-z0-9])(?:@|[-](?=\d+\.\d+\.\d+\S*\.tgz)| +(?:version:? *)?v?(?=\d+\.\d+\.\d+))v?(\d+\.\d+\.\d+(?:-[\w.]+?)?)(?=\.tgz|[^\w.-]|\.?$|\.\s)/gim;
  for (const m of t.matchAll(re)) {
    if (m[1]) found.push({ integrity: m[1], at: m.index });
    else if (/plugin|backend|frontend|theme|^@|orion/i.test(m[2]))
      found.push({ package: m[2], version: m[3], at: m.index });
  }
  // An integrity value is only paired when the order leaves no doubt. A wrong
  // pair would be worse than an empty box that a person fills in.
  const alternates =
    found.length % 2 === 0 &&
    found.every((f, i) => !!f.integrity === !!found[i % 2].integrity) &&
    !!found[0]?.integrity !== !!found[1]?.integrity;
  const pk = found
    .map((f, i) => {
      if (!f.package) return null;
      const before = found[i - 1];
      const yaml =
        before?.integrity &&
        /^\s*['"]?\s*,?\s*\n?[\s-]*package:\s*['"]?\S*$/.test(t.slice(before.at + before.integrity.length, f.at));
      const pair = yaml ? before : alternates ? found[i % 2 ? i - 1 : i + 1] : null;
      return { package: f.package, version: f.version, integrity: pair?.integrity || '' };
    })
    .filter(Boolean);
  const best = new Map();
  for (const p of pk) {
    const old = best.get(p.package);
    if (!old || (!old.integrity && p.integrity)) best.set(p.package, p);
  }
  return [...best.values()];
}

export function isoDate(s) {
  const t = String(s || '');
  let m = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (m) return m[0];
  m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/);
  if (m && +m[1] <= 12 && +m[2] <= 31) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  // The month may be typed twice by mistake, as in "25 Nov Nov 2026".
  m = t.match(/\b(\d{1,2})[- ]([A-Za-z]{3})[a-z]*(?:[- ,]+[A-Za-z]{3}[a-z]*)?[- ,]+(20\d\d)\b/);
  const i = m
    ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase())
    : -1;
  return i >= 0 ? `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

export const issueText = (i) =>
  [
    i.summary,
    i.description,
    ...Object.entries(i.fields || {}).map(([k, v]) => `${k}: ${v}`),
    ...(i.comments || []).map((c) => c.text),
  ].join('\n');
export const repoOf = (u) => u.match(/\/([^/]+)\/pull(?:-requests)?\/\d+/)?.[1] || '';
const isPr = (u) => /\/pull(?:-requests)?\/\d+/.test(u);
export const prsIn = (t) => [...new Set((String(t).match(/https?:\/\/[^\s"'<>)\]]+/g) || []).filter(isPr))];

export const newTarget = (c) => ({
  id: c.id,
  name: c.name,
  kind: c.kind,
  build: '',
  branch: '',
  prs: [],
  jiras: [],
  flags: { config: false, secret: false, restart: false },
  evidence: [],
  variables: [],
  plugins: [],
  notes: '',
});

// ---- What a ticket says about settings, secrets, the database and restarts, line by line
const VARIABLE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const SECRET_NAME = /TOKEN|SECRET|PASSW|PWD|CREDENTIAL|PRIVATE|API_?KEY|_KEY$|_PAT$/;
const LABEL = /^[-*•\s]*([^:|]{2,80}?)\s*[:|]\s*(.*)$/;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
const CHANGED = /\b(updat|chang|rotat|modif|replac|renew)/i;
const isSetting = (topic) => topic === 'config' || topic === 'secret';

/**
 * Returns [{ topic, value: 'yes' | 'no' | 'check', from, text, services, variables, shared }].
 * findServices(line) names the services in a line. A "Secret/Config Update: Yes" also covers the lines below it,
 * until the next label. shared: the line speaks of settings and secrets in one word, so it does not say which one.
 */
export function readStatements(text, from, findServices) {
  const out = [];
  let topics = null; // the question that the lines below still belong to
  let heading = []; // "CIMS Service:" is for the lines below it
  const add = (line, about, services, valueOf) => {
    const names = [...new Set(line.match(VARIABLE) || [])];
    const both = about.includes('config') && about.includes('secret');
    // With both topics on one line, the names tell which one is meant.
    const topicOf = (name) => (both ? (SECRET_NAME.test(name) ? 'secret' : 'config') : about.find(isSetting));
    for (const topic of about) {
      const value = valueOf(topic);
      const mine = value === 'no' || !isSetting(topic) ? [] : names.filter((n) => topicOf(n) === topic);
      if (both && isSetting(topic) && value !== 'no' && names.length && !mine.length) continue;
      out.push({
        topic,
        value,
        from,
        text: line.slice(0, 240),
        services,
        shared: both && isSetting(topic) && !names.length,
        variables: mine.map((name) => {
          const sensitive = topic === 'secret' || SECRET_NAME.test(name);
          return { name, type: CHANGED.test(line) ? 'C' : sensitive ? 'B' : 'A', sensitive, oldName: '', values: {} };
        }),
      });
    }
  };
  const lines = String(text || '')
    .split('\n')
    .filter((l) => l.trim());
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    const services = findServices(line);
    const flags = readFlags(line, from);
    const found = Object.keys(flags);
    if (found.length) {
      add(line, found, services, (topic) => flags[topic].value);
      topics = found.filter((t) => isSetting(t) && flags[t].value !== 'no');
      heading = services;
      continue;
    }
    if (!topics?.length) continue;
    const label = line.match(LABEL)?.[1];
    const names = line.match(VARIABLE);
    if (label && !findServices(label).length && !label.match(VARIABLE)) {
      topics = null; // another question starts here
      continue;
    }
    if (services.length) heading = services;
    // "CIMS Service:" with names below it is only a heading.
    if (!names && line.endsWith(':') && lines[i + 1]?.match(VARIABLE)) continue;
    if (names || (services.length && (BULLET.test(raw) || label))) add(line, topics, heading, () => 'yes');
  }
  return out;
}
