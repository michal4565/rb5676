// Finds the steps in a document. Three ways of writing are understood:
//   STEP SVC-CFG-05 — Title     then a list with Where:, Do:, Expected:, If not:, Evidence:, Warning:
//   [1] Title                   then the text of the step
//   only headings               then every heading becomes one step
import { dom, textOf } from '../html.js';

const STEP = /^STEP\s+([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+[a-z]?)\s*(?:[—–:.-]+\s*)?(.*)$/is;
const NUMBERED = /^\[(\d+)\]\s*(.*)$/s;
const LABEL = /^(where|do|expected|if not|evidence|warning|when|source|meta|note)\s*:\s*/i;
const FIELD = {
  where: 'where',
  do: 'do',
  expected: 'expected',
  'if not': 'ifNot',
  evidence: 'evidence',
  warning: 'warning',
  when: 'when',
  source: 'source',
  meta: 'meta',
  note: 'note',
};

function stripLabel(html) {
  // Removes "Do:" from the start of the HTML, even inside <strong>.
  return html
    .replace(
      /^(\s*(?:<(?:strong|b|em|p)>\s*)*)(?:where|do|expected|if not|evidence|warning|when|source|meta|note)\s*:\s*((?:<\/(?:strong|b|em)>)*)\s*/i,
      '$1$2',
    )
    .replace(/<(strong|b|em)>\s*<\/\1>/g, '')
    .trim();
}

function topic(text) {
  const t = text.toLowerCase().replace(/non[- ]sensitive|not sensitive/g, 'plainvalue');
  if (/sensitive|vault|secret|hcv/.test(t) && !/plainvalue/.test(t)) return 'secret';
  if (/plainvalue|configmap|environment file|values file/.test(t)) return 'config';
  return 'both';
}
const scope = (text) =>
  /any orion|all services|both/i.test(text)
    ? 'both'
    : /\brhdh\b/i.test(text)
      ? 'rhdh'
      : /\bservices?\b/i.test(text)
        ? 'service'
        : 'both';

export function parseSteps(html, prefix = 'DOC') {
  const blocks = dom(html).childNodes.filter((n) => n.nodeType === 1 || n.text.trim());
  const steps = [];
  const notes = [];
  const seen = new Map();
  let title = '';
  let heading = '';
  let sectionNo = 0;
  let cur = null;
  let note = null;

  const uniqueId = (id) => {
    const n = (seen.get(id) || 0) + 1;
    seen.set(id, n);
    return n === 1 ? id : `${id}.${n}`;
  };
  const start = (id, t) => {
    cur = {
      id: uniqueId(id),
      title: t || id,
      section: heading,
      topic: topic(`${heading} ${t}`),
      scope: scope(heading),
      chgTag: '',
      body: '',
    };
    steps.push(cur);
  };
  const addField = (li) => {
    const m = textOf(li.innerHTML).match(LABEL);
    if (!m) return false;
    const f = FIELD[m[1].toLowerCase()];
    const v = stripLabel(li.innerHTML);
    cur[f] = cur[f] ? `${cur[f]}<br>${v}` : v;
    if (f === 'meta') cur.chgTag = (textOf(v).match(/CHG tag:\s*([\w-]+)/i)?.[1] || '').toLowerCase();
    return true;
  };

  for (const b of blocks) {
    const tag = (b.rawTagName || '').toLowerCase();
    const out = b.nodeType === 1 ? b.outerHTML : `<p>${b.rawText}</p>`;
    const text = textOf(out);
    const hasMedia = /<img/.test(out);
    if (!text && !hasMedia) continue;
    const isHead = /^h[1-6]$/.test(tag);
    const boldOnly =
      tag === 'p' && /^<(strong|b)>[\s\S]*<\/\1>$/.test(b.innerHTML.trim()) && text.length < 120 && !LABEL.test(text);

    let m;
    if ((isHead || tag === 'p') && (m = text.match(STEP)) && text.length < 300) {
      note = null;
      start(m[1].toUpperCase(), m[2].trim());
      continue;
    }
    if ((isHead || tag === 'p') && (m = text.match(NUMBERED))) {
      note = null;
      const [first, ...rest] = m[2].split('\n');
      start(`${prefix}-${sectionNo || 1}.${m[1]}`, first.replace(/\s*[:-]\s*$/, ''));
      if (rest.length) cur.body += out;
      continue;
    }
    if (isHead || (boldOnly && !cur)) {
      if (!title && tag === 'h1') {
        title = text;
        heading = heading || '';
        note = { heading: 'About this document', html: '' };
        notes.push(note);
        cur = null;
        continue;
      }
      heading = text;
      sectionNo++;
      cur = null;
      note = { heading, html: '' };
      notes.push(note);
      continue;
    }
    if (cur) {
      if (tag === 'ul' || tag === 'ol') {
        const items = b.childNodes.filter((n) => n.nodeType === 1);
        const labelled = items.filter((li) => LABEL.test(textOf(li.innerHTML)));
        if (labelled.length) {
          for (const li of items) if (!addField(li)) cur.body += `<ul>${li.outerHTML}</ul>`;
        } else cur.body += out;
      } else if (tag === 'p' && LABEL.test(text) && !/^where/i.test(text) && addField(b)) {
        /* stored */
      } else cur.body += out;
    } else {
      if (!note) {
        note = { heading: heading || 'About this document', html: '' };
        notes.push(note);
      }
      note.html += out;
    }
  }

  let filled = notes.filter((n) => n.html);
  let mode = 'steps';
  if (!steps.length) {
    // A free-form document: each headed part becomes one step.
    mode = 'sections';
    filled.forEach((n, i) =>
      steps.push({
        id: `${prefix}-${i + 1}`,
        title: n.heading,
        section: '',
        topic: topic(n.heading),
        scope: scope(n.heading),
        chgTag: '',
        body: n.html,
      }),
    );
    filled = [];
  }
  for (const s of steps) {
    const all =
      Object.values(FIELD)
        .map((f) => s[f] || '')
        .join(' ') +
      s.body +
      s.title;
    s.tbd = /\bTBD\b/.test(textOf(all));
    s.openItems = [...new Set(textOf(all).match(/\bOI-\d+/g) || [])];
  }
  return { title, steps, notes: filled, mode };
}
