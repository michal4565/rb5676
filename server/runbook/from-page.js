// Reads a release from the Confluence page alone. Only used when there is no release ticket (RFP).
import { matchName, matchText } from '../catalog.js';
import { issueText, prsIn, readStatements } from './analyse.js';
import { Parts, unique } from './parts.js';

export function readFromPage({ issues, page, catalog }) {
  const parts = new Parts(catalog);
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const database = [];
  for (const item of page?.items || []) {
    const its = item.jira.map((key) => byKey.get(key)).filter(Boolean);
    const text = [item.feature, item.comments, item.dependency, ...its.map(issueText)].join('\n');
    const prs = unique([...item.prs, ...prsIn(text)]);
    const clear = unique(
      [
        ...[...item.services, ...its.flatMap((i) => i.components)].map((s) => matchName(catalog, s)),
        ...prs.map((p) => parts.serviceOfPr(p)),
      ].filter(Boolean),
    );
    const services = clear.length
      ? clear
      : matchText(catalog, [item.feature, item.comments, its[0]?.summary].join('\n'));
    const feature = item.feature || its[0]?.summary || '';
    parts.addItem({ ...item, feature, prs, status: its[0]?.status || '' }, services, text);
    if (!services.length)
      parts.warn(
        `"${(feature || item.jira[0] || '').split('\n')[0]}" could not be matched to RHDH or a service. Choose it below.`,
      );
    const from = item.jira[0] || feature.split('\n')[0];
    for (const s of readStatements(text, from, (line) => matchText(catalog, line))) {
      if (s.topic === 'database') {
        database.push(s);
        continue;
      }
      const onLine = s.services.filter((x) => services.includes(x));
      for (const service of onLine.length ? onLine : services) parts.addStatement(service, s);
    }
  }
  for (const { name, branch } of page?.services || []) {
    const service = matchName(catalog, name);
    if (!service) parts.warn(`The service "${name}" on the Confluence page is not on your Services page.`);
    else if (branch) parts.target(service).branch = branch;
    else if (parts.targets.has(service.id))
      parts.warn(`${name} is in this release but its branch is empty on the Confluence page.`);
    else parts.warn(`${name} is listed on the Confluence page without a branch or a change. It was left out.`);
  }
  return {
    parts,
    database: {
      needed: database.some((s) => s.value !== 'no'),
      evidence: database.map(({ from, text }) => ({ from, text })),
    },
    findings: null,
  };
}
