// Finishing many steps and deployments with one click, and taking the last click back.
import { DEPLOY_STATUS, ENVS, NOT_DEPLOYED, changeNumber, fail, list, log, now, oneOf } from '../helpers.js';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * body: { phases: ['pre'], steps: ['key of a step'], results: [{ targetId, env }], changeNumber, comment }
 * comment is optional. It is kept with each deployment, and with the first step of each part.
 * Only open work is finished. A step or deployment that failed is a finding, so it stays until a person changes it.
 */
export function finishMany(rb, body, by) {
  const phaseIds = list(body.phases);
  const stepKeys = list(body.steps);
  const steps = rb.phases
    .flatMap((p) => p.steps.filter((s) => phaseIds.includes(p.id) || stepKeys.includes(s.key)))
    .filter((s) => ['todo', 'doing'].includes(s.status));
  const results = list(body.results)
    .map(({ targetId, env }) => ({
      target: rb.release.targets.find((t) => t.id === targetId) || fail(404, 'Service not found'),
      env: oneOf(env, ENVS, 'environment'),
    }))
    .filter(({ target, env }) => ['none', 'running'].includes(rb.matrix[target.id][env].status));
  if (!steps.length && !results.length) fail(409, 'Nothing is open here. A failed step has to be changed on its own.');

  if (body.changeNumber) rb.release.changeNumber = changeNumber(body.changeNumber);
  const inProduction = results.some(({ env }) => ['PROD', 'COB'].includes(env));
  if (inProduction && !rb.release.changeNumber)
    fail(409, 'Enter the change number (CHG) before you record a PROD or COB deployment.');

  const at = now();
  rb.lastFinish = {
    by,
    at,
    status: rb.status,
    steps: steps.map(({ key, status, by, at, comment }) => ({ key, status, by, at, comment })),
    results: results.map(({ target, env }) => ({ targetId: target.id, env, before: rb.matrix[target.id][env] })),
  };
  // A step that only says "write this procedure" was not done, so it is recorded as not needed.
  for (const s of steps) Object.assign(s, { status: s.missing ? 'na' : 'done', by, at });
  const { comment = '' } = body;
  for (const p of rb.phases) {
    const first = p.steps.find((s) => steps.includes(s));
    if (comment && first) first.comment = [first.comment, comment].filter(Boolean).join('\n');
  }
  for (const { target, env } of results)
    rb.matrix[target.id][env] = {
      ...NOT_DEPLOYED,
      status: 'success',
      build: target.build || '',
      note: comment || rb.matrix[target.id][env].note || '',
      by,
      at,
    };
  if (inProduction && rb.status === 'preparing') rb.status = 'deploying';

  const parts = [
    steps.length && `finished ${count(steps.length, 'step')} (${steps.map((s) => s.id).join(', ')})`,
    ...ENVS.map((env) => {
      const names = results.filter((r) => r.env === env).map((r) => r.target.name);
      return names.length && `${env} ${DEPLOY_STATUS.success.toLowerCase()}: ${names.join(', ')}`;
    }),
  ];
  log(rb, by, `With one click: ${[...parts, comment].filter(Boolean).join('. ')}`);
}

/** Puts back what the last click changed. Anything a person changed after that click is kept. */
export function undoFinish(rb, by) {
  const last = rb.lastFinish || fail(409, 'There is nothing to undo.');
  const all = new Map(rb.phases.flatMap((p) => p.steps).map((s) => [s.key, s]));
  for (const { key, ...before } of last.steps) if (all.get(key)?.at === last.at) Object.assign(all.get(key), before);
  for (const { targetId, env, before } of last.results)
    if (rb.matrix[targetId]?.[env].at === last.at) rb.matrix[targetId][env] = before;
  if (rb.status === 'deploying') rb.status = last.status;
  rb.lastFinish = null;
  log(rb, by, 'Undid the last "mark all done"');
}
