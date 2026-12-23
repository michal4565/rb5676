import { getJson, SourceError } from './http.js';
import { dom, esc, textOf } from '../html.js';
import { findKeys } from './jira.js';

/** Accepts a page number, or any kind of page link. Only the number or title is used, never the host. */
export function pageRef(input) {
  const s = String(input || '').trim();
  const id =
    s.match(/^\d+$/)?.[0] ||
    s.match(/pageId=(\d+)/i)?.[1] ||
    s.match(/\/pages\/(?:[^/]+\/)?(\d+)/)?.[1] ||
    shortLinkId(s);
  if (id) return { id };
  const m = s.match(/\/display\/([^/?#]+)\/([^/?#]+)/);
  if (m) return { space: decodeURIComponent(m[1]), title: decodeURIComponent(m[2].replace(/\+/g, ' ')) };
  const numbers = s.match(/\d{6,}/g) || []; // for example PAGE_ID="123456789"
  if (numbers.length === 1) return { id: numbers[0] };
  throw new SourceError(
    'There is no page number in this. On the Confluence page open the menu "...", choose Page Information, and copy the number after pageId= in the address.',
    400,
  );
}

/** Confluence's short links, /x/AbCd, hold the page number as base64, with the lowest byte first. */
function shortLinkId(link) {
  const code = link.match(/\/x\/([\w-]{3,11})\/?$/)?.[1];
  if (!code) return '';
  const bytes = Buffer.from(code.replace(/-/g, '/').replace(/_/g, '+'), 'base64');
  return String(bytes.reduceRight((number, byte) => number * 256 + byte, 0));
}

/** Who the token belongs to. */
export async function confluenceAccount(conf) {
  try {
    const me = await getJson('Confluence', conf, '/rest/api/user/current');
    if (me.type === 'anonymous') throw new SourceError('Confluence did not accept the token. Check CONF_PAT.', 401);
    return me.displayName || me.username || 'an account without a name';
  } catch (e) {
    if (e.status !== 404) throw e;
    throw new SourceError(
      `There is no Confluence at ${conf.base}. Check CONF_BASE in the .env file. The address often ends in /confluence.`,
      404,
    );
  }
}

const cache = new Map();
export async function fetchPage(conf, input) {
  const ref = pageRef(input);
  const k = JSON.stringify(ref);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.page;
  const expand = 'expand=body.storage,body.view,version,space';
  let raw;
  if (ref.id)
    raw = await getJson('Confluence', conf, `/rest/api/content/${ref.id}?${expand}`).catch(async (e) => {
      if (e.status !== 404) throw e;
      const account = await confluenceAccount(conf);
      throw new SourceError(`Confluence has no page ${ref.id} that ${account} may see. Check the number.`, 404);
    });
  else {
    const r = await getJson(
      'Confluence',
      conf,
      `/rest/api/content?spaceKey=${encodeURIComponent(ref.space)}&title=${encodeURIComponent(ref.title)}&${expand}`,
    );
    raw = r.results?.[0];
    if (!raw) throw new SourceError(`Confluence has no page called "${ref.title}" in space ${ref.space}.`, 404);
  }
  const page = normalisePage(raw);
  cache.clear();
  cache.set(k, { at: Date.now(), page });
  return page;
}

export function normalisePage(raw) {
  const storage = raw?.body?.storage?.value || '';
  const view = raw?.body?.view?.value || '';
  if (!storage && !view)
    throw new SourceError('The Confluence answer has no page text. The request must include ?expand=body.storage', 400);
  return {
    id: raw.id || '',
    title: raw.title || 'Pasted page',
    version: raw.version?.number || null,
    updatedAt: raw.version?.when || '',
    storage,
    view,
  };
}

export function pageFromText(text) {
  const t = text.trim();
  if (t.startsWith('{')) {
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      throw new SourceError('The pasted Confluence text is not complete JSON.', 400);
    }
    return normalisePage(j.results ? j.results[0] : j);
  }
  return { id: '', title: 'Pasted page', version: null, updatedAt: '', storage: t, view: '' };
}

const prep = (h) =>
  h.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) => esc(t)).replace(/<((?:ri|ac):[\w-]+)([^>]*)\/>/g, '<$1$2></$1>');
const tagOf = (n) => (n.rawTagName || '').toLowerCase();
const kids = (n) => n.childNodes.filter((c) => c.nodeType === 1 || c.text.trim());

/** Splits a page into expandable panels and headed parts. */
export function sectionsOf(html) {
  const out = [];
  const add = (title, type, inner) => out.push({ id: String(out.length), title: title.trim(), type, html: inner });
  const visit = (nodes) => {
    let open = [];
    for (const n of nodes) {
      const tag = tagOf(n);
      const expand = panel(n);
      if (expand) {
        open.forEach((s) => {
          s.html += n.outerHTML;
        });
        add(expand.title, 'panel', expand.html);
      } else if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        open = open.filter((s) => s.level < level);
        open.forEach((s) => {
          s.html += n.outerHTML;
        });
        add(textOf(n.outerHTML), 'heading', '');
        const s = out.at(-1);
        s.level = level;
        open.push(s);
      } else {
        open.forEach((s) => {
          s.html += n.nodeType === 1 ? n.outerHTML : n.rawText;
        });
        if (n.nodeType === 1 && !/^(table|p|ul|ol|pre)$/.test(tag)) visit(kids(n));
      }
    }
  };
  visit(kids(dom(prep(html))));
  return out.filter((s) => s.title);
}

function panel(n) {
  if (tagOf(n) === 'ac:structured-macro' && n.getAttribute('ac:name') === 'expand') {
    const p = kids(n).find((c) => tagOf(c) === 'ac:parameter' && c.getAttribute('ac:name') === 'title');
    const b = kids(n).find((c) => tagOf(c) === 'ac:rich-text-body');
    return { title: p ? textOf(p.innerHTML) : 'Expand', html: b?.innerHTML || '' };
  }
  if (tagOf(n) === 'div' && /\bexpand-container\b/.test(n.getAttribute('class') || '')) {
    return {
      title: textOf(n.querySelector('.expand-control-text')?.innerHTML || ''),
      html: n.querySelector('.expand-content')?.innerHTML || '',
    };
  }
  return null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "December 4", "12/04", "4-Dec-2026" and "2026-12-04" all become "12/4". Years are ignored. */
export function normDates(s) {
  const word = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const mm = (w) => MONTHS.indexOf(w.toLowerCase()) + 1;
  return String(s)
    .toLowerCase()
    .replace(/\b20\d\d-(\d\d)-(\d\d)\b/g, (_, m, d) => `${+m}/${+d}`)
    .replace(
      new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]${word}(?:[ ,-]+20\\d\\d)?\\b`, 'g'),
      (_, d, w) => `${mm(w)}/${+d}`,
    )
    .replace(
      new RegExp(`\\b${word}[ -]*(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? *20\\d\\d)?`, 'g'),
      (_, w, d) => `${mm(w)}/${+d}`,
    )
    .replace(/\b0?(\d{1,2})\/0?(\d{1,2})(?:\/(?:20)?\d\d)?\b/g, (_, m, d) => `${+m}/${+d}`)
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
}

export function findSections(sections, query) {
  const q = normDates(query);
  if (!q) return [];
  const words = q.split(' ');
  const has = (t, w) => new RegExp(`(^|[^a-z0-9/])${w.replace(/[/]/g, '\\/')}($|[^a-z0-9/])`).test(t);
  return sections
    .map((s) => {
      const t = normDates(s.title);
      const score =
        t === q ? 100 : t.includes(q) && words.every((w) => has(t, w)) ? 80 : words.every((w) => has(t, w)) ? 60 : 0;
      return { s, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score || b.s.html.length - a.s.html.length)
    .map((x) => x.s);
}

/** Used when the text is not a title: take everything from that text to the end text, or to the next title. */
export function sliceByText(html, from, to) {
  const flat = [];
  const visit = (nodes) =>
    nodes.forEach((n) => {
      const p = panel(n);
      if (p) {
        flat.push({ head: true, text: p.title, html: `<h3>${esc(p.title)}</h3>` });
        visit(kids(dom(p.html)));
      } else if (n.nodeType === 1 && /^(div|section|ac:.*)$/.test(tagOf(n))) visit(kids(n));
      else
        flat.push({
          head: /^h[1-6]$/.test(tagOf(n)),
          text: textOf(n.outerHTML || n.rawText),
          html: n.outerHTML || n.rawText,
        });
    });
  visit(kids(dom(prep(html))));
  const f = normDates(from);
  const start = flat.findIndex((b) => normDates(b.text).includes(f));
  if (start < 0) return null;
  let end = flat.findIndex((b, i) => i > start && (to ? normDates(b.text).includes(normDates(to)) : b.head));
  if (end < 0) end = flat.length;
  return {
    id: 'text',
    title: from,
    type: 'text',
    html: flat
      .slice(start, end)
      .map((b) => b.html)
      .join(''),
  };
}

const ownRows = (t) =>
  t.querySelectorAll('tr').filter((r) => {
    let p = r.parentNode;
    while (p && tagOf(p) !== 'table') p = p.parentNode;
    return p === t;
  });
const cellsOf = (r) => r.childNodes.filter((c) => /^t[dh]$/.test(tagOf(c)));
const lines = (h) =>
  textOf(h)
    .split('\n')
    .map((x) => x.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);

function cell(c) {
  const h = c.innerHTML;
  const keys = c
    .querySelectorAll('ac\\:parameter')
    .filter((p) => p.getAttribute('ac:name') === 'key')
    .map((p) => p.text.trim());
  const text = textOf(h.replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/g, ' '));
  const urls = [...new Set([...h.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replace(/&amp;/g, '&')))];
  return {
    text,
    keys: [
      ...new Set([
        ...keys,
        ...findKeys(text),
        ...[...h.matchAll(/data-jira-key="([^"]+)"/g)].map((m) => m[1]),
        ...urls.filter((u) => /\/browse\//.test(u)).flatMap(findKeys),
      ]),
    ],
    urls,
    lines: lines(h.replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/g, ' ')),
  };
}

const COLS = {
  feature: /feature|patch|plugin|change/i,
  jira: /jira/i,
  assignee: /assignee|developer|owner/i,
  devQa: /dev qa/i,
  uatQa: /uat qa/i,
  pr: /^pr\b|pull/i,
  comments: /comment|remark/i,
  signoff: /sign ?off/i,
  services: /deployable|service/i,
  dependency: /dependenc/i,
  benefits: /benefit/i,
};

export function parseRelease(section) {
  const rel = { title: section.title, facts: [], services: [], items: [] };
  for (const t of dom(prep(section.html)).querySelectorAll('table')) {
    const rows = ownRows(t)
      .map(cellsOf)
      .filter((r) => r.length);
    if (!rows.length) continue;
    const head = rows[0].map((c) => textOf(c.innerHTML));
    if (head.length >= 4 && head.some((h) => COLS.jira.test(h) || COLS.feature.test(h))) {
      const map = {};
      for (const [k, re] of Object.entries(COLS)) {
        const i = head.findIndex((h, j) => re.test(h) && !Object.values(map).includes(j));
        if (i >= 0) map[k] = i;
      }
      for (const r of rows.slice(1)) {
        const c = r.map(cell);
        const g = (k) => c[map[k]] || { text: '', keys: [], urls: [], lines: [] };
        if (!c.some((x) => x.text || x.keys.length)) continue;
        rel.items.push({
          feature: g('feature').text,
          jira: g('jira').keys.length ? g('jira').keys : [...new Set(c.flatMap((x) => x.keys))],
          assignee: g('assignee').text,
          devQa: g('devQa').text,
          uatQa: g('uatQa').text,
          prs: g('pr').urls,
          comments: g('comments').text,
          signoff: g('signoff').text,
          services: g('services').lines,
          dependency: g('dependency').text,
          benefits: g('benefits').text,
        });
      }
    } else if (rows.every((r) => r.length <= 2)) {
      for (const r of rows) {
        const name = textOf(r[0].innerHTML);
        const v = r[1] ? cell(r[1]) : { text: '', keys: [] };
        if (!name) continue;
        const value = v.text || v.keys.join(', ');
        if (
          /service|manager|^rhdh|plugin/i.test(name) &&
          !/release|sign|date|call|number|regression|change/i.test(name)
        )
          rel.services.push({ name, branch: value });
        else rel.facts.push({ name, value, jira: v.keys });
      }
    }
  }
  return rel;
}

/** Finds the wanted part of the page and reads its tables. */
export function readPage(page, { query = '', endText = '', sectionId = '' } = {}) {
  const src = page.view || page.storage;
  const sections = sectionsOf(src);
  let section = sectionId ? sections.find((s) => s.id === sectionId) : null;
  let matches = [];
  if (!section && query) {
    matches = findSections(sections, query);
    section = matches[0] || sliceByText(src, query, endText);
  }
  const list = sections.map(({ id, title, type }) => ({ id, title, type }));
  if (!section) return { sections: list, matches: [], section: null, release: null };
  const release = parseRelease(section);
  if (page.view && page.storage) {
    // The rendered page can lack Jira IDs that load later. The stored page has them.
    const twin = sectionsOf(page.storage).find((s) => s.title === section.title);
    const other = twin && parseRelease(twin);
    if (other?.items.length === release.items.length)
      release.items.forEach((it, i) => {
        if (!it.jira.length) it.jira = other.items[i].jira;
        if (!it.prs.length) it.prs = other.items[i].prs;
      });
  }
  return {
    sections: list,
    matches: matches.map((m) => m.id),
    section: { id: section.id, title: section.title, text: textOf(section.html).slice(0, 20000) },
    release,
  };
}
