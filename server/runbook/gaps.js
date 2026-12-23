// What is still missing or looks wrong before PROD. "stop" must be fixed, "warn" must be checked.
import { INTEGRITY } from './analyse.js';

const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

/** What is still missing. Worked out every time, so it is always current. */
export function gapsOf(rb, { settings, catalog, last }) {
  const g = [];
  const add = (level, text, area) => g.push({ level, text, area });
  const r = rb.release;
  if (!r.changeNumber) add('stop', 'No change number (CHG). PROD and COB cannot start without it.', 'header');
  if (!r.deployer) add('stop', 'Nobody is named as the main deployer.', 'header');
  if (!r.secondDeployer) add('warn', 'Nobody is named as the secondary deployer.', 'header');
  if (!r.backoutOwner) add('stop', 'Nobody is named as the backout owner, who decides on a rollback.', 'header');
  if (!r.dates?.prod) add('warn', 'No PROD release date.', 'header');
  if (!r.windowStart || !r.windowEnd) add('warn', 'The change window start and end are not set.', 'header');
  if (r.downtime) add('warn', 'This release needs downtime. Tell the users and get the window agreed.', 'header');
  if (!settings.namespace)
    add(
      'warn',
      'The OpenShift namespace is not set, so commands show <NAMESPACE>. Add it on the Settings page.',
      'settings',
    );
  if (!r.targets.length) add('stop', 'No service or RHDH is selected.', 'edit');
  for (const t of r.targets) {
    const c = catalog.find((x) => x.id === t.id);
    if (!t.build) add('warn', `${t.name}: no build number yet.`, 'targets');
    if (!last(t.id, 'PROD'))
      add(
        'warn',
        `${t.name}: no earlier successful PROD build is recorded, so the rollback build is unknown.`,
        'targets',
      );
    if (c?.manual) add('warn', `${t.name} is deployed by hand. Check that the steps below fit it.`, 'targets');
    if (t.kind === 'rhdh') {
      for (const p of t.plugins || [])
        if (!INTEGRITY.test(p.integrity || ''))
          add(
            'stop',
            `Plugin ${p.package || '(no name)'}: the integrity value is ${p.integrity ? 'not a complete sha512 value' : 'missing'}.`,
            'edit',
          );
      if (!t.plugins?.length) add('warn', 'RHDH is in this release but no plugin version is listed.', 'edit');
    }
    if ((t.flags.config || t.flags.secret) && !t.variables?.length)
      add('warn', `${t.name}: a config or secret change is ticked, but no variable names are listed.`, 'edit');
    for (const v of t.variables || []) {
      if (!v.name) {
        add('stop', `${t.name}: a variable has no name.`, 'edit');
        continue;
      }
      if (v.sensitive || v.type === 'E') continue;
      const empty = ENVS.filter((e) => !v.values?.[e]);
      if (empty.length) add('stop', `${t.name}: ${v.name} has no value for ${empty.join(', ')}.`, 'edit');
      for (const e of ['PROD', 'COB'])
        if (v.values?.[e] && v.values[e] === v.values?.DEV)
          add('warn', `${t.name}: ${v.name} has the same value in ${e} and DEV. Confirm this is meant.`, 'edit');
    }
  }
  if (r.database?.needed && !r.database.rollback)
    add('stop', 'A database change is needed, but there is no way to reverse it written down.', 'edit');
  for (const p of rb.phases)
    for (const s of p.steps)
      if (s.missing)
        add(
          p.id === 'rollback' || p.id === 'database' || p.id.startsWith('deploy') ? 'stop' : 'warn',
          `${p.title}: ${s.title.replace(/^Write or upload/, 'no document for')}.`,
          'documents',
        );
  const tbd = new Map();
  for (const s of rb.phases.flatMap((p) => p.steps)) if (s.tbd && !s.missing) tbd.set(s.id, s);
  if (tbd.size)
    add(
      'warn',
      `${tbd.size} different ${tbd.size === 1 ? 'step still contains' : 'steps still contain'} TBD: ${[...tbd.keys()].slice(0, 12).join(', ')}${tbd.size > 12 ? ' and more' : ''}.`,
      'documents',
    );
  const starters = rb.documents.filter((d) => d.starter);
  if (starters.length)
    add(
      'warn',
      `A built-in example is used in place of your own document for: ${starters.map((d) => d.name).join(', ')}.`,
      'documents',
    );
  return g.filter((x, i) => g.findIndex((y) => y.text === x.text) === i);
}
