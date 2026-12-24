// The release ticket (RFP) decides what is deployed and what changes. This file reads it the way a person does:
//   1. the services that the ticket names,
//   2. the Jira IDs in its description, each one opened to see which service it changes and what it needs,
//   3. for each question (settings, secrets, database, restart): what the RFP says, then what its Jira IDs say,
//   4. the Confluence page, which only adds details. It never adds a service or a change.
import { matchName, servicesIn } from '../catalog.js';
import { TOPICS, issueText, prsIn, readStatements } from './analyse.js';
import { Parts, unique } from './parts.js';
import { readRfp } from './rfp.js';

const NAMES = {
  config: 'configuration change',
  secret: 'secret change',
  database: 'database change',
  restart: 'restart',
};
const namesOf = (services) => services.map((s) => s.name).join(', ');
const isYes = (s) => s.value !== 'no';

export function readTicket({ root, issues, page, catalog }) {
  const parts = new Parts(catalog);
  const rfp = readRfp(root.description);
  const find = (text) => servicesIn(catalog, text);
  const byKey = new Map(issues.map((i) => [i.key, i]));

  // ---- 1. The services that the RFP names. When it names any, that list decides.
  const lookUp = (name) => {
    const exact = matchName(catalog, name);
    return exact ? [exact] : find(name);
  };
  for (const name of rfp.services)
    if (!lookUp(name).length)
      parts.warn(`${root.key} deploys "${name}", but that name is not on your list of services. Choose it below.`);
  const fromLine = unique(rfp.services.flatMap(lookUp));
  const named = fromLine.length ? fromLine : unique(root.components.flatMap((c) => matchName(catalog, c) || []));
  const why = new Map(named.map((s) => [s.id, `Named in ${root.key}`]));
  for (const s of named) parts.target(s);

  // ---- 2. The Jira IDs in the RFP, one by one.
  const inList = rfp.tickets.filter((t) => t.key !== root.key);
  const listed = inList.length
    ? inList
    : issues.filter((i) => !i.parent).map((i) => ({ key: i.key, title: i.summary, notes: [] }));
  if (!listed.length)
    parts.warn(`${root.key} names no Jira IDs, so the app could only read the release ticket itself.`);
  const pageItems = new Map((page?.items || []).flatMap((item) => item.jira.map((key) => [key, item])));

  const changes = listed.map(({ key, title, notes }) => {
    const issue = byKey.get(key); // missing when that ticket could not be opened; its short text is still known
    const own = [issue, ...issues.filter((i) => i.parent === key)].filter(Boolean);
    const text = [title, ...notes, ...own.map(issueText)].join('\n');
    const onPage = pageItems.get(key);
    const prs = unique([
      ...prsIn(text),
      ...(onPage?.prs || []).filter((p) => parts.serviceOfPr(p) || named.length === 1),
    ]);
    // From the clearest sign to the weakest one.
    const signs = [
      [
        ...own.flatMap((i) => [...readRfp(i.description).services, ...i.components]).flatMap(lookUp),
        ...prsIn(text).flatMap((p) => parts.serviceOfPr(p) || []),
      ],
      find([title, issue?.summary, ...notes].join('\n')),
      find(text),
    ].map(unique);
    const change = { key, title: title || issue?.summary || '', issue, text, prs, onPage };
    if (!named.length) return { ...change, services: signs.find((s) => s.length) || [] };

    // The RFP named the services. The ticket, and else the page, only tells which of them it is about.
    const pageSign = [...(onPage?.services || []).flatMap(lookUp), ...prs.flatMap((p) => parts.serviceOfPr(p) || [])];
    const inRelease = [...signs, pageSign].map((s) => named.filter((n) => s.includes(n))).find((s) => s.length) || [];
    for (const s of unique([...signs[0], ...signs[1]]))
      if (!named.includes(s))
        parts.warn(
          `${key} mentions ${s.name}, but the release ticket does not deploy it. Add it below if it is needed.`,
        );
    return { ...change, services: inRelease.length || named.length > 1 ? inRelease : named };
  });

  for (const c of changes) {
    const { issue, onPage } = c;
    parts.addItem(
      {
        feature: c.title,
        jira: [c.key],
        assignee: issue?.assignee || onPage?.assignee || '',
        status: issue?.status || '',
        prs: c.prs,
        comments: onPage?.comments || '',
        dependency: onPage?.dependency || '',
        devQa: onPage?.devQa || '',
        uatQa: onPage?.uatQa || '',
        signoff: onPage?.signoff || '',
        benefits: onPage?.benefits || '',
      },
      c.services,
      c.text,
    );
    for (const s of c.services) if (!why.has(s.id)) why.set(s.id, `${c.key}: ${c.title}`);
    if (!c.services.length)
      parts.warn(
        `${c.key} (${c.title}) does not say which service it changes. Check that its service is listed below.`,
      );
  }
  const known = new Set(listed.map((t) => t.key));
  const extra = issues.filter((i) => !i.parent && !known.has(i.key));
  if (extra.length)
    parts.warn(
      `${root.key} is also linked to ${extra.map((i) => `${i.key} (${i.summary})`).join(', ')}. ${extra.length > 1 ? 'They are' : 'It is'} not in its Jira list, so not in the runbook.`,
    );

  // ---- 3. Settings, secrets, database and restart.
  const { comments, ...withoutComments } = root;
  // A line about a listed ticket belongs to that ticket and was read above.
  const rootText = issueText(withoutComments)
    .split('\n')
    .filter((line) => ![...known].some((key) => line.includes(key)))
    .join('\n');
  const said = readStatements(rootText, root.key, find);
  if (!named.length)
    for (const s of said.filter(isYes).flatMap((x) => x.services)) {
      if (!why.has(s.id)) why.set(s.id, `Named in ${root.key}`);
      parts.target(s);
    }
  if (!parts.targets.size)
    for (const s of find(`${root.summary}\n${root.description}`)) {
      why.set(s.id, `Mentioned in ${root.key}`);
      parts.target(s).jiras.push(root.key);
    }
  const portal = catalog.find((c) => c.kind === 'rhdh');
  if (portal && (!named.length || named.includes(portal))) {
    const before = parts.targets.has(portal.id);
    const probe = { plugins: [] };
    parts.addPlugins(probe, rootText);
    if (probe.plugins.length) {
      parts.addPlugins(parts.target(portal), rootText);
      if (!before) why.set(portal.id, `A plugin version in ${root.key}`);
    }
  }
  for (const t of parts.targets.values()) if (!t.jiras.length) t.jiras.push(root.key);

  const deployed = catalog.filter((c) => parts.targets.has(c.id));
  const commentText = (comments || []).map((c) => c.text).join('\n');
  const inTickets = [
    ...changes.flatMap((c) =>
      readStatements(c.text, c.key, find).map((s) => {
        const onLine = s.services.filter((x) => c.services.includes(x));
        return {
          ...s,
          services: onLine.length ? onLine : c.services,
          isGuess: !onLine.length && c.services.length > 1,
        };
      }),
    ),
    ...readStatements(commentText, `${root.key}, comment`, find).map((s) => ({
      ...s,
      services: s.services.filter((x) => deployed.includes(x)),
    })),
  ];
  const answers = Object.fromEntries(
    TOPICS.map((topic) => [topic, decide({ topic, root, said, inTickets, deployed, parts })]),
  );
  // "Secret/Config Update: Yes" is answered when one of the two was found.
  for (const [a, b] of [
    ['config', 'secret'],
    ['secret', 'config'],
  ])
    if (answers[a].isOpen && answers[a].shared && answers[b].services.length)
      answers[a] = { value: 'no', services: [], evidence: [] };
  // With both still open and one service, both are ticked, so that nobody forgets one.
  for (const [topic, a] of Object.entries(answers)) {
    if (!a.isOpen) continue;
    if (deployed.length === 1) {
      for (const s of a.evidence) parts.addStatement(deployed[0], s);
      a.services = deployed;
    } else
      parts.warn(
        `${root.key} says a ${NAMES[topic]} is needed but not for which service: "${a.evidence[0].text}". Answer it in the next question.`,
      );
  }

  // ---- 4. The Confluence page only adds.
  const suggestions = page ? readPageExtras({ page, known, deployed, rfp, root, parts, find, lookUp }) : [];

  const plain = (e) => ({ from: e.from, text: e.text });
  return {
    parts,
    rfp,
    database: { needed: answers.database.value === 'yes', evidence: answers.database.evidence.map(plain) },
    findings: {
      key: root.key,
      title: root.summary,
      services: deployed.map((s) => ({ id: s.id, name: s.name, why: why.get(s.id) || '' })),
      answers: Object.fromEntries(
        Object.entries(answers).map(([topic, a]) => [
          topic,
          { value: a.value, services: a.services.map((s) => s.name), evidence: a.evidence.map(plain).slice(0, 12) },
        ]),
      ),
      downtime: rfp.downtime,
      tickets: changes.map((c) => ({
        key: c.key,
        title: c.title,
        isRead: !!c.issue,
        services: c.services.map((s) => s.name),
        needs: unique(inTickets.filter((s) => s.from === c.key && isYes(s)).map((s) => s.topic)),
      })),
      suggestions,
    },
  };
}

/** Answers one question. A "No" in the RFP is final, but a Jira ID that says otherwise is reported. */
function decide({ topic, root, said, inTickets, deployed, parts }) {
  const inRfp = said.filter((s) => s.topic === topic);
  const forAll = inRfp.filter((s) => !s.services.length);
  const forSome = inRfp.filter((s) => s.services.length);
  const tickets = inTickets.filter((s) => s.topic === topic);
  const isNo = forAll.length > 0 && !forAll.some(isYes);
  const evidence = [...inRfp, ...(isNo ? [] : tickets)];
  const found = new Set();

  for (const s of forSome)
    for (const service of s.services) {
      if (!deployed.includes(service)) {
        if (isYes(s))
          parts.warn(
            `${root.key} says "${s.text}", but does not deploy ${service.name}. Add it below if it is needed.`,
          );
        continue;
      }
      if (topic !== 'database') parts.addStatement(service, s);
      if (isYes(s)) found.add(service);
    }
  const refused = new Set(forSome.filter((s) => !isYes(s)).flatMap((s) => s.services));
  for (const s of tickets) {
    if (isNo && isYes(s)) {
      parts.warn(
        `${root.key} says no ${NAMES[topic]}, but ${s.from} says: "${s.text}". The release ticket is followed. Ask the developer, and answer Yes in the next question if it is needed.`,
      );
      continue;
    }
    for (const service of s.services) {
      if (topic !== 'database' && !(isYes(s) && refused.has(service))) parts.addStatement(service, s);
      if (isYes(s) && !refused.has(service)) found.add(service);
    }
    if (isYes(s) && s.isGuess && topic !== 'database' && topic !== 'restart')
      parts.warn(
        `${s.from} needs a ${NAMES[topic]} and changes ${namesOf(s.services)}. It does not say for which one, so all are ticked. Check this in the next question.`,
      );
  }

  const yes = [...forAll, ...forSome, ...(isNo ? [] : tickets)].filter(isYes);
  const value = !yes.length
    ? evidence.length
      ? 'no'
      : 'unknown'
    : yes.some((s) => s.value === 'yes')
      ? 'yes'
      : 'check';
  const general = forAll.filter(isYes);
  // A restart, or a change of the database, is for the whole release.
  if (topic === 'restart' && general.length) {
    for (const service of deployed) {
      for (const s of general) parts.addStatement(service, s);
      found.add(service);
    }
  }
  if (topic === 'database') return { value: value === 'check' ? 'yes' : value, services: [...found], evidence };
  const isOpen = !found.size && yes.length > 0;
  return {
    value,
    services: deployed.filter((s) => found.has(s)),
    evidence: isOpen ? yes : evidence,
    isOpen,
    shared: isOpen && yes.every((s) => s.shared),
  };
}

/** Branches, and a list of what the page has and the RFP does not. A person decides about those. */
function readPageExtras({ page, known, deployed, rfp, root, parts, find, lookUp }) {
  const suggestions = new Map();
  const suggest = (service, why) => {
    if (!deployed.includes(service) && !suggestions.has(service.id))
      suggestions.set(service.id, { id: service.id, name: service.name, why });
  };
  for (const { name, branch } of page.services) {
    const service = matchName(parts.catalog, name);
    if (!service) continue;
    if (!deployed.includes(service)) {
      if (branch) suggest(service, `Listed with the branch ${branch}`);
    } else if (branch) parts.target(service).branch ||= rfp.branch || branch;
    else if (!rfp.branch) parts.warn(`${name} is in this release but its branch is empty on the Confluence page.`);
  }
  const others = page.items.filter((item) => !item.jira.some((key) => known.has(key)));
  for (const item of page.items) {
    const title = item.feature.split('\n')[0];
    const label = item.jira[0] ? `${item.jira[0]}: ${title}` : title;
    for (const service of item.services.flatMap(lookUp)) suggest(service, label);
    if (others.includes(item)) continue;
    // The page may know of a change that no ticket mentions.
    for (const s of readStatements([item.feature, item.comments, item.dependency].join('\n'), 'Confluence', find)) {
      const targets = deployed.filter((d) =>
        parts.items.find((i) => i.jira[0] === item.jira[0])?.targets.includes(d.id),
      );
      const isKnown = targets.some((d) => parts.target(d).flags[s.topic]);
      if (isYes(s) && !isKnown)
        parts.warn(
          `The Confluence page says "${s.text}" for ${item.jira[0]}. ${root.key} does not say this. Check it.`,
        );
    }
  }
  if (others.length)
    parts.warn(
      `The Confluence page also lists ${others.map((i) => i.jira.join(', ') || i.feature.split('\n')[0]).join(', ')}. ${root.key} does not, so ${others.length > 1 ? 'they are' : 'it is'} not in the runbook.`,
    );
  return [...suggestions.values()];
}
