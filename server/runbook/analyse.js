// Reads the Jira and Confluence data and proposes what the release contains.
// Every guess keeps the text it came from, so a person can confirm it.
import { matchName, matchText } from '../catalog.js';
import { readRfp } from './rfp.js';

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
    const line = raw.replace(/https?:\/\/\S+/g, '').trim();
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

const mergeFlags = (a, b) => {
  for (const [t, f] of Object.entries(b)) {
    if (!a[t]) a[t] = structuredClone(f);
    else {
      if (RANK[f.value] > RANK[a[t].value]) a[t].value = f.value;
      a[t].evidence.push(...f.evidence);
    }
  }
  return a;
};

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

const issueText = (i) =>
  [
    i.summary,
    i.description,
    ...Object.entries(i.fields || {}).map(([k, v]) => `${k}: ${v}`),
    ...(i.comments || []).map((c) => c.text),
  ].join('\n');
const repoOf = (u) => u.match(/\/([^/]+)\/pull(?:-requests)?\/\d+/)?.[1] || '';
const isPr = (u) => /\/pull(?:-requests)?\/\d+/.test(u);
const prsIn = (t) => [...new Set((String(t).match(/https?:\/\/[^\s"'<>)\]]+/g) || []).filter(isPr))];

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

export function buildDraft({ jira, conf, catalog, settings }) {
  const warnings = [];
  const targets = new Map();
  const target = (c) => {
    if (!targets.has(c.id)) targets.set(c.id, newTarget(c));
    return targets.get(c.id);
  };
  const issues = new Map([...(jira?.issues || [])].map((i) => [i.key, i]));
  const root = jira?.root;
  const rel = conf?.release;
  const items = [];
  const releaseFlags = {};
  const seen = new Set();
  const rfp = readRfp(root?.description);

  // When the ticket names what is deployed, that list decides. A title that only mentions
  // another service ("Field order in OneApproval") must not add that service.
  const named = [
    ...new Map(
      rfp.services
        .flatMap((s) => {
          const exact = matchName(catalog, s);
          const found = exact ? [exact] : matchText(catalog, s);
          if (!found.length)
            warnings.push(
              `${root.key} deploys "${s}", but that name is not on your list of services. Choose it below.`,
            );
          return found;
        })
        .map((c) => [c.id, c]),
    ).values(),
  ];
  const mentioned = new Map(); // services outside that list, and the tickets that mention them

  const place = (it, issue) => {
    const text = [it.feature, it.comments, issue ? `${issue.summary}\n${issue.components.join('\n')}` : ''].join('\n');
    let found = it.services.map((s) => matchName(catalog, s)).filter(Boolean);
    found.push(...it.prs.map((p) => matchName(catalog, repoOf(p))).filter(Boolean));
    if (issue) found.push(...issue.components.map((s) => matchName(catalog, s)).filter(Boolean));
    if (!found.length) found = matchText(catalog, text);
    found = [...new Map(found.map((f) => [f.id, f])).values()];
    if (!named.length || it.services.length) return found;
    const inRelease = found.filter((f) => named.includes(f));
    for (const f of found)
      if (!named.includes(f)) mentioned.set(f.name, [...(mentioned.get(f.name) || []), it.jira[0]]);
    return inRelease.length || named.length > 1 ? inRelease : named;
  };

  const addItem = (it, its) => {
    const full = [it.feature, it.comments, it.dependency, ...its.map(issueText)].join('\n');
    it.prs = [...new Set([...it.prs, ...its.flatMap((i) => prsIn(issueText(i)))])];
    const where = place(it, its[0]);
    it.targets = where.map((w) => w.id);
    const flags = readFlags(full, it.jira[0] || it.feature.split('\n')[0]);
    for (const c of where) {
      const t = target(c);
      t.jiras = [...new Set([...t.jiras, ...it.jira])];
      const own = it.prs.filter((p) => matchName(catalog, repoOf(p))?.id === c.id);
      t.prs = [...new Set([...t.prs, ...(own.length || where.length > 1 ? own : it.prs)])];
      for (const k of ['config', 'secret', 'restart'])
        if (flags[k]) {
          if (flags[k].value !== 'no') t.flags[k] = true;
          t.evidence.push(...flags[k].evidence.map((e) => ({ ...e, topic: k, value: flags[k].value })));
        }
      if (c.kind === 'rhdh')
        t.plugins.push(...extractPlugins(full).filter((p) => !t.plugins.some((q) => q.package === p.package)));
    }
    if (flags.database) mergeFlags(releaseFlags, { database: flags.database });
    if (!where.length)
      warnings.push(
        `"${(it.feature || it.jira[0]).split('\n')[0]}" could not be matched to RHDH or a service. Choose it below.`,
      );
    items.push(it);
  };

  for (const r of rel?.items || []) {
    const its = r.jira.map((k) => issues.get(k)).filter(Boolean);
    r.jira.forEach((k) => seen.add(k));
    addItem({ ...r, feature: r.feature || its[0]?.summary || '', status: its[0]?.status || '' }, its);
  }
  // The "Jira(PR) List" of the ticket is the list of changes. Without one, every linked ticket is a change.
  const listed = rfp.tickets.length ? rfp.tickets : [...issues.values()].map((i) => ({ key: i.key, title: i.summary }));
  for (const { key, title } of listed) {
    if (seen.has(key)) continue;
    seen.add(key);
    const i = issues.get(key); // missing when that ticket could not be read; its title is still known
    addItem(
      {
        feature: i?.summary || title,
        jira: [key],
        assignee: i?.assignee || '',
        status: i?.status || '',
        prs: [],
        comments: '',
        services: [],
        dependency: '',
        devQa: '',
        uatQa: '',
        signoff: '',
        benefits: '',
      },
      i ? [i] : [],
    );
  }
  const extra = [...issues.values()].filter((i) => !seen.has(i.key));
  if (extra.length)
    warnings.push(
      `${root.key} is also linked to ${extra.map((i) => `${i.key} (${i.summary})`).join(', ')}. ${extra.length > 1 ? 'They are' : 'It is'} not in its Jira list, so not in the runbook.`,
    );
  for (const [name, keys] of mentioned)
    warnings.push(
      `${[...new Set(keys)].join(', ')} mentions ${name}, but the release ticket does not deploy it. Add it below if it is needed.`,
    );

  const dbWords = items.filter((i) => DB_WORDS.test(i.feature)).map((i) => i.jira[0] || i.feature);

  const rootText = root ? issueText(root) : '';
  if (root) {
    for (const c of named) {
      const t = target(c);
      if (!t.jiras.length) t.jiras.push(root.key);
    }
    // Services named in components of the release ticket.
    for (const c of root.components) {
      const m = matchName(catalog, c);
      if (m) target(m);
    }
    if (!items.length)
      for (const c of matchText(catalog, `${root.summary}\n${root.description}`)) target(c).jiras.push(root.key);
    const rh = catalog.find((c) => c.kind === 'rhdh');
    const plugins = extractPlugins(rootText);
    if (plugins.length && rh) {
      const t = target(rh);
      for (const p of plugins) if (!t.plugins.some((q) => q.package === p.package)) t.plugins.push(p);
    }

    const pending = {};
    for (const line of rootText.split('\n')) {
      const f = readFlags(line, root.key);
      if (!Object.keys(f).length) continue;
      if (f.database) mergeFlags(releaseFlags, { database: f.database });
      const onLine = matchText(catalog, line).filter((c) => targets.has(c.id));
      const to = onLine.length ? onLine : targets.size === 1 ? [...targets.values()] : [];
      for (const k of ['config', 'secret', 'restart']) {
        if (!f[k]) continue;
        if (!to.length) {
          mergeFlags(pending, { [k]: f[k] });
          continue;
        }
        for (const c of to) {
          const t = targets.get(c.id);
          if (f[k].value !== 'no') t.flags[k] = true;
          t.evidence.push(...f[k].evidence.map((e) => ({ ...e, topic: k, value: f[k].value })));
        }
      }
    }
    mergeFlags(releaseFlags, pending);
    for (const [k, f] of Object.entries(pending)) {
      if (f.value !== 'no')
        warnings.push(
          `${root.key} says a ${k === 'restart' ? 'restart' : `${k} change`} is needed but not for which service: "${f.evidence[0].text}". Tick it on the right service below.`,
        );
    }
  }

  for (const s of rel?.services || []) {
    const c = matchName(catalog, s.name);
    if (!c) {
      warnings.push(`The service "${s.name}" on the Confluence page is not on your Services page.`);
      continue;
    }
    if (s.branch) target(c).branch = s.branch;
    else if (targets.has(c.id))
      warnings.push(`${s.name} is in this release but its branch is empty on the Confluence page.`);
    else warnings.push(`${s.name} is listed on the Confluence page without a branch or a change. It was left out.`);
  }

  const rootPairs = [
    ...Object.entries(root?.fields || {}),
    ...(root?.description || '')
      .split('\n')
      .map((l) => l.match(/^[-*\s]*([^:|]{2,60}?)\s*[:|]\s*(.+)$/)?.slice(1))
      .filter(Boolean),
  ];
  const fact = (re) => rel?.facts.find((f) => re.test(f.name))?.value || rootPairs.find(([k]) => re.test(k))?.[1] || '';
  const dates = {
    dev: isoDate(fact(/dev release/i)),
    prCall: isoDate(fact(/pr call/i)),
    uat: isoDate(fact(/uat release( date)?$/i)),
    prod: isoDate(fact(/prod(uction)? (release|deploy)/i) || fact(/^release date/i)),
  };
  if (dates.prCall && dates.uat && dates.prCall > dates.uat)
    warnings.push(
      `The final release PR call (${dates.prCall}) is after the UAT release (${dates.uat}). A merge into main deploys UAT, so check these dates.`,
    );
  if (dates.uat && dates.prod && dates.uat > dates.prod)
    warnings.push(`The UAT release (${dates.uat}) is after the PROD release (${dates.prod}).`);
  const all = [rootText, rel?.title, ...(rel?.items || []).map((i) => `${i.feature} ${i.comments}`)].join('\n');
  const chg = (fact(/change (number|ticket)|^chg/i) || rootText).match(/\bCHG\d{5,}\b/i)?.[0]?.toUpperCase() || '';

  if (rfp.branch) {
    for (const t of targets.values()) t.branch ||= rfp.branch;
    if (rfp.branch !== 'main')
      warnings.push(
        `The release branch is ${rfp.branch}, not main. Check that the pipeline builds from it, because your deployment steps say main.`,
      );
  }
  if (dbWords.length && !releaseFlags.database)
    warnings.push(
      `${dbWords.join(', ')} ${dbWords.length > 1 ? 'talk' : 'talks'} about database columns or tables, and nothing says whether a database script is needed. Ask the developer, then tick Database below if so.`,
    );

  const list = [...targets.values()];
  const order = (t) => ((t.kind === 'rhdh') === (settings.deployOrder === 'services-first') ? 1 : 0);
  list.sort(
    (a, b) => order(a) - order(b) || catalog.findIndex((c) => c.id === a.id) - catalog.findIndex((c) => c.id === b.id),
  );

  return {
    title: rel?.title || root?.summary || 'New release',
    type: /\bhot ?fix|emergency/i.test(all)
      ? 'hotfix'
      : /vulnerab|remediation|package upgrade|maintenance/i.test(all)
        ? 'maintenance'
        : 'planned',
    jiraKey: root?.key || '',
    changeNumber: chg,
    dates,
    overview: rfp.overview,
    branch: rfp.branch,
    downtime: rfp.downtime,
    clusters: rfp.clusters,
    validation: rfp.validation,
    deployer: fact(/^(?!.*(second|backup)).*(deploy(ment)? owner|deployer)/i),
    secondDeployer: fact(/(second|backup).*deploy/i),
    backoutOwner: settings.backoutOwner,
    processOwner: settings.processOwner,
    windowStart: '',
    windowEnd: '',
    database: {
      needed: !!releaseFlags.database && releaseFlags.database.value !== 'no',
      notes: '',
      rollback: '',
      evidence: releaseFlags.database?.evidence || [],
    },
    targets: list,
    items,
    regression: rel?.facts.filter((f) => /regression/i.test(f.name)).flatMap((f) => f.jira) || [],
    facts: rel?.facts || [],
    sources: {
      jira: root ? { key: root.key, status: root.status, related: [...issues.keys()] } : null,
      confluence: conf?.section
        ? { pageId: conf.page.id, title: conf.page.title, version: conf.page.version, section: conf.section.title }
        : null,
      readAt: new Date().toISOString(),
    },
    warnings,
  };
}
