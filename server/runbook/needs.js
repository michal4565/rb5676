// Which procedures a release needs, and whether they are there. The release form shows this before the
// runbook is made, so a missing Word document is noticed early.
import { checkDocs } from '../documents/checks.js';
import { ROLES } from '../documents/roles.js';

const TOPIC = {
  secret: { needs: (t) => t.flags.secret || t.variables?.some((v) => v.sensitive), what: 'Vault secret update' },
  config: { needs: (t) => t.flags.config || t.variables?.some((v) => !v.sensitive), what: 'configuration update' },
};
export const topicsOf = (target) => Object.keys(TOPIC).filter((topic) => TOPIC[topic].needs(target));
export const topicName = (topic) => TOPIC[topic].what;
export const topicRole = (target, topic) =>
  topic === 'secret' ? 'vault-secrets' : target.kind === 'rhdh' ? 'rhdh-config' : 'service-config';

/** The documents with steps for one kind of change (secret or config) of one service or RHDH. */
export function settingsDocs(target, topic, using) {
  const isRhdh = target.kind === 'rhdh';
  const fits = (s) => s.topic === topic || (topic === 'config' && s.topic === 'both');
  const own = isRhdh ? using(topicRole(target, topic)) : using('service-config').filter((d) => d.steps.some(fits)); // this document can hold both kinds
  const inScope = (s) => s.topic === topic && ['both', isRhdh ? 'rhdh' : 'service'].includes(s.scope);
  const others = [
    ...using('config-update').filter((d) => d.steps.some(inScope)),
    ...(topic === 'secret' && !isRhdh ? using('vault-secrets') : []),
  ];
  return [...own, ...others].filter((d) => d.steps.length);
}

/**
 * [{ id, title, role, roleLabel, targets, state, docs, problems, sameMistakeAs }]
 * state: 'ready' (your document), 'example' (only the built-in text) or 'missing' (no steps at all)
 */
export function neededProcedures(release, allDocs) {
  const docs = allDocs.filter((d) => !d.archived);
  const using = (role) => docs.filter((d) => d.role === role);
  const problems = checkDocs(docs.filter((d) => !d.starter));

  const need = (id, title, role, found = using(role), targets = [], isMissing = !found.length) => {
    const used = [...new Set(found)];
    const own = used.filter((d) => !d.starter);
    return {
      id,
      title,
      role,
      roleLabel: ROLES[role],
      targets: targets.map((t) => t.name),
      state: isMissing ? 'missing' : own.length ? 'ready' : 'example',
      docs: (own.length ? own : used).map((d) => ({
        id: d.id,
        name: d.name,
        starter: !!d.starter,
        written: !!d.written,
        tbd: d.steps.filter((s) => s.tbd).length,
        steps: d.steps.map((s) => s.title),
      })),
      problems: problems.filter((p) => p.docs.some((d) => own.some((o) => o.id === d.id))),
    };
  };

  const services = release.targets.filter((t) => t.kind !== 'rhdh');
  const rhdh = release.targets.filter((t) => t.kind === 'rhdh');
  const settings = (id, title, topic, targets) => {
    const changed = targets.filter((t) => topicsOf(t).includes(topic));
    if (!changed.length) return null;
    const found = changed.map((t) => settingsDocs(t, topic, using));
    const isMissing = found.some((list) => !list.length);
    return need(id, title, topicRole(changed[0], topic), found.flat(), changed, isMissing);
  };

  const all = [
    need('pre', 'Checks before the deployment', 'pre-deployment'),
    settings('vault', 'Vault secrets', 'secret', release.targets),
    settings('config.service', 'Configuration of the services', 'config', services),
    settings('config.rhdh', 'Configuration of RHDH', 'config', rhdh),
    release.database?.needed && need('database', 'Database changes', 'database'),
    services.length && need('services', 'Deploy the services', 'service-deployment', undefined, services),
    rhdh.length && need('rhdh', 'Deploy RHDH', 'rhdh-deployment', undefined, rhdh),
    need('post', 'Checks after the deployment', 'post-deployment'),
    need('rollback', 'Rollback', 'rollback'),
  ].filter(Boolean);
  // One document can be used in two places. Its mistake is told in full once; the second place names the first.
  const mistakes = (n) => n.problems.filter((p) => p.level === 'stop');
  return all.map((n, i) => {
    const first = all.slice(0, i).find((o) => mistakes(n).length && mistakes(n).every((p) => o.problems.includes(p)));
    return { ...n, sameMistakeAs: first?.title };
  });
}
