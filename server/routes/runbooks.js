// Creating a runbook, working through it, signing it off and closing it.
import crypto from 'node:crypto';
import multer from 'multer';
import {
  DEPLOY_STATUS,
  ENVS,
  NOT_DEPLOYED,
  GOOD,
  OUTCOME,
  RUNBOOK_STATUS,
  SIGN_STATUS,
  STEP_STATUS,
  changeNumber,
  dateOrEmpty,
  dateTimeOrEmpty,
  fail,
  log,
  now,
  oneOf,
  str,
} from '../helpers.js';
import { who } from '../auth/routes.js';
import { timeZoneOrEmpty } from '../time.js';
import { redact } from '../redact.js';
import { cleanRelease } from '../runbook/release.js';
import { generate, ownStep } from '../runbook/generate.js';
import { neededProcedures } from '../runbook/needs.js';
import { finishMany, undoFinish } from '../runbook/finish.js';
import { rebuild } from '../runbook/refresh.js';
import { countedSteps } from '../runbook/view.js';
import { outlineOf } from '../runbook/outline.js';
import { toHtmlFile } from '../runbook/export-html.js';
import { toWord } from '../runbook/export-word.js';

const safe = (value, max) => redact(str(value, max)).text;

/** One row for each service, one cell for each environment. Results already recorded are kept. */
const matrixFor = (targets, old = {}) =>
  Object.fromEntries(
    targets.map((t) => [t.id, Object.fromEntries(ENVS.map((env) => [env, old[t.id]?.[env] || { ...NOT_DEPLOYED }]))]),
  );

const findStep = (rb, key) =>
  rb.phases.flatMap((p) => p.steps).find((s) => s.key === key) ||
  fail(404, 'Step not found. The runbook may have been rebuilt.');

/** What is not finished yet. Closing with any of these needs a reason. */
function openItems(rb) {
  const { targets } = rb.release;
  const open = countedSteps(rb).filter((s) => ['todo', 'doing', 'failed'].includes(s.status)).length;
  const running = targets.flatMap((t) =>
    ENVS.filter((env) => rb.matrix[t.id][env].status === 'running').map((env) => `${t.name} in ${env}`),
  );
  const noProd = targets.filter((t) => rb.matrix[t.id].PROD.status === 'none').map((t) => t.name);
  const unsigned = rb.signoffs.filter((s) => ['pending', 'rejected'].includes(s.status));
  return [
    open && `${open} ${open > 1 ? 'steps are' : 'step is'} not finished`,
    running.length && `still marked as deploying: ${running.join(', ')}`,
    noProd.length && `no PROD result for: ${noProd.join(', ')}`,
    ...unsigned.map((s) => `${s.role} sign-off: ${SIGN_STATUS[s.status].toLowerCase()}`),
  ].filter(Boolean);
}

function pictureType(buffer) {
  if (buffer?.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (buffer?.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  return fail(400, 'Add a PNG or JPG picture.');
}

export function addRunbookRoutes(api, { store, config, settings, catalog, view, activity }) {
  const load = (id) => store.get('runbooks', id) || fail(404, 'Runbook not found');

  /** The newest line of the runbook's own record also goes to the Usage page. */
  const recordLast = (req, rb) =>
    activity.record(req.user, 'runbook', `${rb.number}: ${rb.log.at(-1).text}`, `/runbooks/${rb.id}`);

  /** Changes one runbook and returns its new state. Two people saving at the same moment are handled one after the other. */
  const change = (makeChange) => async (req, res) => {
    const by = who(req);
    const rb = await store.update('runbooks', req.params.id, async (current) => {
      if (current.closure) fail(409, 'This runbook is closed. Reopen it to make changes.');
      await makeChange(current, req.body, by, req);
      current.updatedAt = now();
    });
    recordLast(req, rb);
    res.json(view.full(rb));
  };

  // ---- List, create, read
  api.get('/runbooks', (req, res) => {
    res.json(
      store
        .list('runbooks')
        .map((rb) => view.row(rb))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    );
  });

  /** For the release form: which procedures this release needs, and which of them are missing. */
  api.post('/runbooks/check', (req, res) => {
    const { targets, database } = req.body || {};
    const release = cleanRelease({ title: 'Check', targets, database }, catalog());
    res.json(neededProcedures(release, store.list('documents')));
  });

  let creating = Promise.resolve(); // one at a time, so two runbooks never get the same number
  api.post('/runbooks', async (req, res) => {
    const by = who(req);
    const release = cleanRelease(req.body, catalog());
    const create = async () => {
      const year = new Date().getFullYear();
      const used = store
        .list('runbooks')
        .map((r) => r.number.split('-'))
        .filter((n) => Number(n[1]) === year)
        .map((n) => Number(n[2]));
      const number = `RB-${year}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
      const rb = {
        id: number.toLowerCase(),
        number,
        status: 'preparing',
        createdAt: now(),
        createdBy: by,
        updatedAt: now(),
        release,
        ...generate({ draft: release, docs: store.list('documents'), catalog: catalog() }),
        matrix: matrixFor(release.targets),
        signoffs: settings().signoffs.map((role) => ({ role, status: 'pending', name: '', at: '', comment: '' })),
        updates: [],
        log: [],
        closure: null,
      };
      log(rb, by, 'Created the runbook');
      return store.put('runbooks', rb.id, rb);
    };
    creating = creating.catch(() => {}).then(create);
    const rb = await creating;
    recordLast(req, rb);
    res.status(201).json(view.full(rb));
  });

  api.get('/runbooks/:id', (req, res) => {
    const rb = load(req.params.id);
    activity.recordView(req.user, `Opened ${rb.number} ${rb.release.title}`, `/runbooks/${rb.id}`);
    res.json(view.full(rb));
  });

  // ---- Release details
  api.put(
    '/runbooks/:id/release',
    change((rb, body, by) => {
      const release = cleanRelease(body, catalog(), rb.release);
      for (const t of rb.release.targets) {
        const removed = !release.targets.some((x) => x.id === t.id);
        if (removed && Object.values(rb.matrix[t.id] || {}).some((d) => d.status !== 'none'))
          fail(409, `${t.name} already has a deployment recorded, so it cannot be removed.`);
      }
      rebuild(rb, release, { store, catalog });
      rb.matrix = matrixFor(release.targets, rb.matrix);
      log(rb, by, 'Updated the release details and rebuilt the steps from the current documents');
    }),
  );

  api.patch(
    '/runbooks/:id',
    change((rb, body, by) => {
      const r = rb.release;
      const set = (holder, key, value, label) => {
        const old = holder[key] || '';
        if (old === value) return;
        log(rb, by, `${label}: ${old || 'empty'} changed to ${value || 'empty'}`);
        holder[key] = value;
      };
      if ('changeNumber' in body) set(r, 'changeNumber', changeNumber(body.changeNumber), 'Change number');
      if ('deployer' in body) set(r, 'deployer', safe(body.deployer, 120), 'Main deployer');
      if ('secondDeployer' in body) set(r, 'secondDeployer', safe(body.secondDeployer, 120), 'Secondary deployer');
      if ('prod' in body) set(r.dates, 'prod', dateOrEmpty(body.prod), 'PROD date');
      if ('timeZone' in body)
        set(r, 'timeZone', timeZoneOrEmpty(body.timeZone) || fail(400, 'Choose a time zone.'), 'Time zone');
      if ('windowStart' in body) set(r, 'windowStart', dateTimeOrEmpty(body.windowStart), 'Window start');
      if ('windowEnd' in body) set(r, 'windowEnd', dateTimeOrEmpty(body.windowEnd), 'Window end');
      if (r.windowStart && r.windowEnd && r.windowStart >= r.windowEnd)
        fail(400, 'The change window must end after it starts.');
      if (body.build) {
        const target = r.targets.find((t) => t.id === body.build.targetId) || fail(404, 'Service not found');
        set(target, 'build', str(body.build.value, 60), `${target.name} build`);
      }
      if ('status' in body) {
        const status = oneOf(body.status, ['preparing', 'deploying', 'waiting'], 'status');
        if (status !== rb.status) log(rb, by, `Status: ${RUNBOOK_STATUS[status]}`);
        rb.status = status;
      }
    }),
  );

  // ---- Steps
  api.patch(
    '/runbooks/:id/steps/:key',
    change((rb, body, by, req) => {
      const step = findStep(rb, req.params.key);
      if ('comment' in body) step.comment = safe(body.comment, 2000);
      if ('status' in body) {
        oneOf(body.status, Object.keys(STEP_STATUS), 'status');
        if (['failed', 'skipped'].includes(body.status) && !step.comment) fail(400, 'Write a short reason first.');
        step.status = body.status;
      }
      step.by = by;
      step.at = now();
      log(rb, by, `${step.id} ${step.title}: ${STEP_STATUS[step.status]}${step.comment ? `. ${step.comment}` : ''}`);
    }),
  );

  /** A step that somebody adds to this runbook only, also during the deployment. */
  api.post(
    '/runbooks/:id/own-steps',
    change((rb, body, by) => {
      const phase = rb.phases.find((p) => p.id === body.phaseId) || fail(404, 'This part was not found.');
      const title = safe(body.title, 200) || fail(400, 'Give the step a title.');
      const step = ownStep(rb, phase, {
        after: str(body.after, 300),
        title,
        action: safe(body.action),
        expected: safe(body.expected),
      });
      log(rb, by, `Added the step ${step.id} ${title} to ${phase.title}`);
    }),
  );
  api.delete(
    '/runbooks/:id/own-steps/:key',
    change((rb, body, by, req) => {
      const step = findStep(rb, req.params.key);
      if (!step.own) fail(400, 'Only a step that was added here can be removed.');
      for (const phase of rb.phases) phase.steps = phase.steps.filter((s) => s !== step);
      log(rb, by, `Removed the added step ${step.id} ${step.title}`);
    }),
  );

  const picture = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
  api.post(
    '/runbooks/:id/steps/:key/proof',
    picture.single('file'),
    change(async (rb, body, by, req) => {
      const step = findStep(rb, req.params.key);
      const buffer = req.file?.buffer;
      const id = await store.putAsset(buffer, pictureType(buffer));
      if (!step.proof.some((p) => p.id === id)) step.proof.push({ id, by, at: now() });
      log(rb, by, `${step.id}: added a picture as evidence`);
    }),
  );

  // ---- Deployment results
  api.patch(
    '/runbooks/:id/deployments/:target/:env',
    change((rb, body, by, req) => {
      const { target: targetId, env } = req.params;
      const target = rb.release.targets.find((t) => t.id === targetId) || fail(404, 'Service not found');
      oneOf(env, ENVS, 'environment');
      const status = oneOf(body.status, Object.keys(DEPLOY_STATUS), 'status');
      if (status === 'none') {
        rb.matrix[targetId][env] = { ...NOT_DEPLOYED };
        log(rb, by, `${target.name} in ${env}: ${DEPLOY_STATUS.none}`);
        return;
      }
      const isProduction = ['PROD', 'COB'].includes(env);
      const build = 'build' in body ? str(body.build, 60) : target.build;
      const note = safe(body.note, 1000);
      if (isProduction && !rb.release.changeNumber)
        fail(409, `Enter the change number (CHG) before you record a ${env} deployment.`);
      if (['failed', 'rolled-back', 'issues'].includes(status) && !note) fail(400, 'Write what happened.');
      rb.matrix[targetId][env] = { build, status, note, by, at: now() };
      if (isProduction && rb.status === 'preparing') rb.status = 'deploying';
      log(
        rb,
        by,
        `${target.name} in ${env}: ${DEPLOY_STATUS[status]}${build ? `, build ${build}` : ''}${note ? `. ${note}` : ''}`,
      );
    }),
  );

  // ---- Many at once: whole phases, chosen steps, and "successful" for services in an environment
  api.post(
    '/runbooks/:id/finish',
    change((rb, body, by) => finishMany(rb, { ...body, comment: safe(body.comment, 1000) }, by)),
  );
  api.post(
    '/runbooks/:id/finish/undo',
    change((rb, body, by) => undoFinish(rb, by)),
  );

  // ---- Updates from the team, sign-off, closing
  api.post(
    '/runbooks/:id/updates',
    change((rb, body, by) => {
      const text = safe(body.text) || fail(400, 'Write an update first.');
      rb.updates.push({ id: crypto.randomUUID(), at: now(), by, role: str(body.role, 60) || 'Team', text });
      log(rb, by, 'Added an update');
    }),
  );

  api.patch(
    '/runbooks/:id/signoffs/:role',
    change((rb, body, by, req) => {
      const signoff = rb.signoffs.find((s) => s.role === req.params.role) || fail(404, 'Not found');
      const status = oneOf(body.status, Object.keys(SIGN_STATUS), 'decision');
      const comment = safe(body.comment, 1000);
      if (status === 'rejected' && !comment) fail(400, 'Write why it is rejected.');
      const decided = status !== 'pending';
      Object.assign(signoff, { status, comment, name: decided ? by : '', at: decided ? now() : '' });
      log(rb, by, `${signoff.role} sign-off: ${SIGN_STATUS[status]}${comment ? `. ${comment}` : ''}`);
    }),
  );

  api.get('/runbooks/:id/open-items', (req, res) => res.json(openItems(load(req.params.id))));

  api.post(
    '/runbooks/:id/close',
    change((rb, body, by) => {
      const outcome = oneOf(body.outcome, Object.keys(OUTCOME), 'result');
      const summary = safe(body.summary) || fail(400, 'Write a short summary of the deployment.');
      const reason = safe(body.reason, 1000);
      const open = openItems(rb);
      if (open.length && !reason)
        fail(409, `Some things are still open: ${open.join('; ')}. Say why it can close anyway.`);
      const prodFailed = rb.release.targets.some((t) =>
        ['failed', 'rolled-back'].includes(rb.matrix[t.id].PROD.status),
      );
      if (GOOD.includes(outcome) && prodFailed)
        fail(409, 'A PROD deployment is recorded as failed or rolled back, so the result cannot be successful.');
      const { last, lastAttempt, gaps } = view.full(rb);
      const exceptions = open.length ? `${open.join('; ')}. Reason: ${reason}` : '';
      rb.closure = { outcome, summary, by, at: now(), exceptions, last, lastAttempt, gaps };
      rb.status = 'closed';
      log(rb, by, `Closed the runbook: ${OUTCOME[outcome]}`);
    }),
  );

  api.post('/runbooks/:id/reopen', async (req, res) => {
    const by = who(req);
    const reason = safe(req.body.reason, 1000) || fail(400, 'Write why it is reopened.');
    const rb = await store.update('runbooks', req.params.id, (current) => {
      if (!current.closure) fail(409, 'This runbook is not closed.');
      Object.assign(current, { closure: null, status: 'waiting', updatedAt: now() });
      log(current, by, `Reopened the runbook. ${reason}`);
    });
    recordLast(req, rb);
    res.json(view.full(rb));
  });

  // ---- The finished runbook as a file
  const PICTURE = /\/api\/assets\/([0-9a-f]{40})/g;
  /** The runbook in reading order, and the pictures it needs. */
  async function readyToWrite(req, format) {
    const stored = load(req.params.id);
    // Remembered, so the app can ask for the results afterwards.
    if (!stored.closure)
      await store.update('runbooks', stored.id, (current) => {
        current.downloaded = { format, by: req.user?.name || 'Somebody', at: now() };
      });
    const rb = view.full(load(req.params.id));
    activity.recordView(req.user, `Downloaded ${rb.number} as ${format}`, `/runbooks/${rb.id}`);
    const outline = outlineOf(rb, {
      jiraBase: config.jira.base,
      appUrl: config.appUrl || `${req.protocol}://${req.get('host')}`,
    });
    const steps = outline.groups.flatMap((g) => g.sections.flatMap((s) => s.blocks)).filter((b) => b.type === 'step');
    const ids = steps.flatMap((s) => [
      ...s.parts.flatMap(([, html]) => [...html.matchAll(PICTURE)].map((m) => m[1])),
      ...s.pictures.map((p) => p.id),
    ]);
    const pictures = new Map();
    for (const id of new Set(ids)) {
      const file = await store.getAsset(id);
      if (file) pictures.set(id, file);
    }
    return { rb, outline, pictures };
  }

  api.get('/runbooks/:id/export.docx', async (req, res) => {
    const { rb, outline, pictures } = await readyToWrite(req, 'Word');
    res
      .type('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .attachment(`${rb.number}.docx`)
      .send(await toWord(outline, pictures));
  });

  /** With ?print the page opens in the browser and shows the print window, for a PDF. */
  api.get('/runbooks/:id/export.html', async (req, res) => {
    const forPrint = 'print' in req.query;
    const { rb, outline, pictures } = await readyToWrite(req, forPrint ? 'PDF' : 'HTML');
    if (!forPrint) res.attachment(`${rb.number}.html`);
    res.type('html').send(toHtmlFile(outline, pictures, { forPrint }));
  });
}
