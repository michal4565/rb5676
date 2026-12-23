// Checks the release details that a person sends, and keeps only what is known.
import { ENVS, changeNumber, dateOrEmpty, dateTimeOrEmpty, fail, list, oneOf, str } from '../helpers.js';
import { timeZoneOrEmpty } from '../time.js';
import { redactDeep } from '../redact.js';
import { newTarget } from './analyse.js';

const texts = (value, max) =>
  list(value)
    .map((x) => str(x, max))
    .filter(Boolean);
const links = (value) => texts(value, 400).filter((x) => /^https?:\/\//.test(x));
const ITEM_FIELDS = [
  'feature',
  'assignee',
  'status',
  'devQa',
  'uatQa',
  'comments',
  'signoff',
  'dependency',
  'benefits',
];

function cleanItem(item) {
  const out = { jira: texts(item.jira, 40), prs: links(item.prs), targets: texts(item.targets, 80) };
  for (const key of ITEM_FIELDS) out[key] = str(item[key]);
  return out;
}

/** The value of a secret is never stored, even if it was sent. */
function cleanVariable(v) {
  const type = oneOf(v.type, ['A', 'B', 'C', 'D', 'E'], 'variable type');
  const sensitive = !!v.sensitive || type === 'B';
  return {
    name: str(v.name, 120),
    type,
    sensitive,
    oldName: str(v.oldName, 200),
    values: sensitive ? {} : Object.fromEntries(ENVS.map((env) => [env, str(v.values?.[env], 1000)])),
  };
}

const cleanPlugin = (p) => ({
  package: str(p.package, 200),
  version: str(p.version, 60),
  integrity: str(p.integrity, 200),
});

export function cleanRelease(sent, catalog, oldRelease = {}) {
  const b = redactDeep(sent).value;
  const release = {
    title: str(b.title, 200) || fail(400, 'Give the release a name.'),
    type: oneOf(b.type || 'planned', ['planned', 'hotfix', 'maintenance'], 'release type'),
    jiraKey: str(b.jiraKey, 40).toUpperCase(),
    changeNumber: changeNumber(b.changeNumber),
    overview: str(b.overview),
    branch: str(b.branch, 120),
    downtime: !!b.downtime,
    clusters: list(b.clusters)
      .slice(0, 10)
      .map((c) => ({ env: str(c.env, 60), value: str(c.value, 400) }))
      .filter((c) => c.value),
    validation: texts(b.validation, 1000).slice(0, 40),
    deployer: str(b.deployer, 120),
    secondDeployer: str(b.secondDeployer, 120),
    processOwner: str(b.processOwner, 120),
    dates: Object.fromEntries(['dev', 'prCall', 'uat', 'prod'].map((key) => [key, dateOrEmpty(b.dates?.[key])])),
    timeZone: timeZoneOrEmpty(b.timeZone),
    windowStart: dateTimeOrEmpty(b.windowStart),
    windowEnd: dateTimeOrEmpty(b.windowEnd),
    database: {
      needed: !!b.database?.needed,
      notes: str(b.database?.notes),
      rollback: str(b.database?.rollback),
      evidence: list(b.database?.evidence).slice(0, 20),
    },
    items: list(b.items).slice(0, 200).map(cleanItem),
    regression: texts(b.regression, 40),
    facts: list(b.facts)
      .slice(0, 60)
      .map((f) => ({ name: str(f.name, 120), value: str(f.value, 1000) })),
    sources: b.sources && typeof b.sources === 'object' ? b.sources : oldRelease.sources || {},
  };

  release.targets = list(b.targets).map((t) => {
    const service = catalog.find((c) => c.id === t.id) || fail(400, `Unknown service: ${str(t.id, 60)}`);
    return {
      ...newTarget(service),
      build: str(t.build, 60),
      branch: str(t.branch, 120),
      notes: str(t.notes),
      prs: links(t.prs),
      jiras: texts(t.jiras, 40),
      flags: { config: !!t.flags?.config, secret: !!t.flags?.secret, restart: !!t.flags?.restart },
      evidence: list(t.evidence).slice(0, 40),
      plugins:
        service.kind === 'rhdh'
          ? list(t.plugins)
              .map(cleanPlugin)
              .filter((p) => p.package || p.version || p.integrity)
          : [],
      variables: list(t.variables).map(cleanVariable),
    };
  });
  if (new Set(release.targets.map((t) => t.id)).size !== release.targets.length)
    fail(400, 'The same service is listed twice.');
  return release;
}
