// Proposes a release from what Jira and Confluence say. The release ticket (RFP) is the source of truth;
// the Confluence page fills in what the ticket leaves open. A person confirms everything before it is saved.
import { isoDate, issueText } from './analyse.js';
import { readFromPage } from './from-page.js';
import { readTicket } from './from-ticket.js';
import { readRfp } from './rfp.js';

// Words in a title that often mean a database script, even when nobody wrote "database".
const DB_WORDS = /\b(columns?|tables?|inserts?|migrations?|stored proc\w*)\b/i;

export function buildDraft({ jira, conf, catalog, settings }) {
  const root = jira?.root;
  const issues = jira?.issues || [];
  const page = conf?.release;
  const { parts, database, findings } = root
    ? readTicket({ root, issues, page, catalog })
    : readFromPage({ issues, page, catalog });
  const rfp = readRfp(root?.description);
  const rootText = root ? issueText(root) : '';

  // ---- Facts such as dates and names: the ticket first, then the page.
  const inTicket = [
    ...(root?.description || '')
      .split('\n')
      .map((l) => l.match(/^[-*\s]*([^:|]{2,60}?)\s*[:|]\s*(.+)$/)?.slice(1))
      .filter(Boolean),
    ...Object.entries(root?.fields || {}),
  ];
  const ticketFact = (re) => inTicket.find(([name]) => re.test(name))?.[1] || '';
  const pageFact = (re) => page?.facts.find((f) => re.test(f.name))?.value || '';
  const fact = (re) => ticketFact(re) || pageFact(re);
  const date = (label, ...names) => {
    const read = (from) => names.map((re) => isoDate(from(re))).find(Boolean) || '';
    const [ticket, other] = [read(ticketFact), read(pageFact)];
    if (ticket && other && ticket !== other)
      parts.warn(`${root.key} says ${label} ${ticket}, the Confluence page says ${other}. The release ticket is used.`);
    return ticket || other;
  };
  const dates = {
    dev: date('DEV release', /dev release/i),
    prCall: date('PR call', /pr call/i),
    uat: date('UAT release', /uat release( date)?$/i),
    prod: date('PROD release', /prod(uction)?\b.*\b(release|deploy)/i, /^release date/i),
  };
  if (dates.prCall && dates.uat && dates.prCall > dates.uat)
    parts.warn(
      `The final release PR call (${dates.prCall}) is after the UAT release (${dates.uat}). A merge into main deploys UAT, so check these dates.`,
    );
  if (dates.uat && dates.prod && dates.uat > dates.prod)
    parts.warn(`The UAT release (${dates.uat}) is after the PROD release (${dates.prod}).`);
  const changeNumber = [ticketFact(/change (number|ticket)|^chg/i), rootText, pageFact(/change (number|ticket)|^chg/i)]
    .map((text) => text.match(/\bCHG\d{5,}\b/i)?.[0]?.toUpperCase())
    .find(Boolean);

  if (rfp.branch) {
    for (const t of parts.targets.values()) t.branch ||= rfp.branch;
    if (rfp.branch !== 'main')
      parts.warn(
        `The release branch is ${rfp.branch}, not main. Check that the pipeline builds from it, because your deployment steps say main.`,
      );
  }
  const dbWords = parts.items.filter((i) => DB_WORDS.test(i.feature)).map((i) => i.jira[0] || i.feature);
  if (dbWords.length && !database.evidence.length)
    parts.warn(
      `${dbWords.join(', ')} ${dbWords.length > 1 ? 'talk' : 'talks'} about database columns or tables, and nothing says whether a database script is needed. Ask the developer, then answer Yes for the database if so.`,
    );

  const order = (t) => ((t.kind === 'rhdh') === (settings.deployOrder === 'services-first') ? 1 : 0);
  const place = (t) => catalog.findIndex((c) => c.id === t.id);
  const targets = [...parts.targets.values()].sort((a, b) => order(a) - order(b) || place(a) - place(b));
  findings?.services.sort((a, b) => targets.findIndex((t) => t.id === a.id) - targets.findIndex((t) => t.id === b.id));
  const all = [rootText, page?.title, ...parts.items.map((i) => `${i.feature} ${i.comments}`)].join('\n');

  return {
    title: root?.summary || page?.title || 'New release',
    type: /\bhot ?fix|emergency/i.test(all)
      ? 'hotfix'
      : /vulnerab|remediation|package upgrade|maintenance/i.test(all)
        ? 'maintenance'
        : 'planned',
    jiraKey: root?.key || '',
    changeNumber: changeNumber || '',
    dates,
    overview: rfp.overview,
    branch: rfp.branch,
    downtime: rfp.downtime,
    clusters: rfp.clusters,
    validation: rfp.validation,
    deployer: fact(/^(?!.*(second|backup)).*(deploy(ment)? owner|deployer)/i),
    secondDeployer: fact(/(second|backup).*deploy/i),
    processOwner: settings.processOwner,
    windowStart: '',
    windowEnd: '',
    database: { needed: database.needed, notes: '', rollback: '', evidence: database.evidence },
    targets,
    items: parts.items,
    regression: page?.facts.filter((f) => /regression/i.test(f.name)).flatMap((f) => f.jira) || [],
    facts: page?.facts || [],
    sources: {
      jira: root ? { key: root.key, status: root.status, related: issues.map((i) => i.key) } : null,
      confluence: conf?.section
        ? { pageId: conf.page.id, title: conf.page.title, version: conf.page.version, section: conf.section.title }
        : null,
      readAt: new Date().toISOString(),
    },
    findings,
    warnings: parts.warnings,
  };
}
