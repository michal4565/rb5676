// Builds the runbook: takes the release details and the procedures, and returns the phases with their steps.
//
// The order of the phases:
//   Before the window     checks, settings and secrets, database, build and UAT, go or no-go
//   Change window         one phase for each thing that is deployed, in the order of the release
//   After the deployment  check the new settings, post-deployment checks, remove old variables
//   Only if needed        rollback
import crypto from 'node:crypto';
import { esc } from '../html.js';
import { chooser } from '../documents/scope.js';
import { settingsDocs, topicName, topicRole, topicsOf } from './needs.js';

// Words in the title of a step that decide where the step goes.
const AFTER_SUCCESS = /after success/i;
const GO = /\bgo\b.{0,6}\bno[- ]?go\b/i;
const PROD_STEP = /\bprod(uction)?\b/i;
const UAT_STEP = /\buat\b/i;
const isVerify = (step) => step.chgTag === 'post-check' || /^verify\b/i.test(step.title);

export const VAR_TYPES = {
  A: 'New, not sensitive',
  B: 'New, sensitive',
  C: 'Changed value',
  D: 'Renamed or merged',
  E: 'Removed',
};

/** The steps of some documents as [{ d: document, s: step }]. */
const pick = (docs, wanted = () => true) => docs.flatMap((d) => d.steps.filter(wanted).map((s) => ({ d, s })));

/** Steps for work that is done once in a release. Steps of one service carry its name. */
const pickForRelease = (phaseId, docs, targets) =>
  docs.flatMap((d) => {
    const mine = targets.filter((t) => d.services?.includes(t.id));
    const targetId = mine.length === 1 ? { targetId: mine[0].id } : {};
    return d.steps.map((s) => ({ d, s, step: { ...toStep(phaseId, { d, s }), ...targetId } }));
  });

/** The general parts of a document (rules, warnings), shown above the steps. */
const notesOf = (docs) =>
  docs.flatMap((d) =>
    d.notes
      .filter((n) => /rule|warning|before|requisite|type|about|input|when/i.test(n.heading))
      .map((n) => ({ heading: n.heading, html: n.html, doc: d.name })),
  );

function toStep(phaseId, { d, s }) {
  const {
    id,
    title,
    where,
    do: action,
    expected,
    ifNot,
    evidence,
    warning,
    when,
    source,
    note,
    body,
    tbd,
    openItems,
    chgTag,
  } = s;
  return {
    key: [phaseId, d.id, id].join('~'),
    id,
    title,
    where,
    action,
    expected,
    ifNot,
    evidence,
    warning,
    when,
    source,
    note,
    body,
    tbd,
    openItems,
    chgTag,
    doc: { id: d.id, name: d.name, version: d.version, starter: !!d.starter },
    status: 'todo',
    by: '',
    at: '',
    comment: '',
    proof: [],
  };
}

/** Stands in for a procedure that nobody has uploaded. */
const missing = (phaseId, what, role, number = 1) => ({
  key: `${phaseId}~missing~${number}`,
  id: 'TBD',
  title: `Write or upload the ${what} procedure`,
  missing: true,
  role, // the kind of document that is needed
  tbd: true,
  openItems: [],
  action: `No ${esc(what)} document is loaded, so there are no steps here. Upload it on the Procedures page, then update this runbook.`,
  status: 'todo',
  by: '',
  at: '',
  comment: '',
  proof: [],
});

/** The checks written in the release ticket become steps too. */
const validationSteps = (draft) =>
  (draft.validation || []).map((text, i) => ({
    // The key comes from the text, so progress is only kept while the text stays the same.
    key: `post~ticket~${crypto.createHash('sha256').update(text).digest('hex').slice(0, 12)}`,
    id: `RFP-${i + 1}`,
    title: text,
    action: `Asked for in the release ticket${draft.jiraKey ? ` ${esc(draft.jiraKey)}` : ''}: ${esc(text)}`,
    tbd: false,
    openItems: [],
    status: 'todo',
    by: '',
    at: '',
    comment: '',
    proof: [],
  }));

export function generate({ draft, docs, catalog, previous }) {
  const { targets } = draft;
  const choose = chooser(docs);
  const isManual = (target) => !!catalog.find((c) => c.id === target.id)?.manual;

  const checks = preDeployment(choose, targets);
  const settings = draft.targets.map((target) => settingsAndSecrets(target, choose)).filter(Boolean);
  const deployments = draft.targets.map((target) => deployment(target, choose, isManual(target)));
  const oldVariables = settings.flatMap((x) => x.removals);

  const phases = [
    checks.before,
    ...settings.map((x) => x.update),
    draft.database?.needed && databaseChange(choose, targets),
    ...deployments.map((x) => x.uat),
    { id: 'go', title: 'Go or no-go', when: 'before', steps: checks.go },
    ...deployments.map((x) => x.prod),
    ...settings.map((x) => x.verify),
    postDeployment(choose, draft),
    { id: 'close', title: 'Remove old variables, after success only', when: 'after', steps: oldVariables },
    rollback(choose, targets),
  ]
    .filter((p) => p && (p.steps.length || p.references?.length))
    .map((p) => ({ references: [], notes: [], ...p }));

  if (previous) keepProgress(phases, previous);
  return { phases, documents: documentsUsed(phases) };
}

function preDeployment(choose, targets) {
  const docs = choose.forRelease('pre-deployment', targets);
  const steps = pickForRelease('pre', docs, targets);
  // The "go or no-go" step, and what follows it, comes just before the window.
  const goAt = steps.findIndex((x) => GO.test(x.s.title));
  // The checks of a single service stay with the other checks.
  const go = goAt > 0 ? steps.splice(goAt).filter((x) => !x.step.targetId || !steps.push(x)) : [];
  return {
    before: {
      id: 'pre',
      title: 'Pre-deployment checks',
      when: 'before',
      notes: notesOf(docs),
      steps: [
        ...(choose.covers('pre-deployment', targets) ? [] : [missing('pre', 'pre-deployment', 'pre-deployment')]),
        ...steps.map((x) => x.step),
      ],
    },
    go: go.map((x) => toStep('go', x)),
  };
}

/** The steps that change ConfigMap values and Vault secrets for one service or RHDH. */
function settingsAndSecrets(target, choose) {
  const using = (role) => choose.forTarget(role, target);
  const variables = target.variables || [];
  const secret = target.flags.secret || variables.some((v) => v.sensitive);
  const config = target.flags.config || variables.some((v) => !v.sensitive);
  if (!secret && !config) return null;

  const id = `config.${target.id}`;
  const isRhdh = target.kind === 'rhdh';
  const combined = using('config-update'); // one document with the commands for RHDH and services
  const vault = using('vault-secrets');
  const ownDocs = isRhdh ? using('rhdh-config') : using('service-config');
  const topicWanted = (s) => s.topic === 'both' || (s.topic === 'secret' ? secret : config);
  const forTarget = (s) => s.scope === 'both' || s.scope === (isRhdh ? 'rhdh' : 'service');

  let main;
  if (isRhdh) {
    // Settings come from the RHDH document and secrets from the Vault document.
    // When one of them is not there, its half comes from the combined document.
    const half = (docs, topic) => (docs.length ? pick(docs) : pick(combined, (s) => forTarget(s) && s.topic === topic));
    main = [...(config ? half(ownDocs, 'config') : []), ...(secret ? half(vault, 'secret') : [])];
  } else {
    // A Vault document of this service itself takes the place of the general steps for secrets.
    const ownVault = secret ? vault.filter((d) => d.services?.length) : [];
    const fits = (s) => topicWanted(s) && !(s.topic === 'secret' && ownVault.some((d) => !d.adds));
    main = pick(ownDocs, fits);
    if (!main.length && (config || !ownVault.length)) main = pick(combined, (s) => forTarget(s) && fits(s));
    main.push(...pick(ownVault));
  }

  // The exact commands from the other documents are shown below the steps.
  const isUsed = new Set(main.map((x) => x.s));
  const references = [
    ...pick(combined, (s) => forTarget(s) && topicWanted(s)),
    ...(!isRhdh && secret ? pick(vault) : []),
  ]
    .filter((x) => !isUsed.has(x.s))
    .map((x) => toStep(id, x));

  const isRemoval = (x) => AFTER_SUCCESS.test(x.s.title);
  const toVerify = main.filter((x) => !isRemoval(x) && isVerify(x.s));
  const own = main.filter((x) => !isRemoval(x) && !isVerify(x.s)).map((x) => toStep(id, x));
  // When only the documents with commands are there, their steps are the steps.
  const steps = own.length ? own : references.splice(0);
  // Settings can have a document while secrets have none, or the other way round. Each gap is shown.
  const gaps = topicsOf(target)
    .filter((topic) => !settingsDocs(target, topic, using).length)
    .map((topic, i) => missing(id, topicName(topic), topicRole(target, topic), i + 1));
  // Old variables are removed only for a renamed (D) or removed (E) variable, or when no list was given.
  const hasOld = !variables.length || variables.some((v) => ['D', 'E'].includes(v.type));
  const what = [config && 'settings', secret && 'secrets'].filter(Boolean).join(' and ');

  return {
    update: {
      id,
      title: `Update ${what}: ${target.name}`,
      when: 'before',
      targetId: target.id,
      showVariables: true,
      notes: notesOf([...ownDocs, ...(isRhdh && secret ? vault : [])]),
      references,
      steps: [...gaps, ...steps],
    },
    verify: {
      id: `verify.${target.id}`,
      title: `Check the new settings: ${target.name}`,
      when: 'after',
      targetId: target.id,
      steps: toVerify.map((x) => toStep(`verify.${target.id}`, x)),
    },
    removals: main
      .filter((x) => hasOld && isRemoval(x))
      .map((x) => ({ ...toStep(`close.${target.id}`, x), targetId: target.id })),
  };
}

function databaseChange(choose, targets) {
  const docs = choose.forRelease('database', targets);
  return {
    id: 'database',
    title: 'Database changes',
    when: 'before',
    showDatabase: true,
    notes: notesOf(docs),
    steps: docs.length
      ? pickForRelease('database', docs, targets).map((x) => x.step)
      : [missing('database', 'database change', 'database')],
  };
}

/** Steps before the first PROD step (build, UAT) are done before the window. The rest is done in the window. */
function deployment(target, choose, manual) {
  const isRhdh = target.kind === 'rhdh';
  const docs = choose.forTarget(isRhdh ? 'rhdh-deployment' : 'service-deployment', target);
  const isUat = (x) => UAT_STEP.test(x.s.title);
  const early = [];
  const steps = [];
  for (const d of docs) {
    const all = pick([d]);
    const firstProd = all.findIndex((x) => PROD_STEP.test(x.s.title) && !isUat(x));
    // A document with only a few extra steps may name no PROD step at all.
    all.forEach((x, i) => (i < firstProd || (d.adds && firstProd < 0 && isUat(x)) ? early : steps).push(x));
  }
  const uatId = `uat.${target.id}`;
  const prodId = `deploy.${target.id}`;
  return {
    uat: {
      id: uatId,
      title: `Build and deploy UAT: ${target.name}`,
      when: 'before',
      targetId: target.id,
      showPlugins: isRhdh,
      manual,
      steps: early.map((x) => toStep(uatId, x)),
    },
    prod: {
      id: prodId,
      title: `Deploy ${target.name}`,
      when: 'during',
      targetId: target.id,
      showPlugins: isRhdh && !early.length,
      manual,
      notes: notesOf(docs),
      steps: docs.length
        ? steps.map((x) => toStep(prodId, x))
        : [
            missing(
              prodId,
              isRhdh ? 'RHDH deployment' : 'service deployment',
              isRhdh ? 'rhdh-deployment' : 'service-deployment',
            ),
          ],
    },
  };
}

function postDeployment(choose, draft) {
  const { targets } = draft;
  const docs = choose.forRelease('post-deployment', targets);
  const steps = pickForRelease('post', docs, targets).map((x) => x.step);
  if (!choose.covers('post-deployment', targets)) steps.unshift(missing('post', 'post-deployment', 'post-deployment'));
  return {
    id: 'post',
    title: 'Post-deployment checks',
    when: 'after',
    notes: notesOf(docs),
    steps: [...steps, ...validationSteps(draft)],
  };
}

function rollback(choose, targets) {
  const docs = choose.forRelease('rollback', targets);
  return {
    id: 'rollback',
    title: 'Rollback',
    when: 'if-needed',
    notes: notesOf(docs),
    steps: [
      ...(choose.covers('rollback', targets) ? [] : [missing('rollback', 'rollback', 'rollback')]),
      ...pickForRelease('rollback', docs, targets).map((x) => x.step),
    ],
  };
}

/** A step that a person added to this runbook only. It goes after the given step, or to the end. */
export function ownStep(rb, phase, { after, title, action, expected }) {
  const all = rb.phases.flatMap((p) => p.steps).filter((s) => s.own);
  const lines = (text) => esc(text).replace(/\n/g, '<br>');
  const step = {
    key: `${phase.id}~own~${crypto.randomUUID()}`,
    id: `ADDED-${Math.max(0, ...all.map((s) => Number(s.id.split('-')[1]))) + 1}`,
    own: true,
    after,
    title,
    action: lines(action),
    expected: lines(expected),
    tbd: false,
    openItems: [],
    status: 'todo',
    by: '',
    at: '',
    comment: '',
    proof: [],
  };
  insertAfter(phase, after, step);
  return step;
}
function insertAfter(phase, after, step) {
  const at = phase.steps.findIndex((s) => s.key === after);
  phase.steps.splice(at < 0 ? phase.steps.length : at + 1, 0, step);
}

/** When a runbook is rebuilt, a step with the same key keeps its status, comment and pictures. */
function keepProgress(phases, previous) {
  for (const old of previous.phases) {
    const phase = phases.find((p) => p.id === old.id);
    if (phase) for (const step of old.steps.filter((s) => s.own)) insertAfter(phase, step.after, step);
  }
  const before = new Map(previous.phases.flatMap((p) => p.steps).map((s) => [s.key, s]));
  for (const step of phases.flatMap((p) => p.steps)) {
    const old = before.get(step.key);
    if (!old) continue;
    const { status, by, at, comment, proof } = old;
    Object.assign(step, { status, by, at, comment, proof });
  }
}

/** The documents that would give other steps today: changed, new, removed, or now for other services. */
export function changedDocuments(rb, fresh) {
  const stepsOf = ({ phases }) => {
    const byDoc = new Map();
    for (const { key, doc } of phases.flatMap((p) => [...p.steps, ...p.references]))
      if (doc) byDoc.set(doc.id, { name: doc.name, keys: `${byDoc.get(doc.id)?.keys || doc.version} ${key}` });
    return byDoc;
  };
  const [before, after] = [stepsOf(rb), stepsOf(fresh)];
  const all = new Map([...before, ...after]);
  return [...all].filter(([id]) => before.get(id)?.keys !== after.get(id)?.keys).map(([, { name }]) => name);
}

function documentsUsed(phases) {
  const used = new Map();
  for (const step of phases.flatMap((p) => [...p.steps, ...p.references]))
    if (step.doc) used.set(step.doc.id, step.doc);
  return [...used.values()];
}
