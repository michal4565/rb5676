// Which procedures a release needs, and whether they are there. The release form shows this before the
// runbook is made, so a missing Word document is noticed early.
import { checkDocs } from '../documents/checks.js';
import { chooser } from '../documents/scope.js';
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
 * [{ id, title, role, roleLabel, targets, state, without, docs, problems, sameMistakeAs }]
 * state: 'ready' (your document), 'example' (only the built-in text) or 'missing' (no steps at all)
 */
export function neededProcedures(release, allDocs) {
  const docs = allDocs.filter((d) => !d.archived);
  const choose = chooser(docs);
  const { targets: all } = release;
  const problems = checkDocs(docs.filter((d) => !d.starter));

  /** lists: the documents of each target, in the same order. Work that is done once has one list and no targets. */
  const need = (id, title, role, lists, targets = [], isMissing = lists.some((l) => !l.length)) => {
    const used = [...new Set(lists.flat())];
    const own = used.filter((d) => !d.starter);
    const state = isMissing ? 'missing' : lists.some((l) => l.every((d) => d.starter)) ? 'example' : 'ready';
    const isWithout = (l) => (state === 'missing' ? !l.length : l.every((d) => d.starter));
    return {
      id,
      title,
      role,
      roleLabel: ROLES[role],
      targets: targets.map((t) => t.name),
      state,
      without: state === 'ready' ? [] : targets.filter((t, i) => isWithout(lists[i])).map((t) => t.name),
      docs: (state === 'ready' ? own : used).map((d) => ({
        id: d.id,
        name: d.name,
        only: (d.services || []).map((s) => all.find((t) => t.id === s)?.name).filter(Boolean),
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
    const lists = changed.map((t) => settingsDocs(t, topic, (role) => choose.forTarget(role, t)));
    return need(id, title, topicRole(changed[0], topic), lists, changed);
  };
  const once = (id, title, role) =>
    need(id, title, role, [choose.forRelease(role, all)], [], !choose.covers(role, all));
  const deploy = (id, title, role, targets) =>
    targets.length &&
    need(
      id,
      title,
      role,
      targets.map((t) => choose.forTarget(role, t)),
      targets,
    );

  const needed = [
    once('pre', 'Checks before the deployment', 'pre-deployment'),
    settings('vault', 'Vault secrets', 'secret', release.targets),
    settings('config.service', 'Configuration of the services', 'config', services),
    settings('config.rhdh', 'Configuration of RHDH', 'config', rhdh),
    release.database?.needed && need('database', 'Database changes', 'database', [choose.forRelease('database', all)]),
    deploy('services', 'Deploy the services', 'service-deployment', services),
    deploy('rhdh', 'Deploy RHDH', 'rhdh-deployment', rhdh),
    once('post', 'Checks after the deployment', 'post-deployment'),
    once('rollback', 'Rollback', 'rollback'),
  ].filter(Boolean);
  // One document can be used in two places. Its mistake is told in full once; the second place names the first.
  const mistakes = (n) => n.problems.filter((p) => p.level === 'stop');
  return needed.map((n, i) => {
    const first = needed
      .slice(0, i)
      .find((o) => mistakes(n).length && mistakes(n).every((p) => o.problems.includes(p)));
    return { ...n, sameMistakeAs: first?.title };
  });
}
