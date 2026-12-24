// Starting list, from the project brief. Everything here can be edited on the Services page.
const S = (id, name, build, deployment, extra = {}) => ({
  id,
  name,
  kind: 'service',
  build,
  deployment,
  aliases: [],
  repo: '',
  configMap: '',
  configTemplate: '',
  vaultPath: '',
  dependsOn: [],
  manual: false,
  notes: '',
  ...extra,
});

export const DEFAULT_CATALOG = [
  S('rhdh', 'RHDH (Orion portal)', 'rhdh', 'orion-rhdh', {
    kind: 'rhdh',
    aliases: ['orion.rhdh', 'red hat developer hub', 'developer hub', 'backstage', 'orion portal', 'plugin'],
    configMap: 'orion-app-cm-rhdh',
    configTemplate: 'helm/charts/backstage/templates/orion-app-cm.yaml',
  }),
  S('workspace-manager', 'Workspace Manager', 'workspace-manager', 'workspace-mgr', {
    aliases: ['workspace mgr'],
    manual: true,
    configMap: 'workspace-mgr-config',
    configTemplate: 'helm/main/templates/workspace-manager-config-map.yaml',
    notes: 'If this is down, the Dev Spaces section of Orion fails.',
  }),
  S('openshift-service', 'OpenShift Service', 'openshift-service', 'openshift-services'),
  S('oneapproval', 'OneApproval Service', 'oneapproval', 'oneapproval'),
  S('servicenow-services', 'ServiceNow Service', 'servicenow-services', 'servicenow-integration'),
  S('messages-producer', 'Message Producer Service', 'messages-producer', 'messages-producer'),
  S('cmp-services', 'CMP Service', 'cmp-services', 'cmp-services'),
  S('cims-services', 'CIMS Service', 'cims-services', 'cims'),
  S('netutils-service', 'Netutils Service', 'netutils-service', 'netutils'),
  S('cmdb-service', 'CMDB Service', 'cmdb-service', 'cmdb-services'),
  S('topsdb', 'Tops DB Service', 'topsdb', 'tops-db-service', {
    manual: true,
    notes: 'Appears to be Knative: the revision number changes.',
  }),
  S('orion-services', 'Orion Services', 'orion-services', 'orion-services'),
  S('cluster-resource-manager', 'Cluster Resource Manager', 'cluster-resource-manager', 'cluster-resource-manager'),
  S('cluster-access', 'Cluster Access', 'cluster-access', 'cluster-access'),
  S('backend-order', 'Backend Order', 'backend-order', 'backend-order'),
  S('notification-dispatcher', 'Notification Dispatcher', 'notification-dispatcher', 'notification-dispatcher'),
  S('etl', 'ETL', 'etl', 'etl-api-server', {
    notes: 'Three deployments: etl-api-server, etl-dag-processor, etl-scheduler.',
  }),
  S('workflows', 'Workflows', 'workflows', 'workflow-maintenance', { manual: true }),
  S('grafana', 'Grafana', 'grafana', 'grafana'),
];

export const DEFAULT_SETTINGS = {
  namespace: '',
  processOwner: '',
  environments: ['DEV', 'UAT', 'PROD', 'COB'],
  signoffs: ['Developer', 'QA', 'Platform engineer', 'Release owner'],
  deployOrder: 'services-first',
};

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const bare = (s) =>
  norm(s)
    .replace(/\bservices\b/g, 'service')
    .replace(/\bmessages\b/g, 'message');
const core = (s) =>
  bare(s)
    .replace(/\bservice\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function names(e) {
  return [e.id, e.name, e.build, e.deployment, ...(e.aliases || [])].filter(Boolean);
}

/** Exact lookup for a table cell or repository name such as "177398.orion.cims-services". */
export function matchName(catalog, raw) {
  const cleaned = String(raw || '')
    .replace(/^\d+\.orion\./i, '')
    .replace(/^-\s*/, '');
  const n = bare(cleaned);
  if (!n) return null;
  const exact = catalog.find((e) => names(e).some((x) => bare(x) === n));
  if (exact) return exact;
  const c = core(cleaned);
  if (!c) return null;
  // "Orion Service" must not match every name containing the word Orion.
  return (
    catalog.find((e) => names(e).some((x) => core(x) === c || core(x).replace(/ /g, '') === c.replace(/ /g, ''))) ||
    null
  );
}

// The whole platform has these names too, so on their own they do not mean one service.
const PLATFORM = ['orion', 'openshift'];
/** Takes the names of services out of a file name. The longest name wins. Returns the services and what is left. */
export function takeServices(catalog, text) {
  const phrases = catalog
    .flatMap((e) =>
      names(e)
        .flatMap((x) => [bare(x), PLATFORM.includes(core(x)) ? '' : core(x)])
        .map((phrase) => ({ e, phrase })),
    )
    .filter(({ phrase }) => phrase.replace(/ /g, '').length > 2)
    .sort((a, b) => b.phrase.length - a.phrase.length);
  const found = new Set();
  let rest = ` ${bare(text)} `;
  for (const { e, phrase } of phrases) {
    // "OneApproval" is also found when it is written as "One Approval".
    const written = new RegExp(`(?<= )${[...phrase.replace(/ /g, '')].join(' ?')}(?= )`, 'g');
    const next = rest.replace(written, '');
    if (next !== rest) found.add(e);
    rest = next.replace(/ {2,}/g, ' ');
  }
  return { found: [...found], rest: rest.trim() };
}

/** Finds services named inside free text. */
export function matchText(catalog, text) {
  const t = ` ${bare(text)} `;
  return catalog.filter(
    (e) =>
      names(e).some((x) => {
        const n = bare(x);
        return n.length > 3 && t.includes(` ${n} `);
      }) ||
      (e.kind === 'rhdh' && / (rhdh|plugins?) /.test(t)),
  );
}

/** Every service that a line of text names, also in short: "CIMS", "One Approval", "plugins". */
export function servicesIn(catalog, text) {
  const { found } = takeServices(catalog, text);
  const portal = catalog.find((e) => e.kind === 'rhdh');
  if (portal && !found.includes(portal) && /\b(rhdh|plugins?)\b/i.test(text)) found.push(portal);
  return catalog.filter((e) => found.includes(e));
}
