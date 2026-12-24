import { getJson, SourceError } from './http.js';
import { unesc } from '../html.js';

export const KEY = /\b[A-Z][A-Z0-9_]{1,15}-\d+\b/g;
const NOT_JIRA = /^(SHA|UTF|ISO|TLS|AES|RFC|OI|STEP|HTTP|RSA)-/;
export const findKeys = (t) => [...new Set((String(t || '').match(KEY) || []).filter((k) => !NOT_JIRA.test(k)))];

/** Plain text from Jira's document format (Cloud) or a plain string (Data Center). */
export function adfText(n) {
  if (n == null) return '';
  if (typeof n === 'string') return n;
  if (Array.isArray(n)) return n.map(adfText).join('');
  const kids = () => (n.content || []).map(adfText).join('');
  switch (n.type) {
    case 'text': {
      const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
      return href && !n.text.includes(href) ? `${n.text} (${href})` : n.text || '';
    }
    case 'hardBreak':
      return '\n';
    case 'mention':
      return n.attrs?.text || '';
    case 'emoji':
      return '';
    case 'inlineCard':
    case 'blockCard':
    case 'embedCard':
      return `${n.attrs?.url || ''} `;
    case 'status':
      return n.attrs?.text || '';
    case 'date':
      return n.attrs?.timestamp ? new Date(Number(n.attrs.timestamp)).toISOString().slice(0, 10) : '';
    case 'listItem':
      return `- ${kids()}`;
    case 'tableCell':
    case 'tableHeader':
      return `${kids().trim().replace(/\n+/g, ', ')} | `;
    case 'tableRow':
      return `${kids().replace(/ \| $/, '')}\n`;
    case 'paragraph':
    case 'heading':
    case 'codeBlock':
    case 'blockquote':
      return `${kids()}\n`;
    default:
      return kids();
  }
}

function valueText(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(valueText).filter(Boolean).join(', ');
  if (v.type === 'doc') return adfText(v).trim();
  if (v.child) return `${v.value}: ${valueText(v.child)}`;
  return v.displayName || v.value || v.name || v.key || '';
}

// "parent" is the epic above the release, not a change in it.
const SKIP = new Set([
  'parent',
  'summary',
  'description',
  'comment',
  'issuelinks',
  'subtasks',
  'attachment',
  'worklog',
  'votes',
  'watches',
  'project',
  'timetracking',
  'progress',
  'aggregateprogress',
]);

export function normaliseIssue(raw) {
  if (!raw?.key || !raw.fields)
    throw new SourceError('This is not a Jira issue. Paste the full JSON answer of the issue request.', 400);
  const f = raw.fields;
  const fields = {};
  for (const [id, v] of Object.entries(f)) {
    if (SKIP.has(id)) continue;
    const t = valueText(v).trim();
    if (t && !/^\d+\|/.test(t)) fields[raw.names?.[id] || id] = t.slice(0, 4000);
  }
  return {
    key: raw.key,
    summary: f.summary || '',
    status: f.status?.name || '',
    type: f.issuetype?.name || '',
    assignee: f.assignee?.displayName || '',
    components: (f.components || []).map((c) => c.name),
    description: unesc(adfText(f.description)).trim(),
    comments: (f.comment?.comments || []).map((c) => ({
      by: c.author?.displayName || '',
      at: c.created,
      text: adfText(c.body).trim(),
    })),
    fields,
    links: [
      ...(f.issuelinks || []).map((l) => ({
        key: (l.outwardIssue || l.inwardIssue)?.key,
        rel: l.outwardIssue ? l.type?.outward : l.type?.inward,
      })),
      ...(f.subtasks || []).map((s) => ({ key: s.key, rel: 'subtask' })),
    ].filter((l) => l.key),
  };
}

export async function fetchIssue(conf, key) {
  if (!/^[A-Z][A-Z0-9_]{1,15}-\d+$/.test(key))
    throw new SourceError(`"${key}" is not a Jira ID. Example: ABC-123.`, 400);
  return normaliseIssue(await getJson('Jira', conf, `/rest/api/${conf.apiVersion}/issue/${key}?expand=names`));
}

/** Who the token belongs to. Fails with a clear message when Jira does not accept the sign-in. */
export async function jiraAccount(conf) {
  try {
    const me = await getJson('Jira', conf, `/rest/api/${conf.apiVersion}/myself`);
    return me.displayName || me.emailAddress || 'an account without a name';
  } catch (e) {
    if (![401, 404].includes(e.status)) throw e;
    throw new SourceError(
      e.status === 404
        ? `There is no Jira at ${conf.base}. Check JIRA_BASE in the .env file. It should look like https://your-site.atlassian.net`
        : `Jira did not accept ${conf.email || 'the sign-in'}. The Jira e-mail must belong to the person who made the token, the same one that works after "-u" in curl. If it is right, the token (JIRA_PAT in the .env file) is wrong, cancelled or expired: create a new one and restart the app.`,
      e.status,
    );
  }
}

/** Jira answers "not found" for a wrong ID and also for a wrong sign-in. This finds out which one it is. */
async function fetchRoot(conf, key) {
  try {
    return await fetchIssue(conf, key);
  } catch (e) {
    if (e.status !== 404) throw e;
    const account = await jiraAccount(conf);
    throw new SourceError(
      `Jira has no ticket ${key} that ${account} may see. Check the ID, or ask for access to that project.`,
      404,
    );
  }
}

/** The release ticket, every ticket it names or links to, and the subtasks of those tickets. */
export async function fetchRelease(conf, key) {
  const root = await fetchRoot(conf, key);
  const wanted = [
    ...new Set([
      ...findKeys(root.description),
      ...root.links.map((l) => l.key),
      ...Object.values(root.fields).flatMap(findKeys),
    ]),
  ].filter((k) => k !== root.key);
  const first = await fetchMany(conf, wanted);
  // A developer often writes the secret or the setting in a subtask.
  const parents = new Map();
  for (const issue of first.issues)
    for (const { key: sub, rel } of issue.links)
      if (rel === 'subtask' && sub !== root.key && !wanted.includes(sub)) parents.set(sub, issue.key);
  const second = await fetchMany(conf, [...parents.keys()]);
  const subtasks = second.issues.map((i) => ({ ...i, parent: parents.get(i.key) }));
  return { root, issues: [...first.issues, ...subtasks], warnings: [...first.warnings, ...second.warnings] };
}

export async function fetchMany(conf, keys, limit = 60) {
  const warnings = [];
  if (keys.length > limit)
    warnings.push(`The release refers to ${keys.length} Jira tickets. Only the first ${limit} were read.`);
  const queue = keys.slice(0, limit);
  const issues = [];
  const failed = new Map(); // message -> the tickets it is about
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let k; (k = queue.shift());) {
        try {
          issues.push(await fetchIssue(conf, k));
        } catch (e) {
          failed.set(e.message, [...(failed.get(e.message) || []), k]);
        }
      }
    }),
  );
  for (const [message, about] of failed) warnings.push(`${about.sort().join(', ')}: ${message}`);
  return { issues: issues.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)), warnings };
}
