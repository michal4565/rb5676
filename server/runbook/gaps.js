// What is still missing or looks wrong before PROD. "stop" must be fixed, "warn" must be checked.
import { INTEGRITY } from './analyse.js';

const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

/** What is still missing. Worked out every time, so it is always current. */
export function gapsOf(rb, { settings, catalog, last }) {
  const g = [];
  // area: the part of the app where this is fixed. The page turns it into a button.
  const add = (level, text, area, role) => g.push({ level, text, area, role });
  const r = rb.release;
  if (!r.changeNumber) add('stop', 'No change number (CHG). PROD and COB cannot start without it.', 'details');
  if (!r.deployer) add('stop', 'Nobody is named as the main deployer.', 'details');
  if (!r.secondDeployer) add('warn', 'Nobody is named as the secondary deployer.', 'details');
  if (!r.dates?.prod) add('warn', 'No PROD release date.', 'details');
  if (!r.windowStart || !r.windowEnd) add('warn', 'The change window start and end are not set.', 'details');
  if (r.downtime) add('warn', 'This release needs downtime. Tell the users and get the window agreed.', 'details');
  if (!settings.namespace)
    add(
      'warn',
      'The OpenShift namespace is not set, so commands show <NAMESPACE>. Add it on the Settings page.',
      'settings',
    );
  if (!r.targets.length) add('stop', 'No service or RHDH is selected.', 'what');
  for (const t of r.targets) {
    const c = catalog.find((x) => x.id === t.id);
    if (!last(t.id, 'PROD')?.build)
      add(
        'warn',
        `${t.name}: no earlier successful PROD build is recorded, so the rollback build is unknown.`,
        'history',
      );
    if (c?.manual) add('warn', `${t.name} is deployed by hand. Check that the steps below fit it.`, 'none');
    if (t.kind === 'rhdh') {
      for (const p of t.plugins || [])
        if (!INTEGRITY.test(p.integrity || ''))
          add(
            'stop',
            `Plugin ${p.package || '(no name)'}: the integrity value is ${p.integrity ? 'not a complete sha512 value' : 'missing'}.`,
            'what',
          );
      if (!t.plugins?.length) add('warn', 'RHDH is in this release but no plugin version is listed.', 'what');
    }
    if ((t.flags.config || t.flags.secret) && !t.variables?.length)
      add('warn', `${t.name}: a config or secret change is ticked, but no variable names are listed.`, 'changes');
    for (const v of t.variables || []) {
      if (!v.name) {
        add('stop', `${t.name}: a variable has no name.`, 'changes');
        continue;
      }
      if (v.sensitive || v.type === 'E') continue;
      const empty = ENVS.filter((e) => !v.values?.[e]);
      if (empty.length) add('stop', `${t.name}: ${v.name} has no value for ${empty.join(', ')}.`, 'changes');
      for (const e of ['PROD', 'COB'])
        if (v.values?.[e] && v.values[e] === v.values?.DEV)
          add('warn', `${t.name}: ${v.name} has the same value in ${e} and DEV. Confirm this is meant.`, 'changes');
    }
  }
  if (r.database?.needed && !r.database.rollback)
    add('stop', 'A database change is needed, but there is no way to reverse it written down.', 'changes');
  for (const p of rb.phases)
    for (const s of p.steps)
      if (s.missing)
        add(
          p.id === 'rollback' || p.id === 'database' || p.id.startsWith('deploy') ? 'stop' : 'warn',
          `${p.title}: ${s.title.replace(/^Write or upload/, 'no document for')}.`,
          'documents',
          s.role,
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
