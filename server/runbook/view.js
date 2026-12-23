// What the pages show for a runbook: the stored record, plus everything that is worked out from it.
import { DEPLOY_STATUS, ENVS, FINISHED, GOOD, OUTCOME, RUNBOOK_STATUS, SIGN_STATUS } from '../helpers.js';
import { HOME_ZONE, dayIn } from '../time.js';
import { linker } from './links.js';
import { gapsOf } from './gaps.js';
import { outlineOf } from './outline.js';
import { checkDocs } from '../documents/checks.js';
import { fill, fillStep, valuesFor } from './placeholders.js';

/** Steps that count towards the progress. Rollback steps do not, because they are only needed when something fails. */
export const countedSteps = (runbook) => runbook.phases.filter((p) => p.when !== 'if-needed').flatMap((p) => p.steps);
const progressOf = (runbook) => {
  const steps = countedSteps(runbook);
  return { total: steps.length, done: steps.filter((s) => FINISHED.includes(s.status)).length };
};

/** Somebody took the runbook along as a file, and some results are not entered yet. */
const needsRecord = (runbook) => {
  const { done, total } = progressOf(runbook);
  return !!runbook.downloaded && !runbook.closure && done < total;
};

/** The numbers of the downloaded file (3 and 3.1), so a printed page is easy to find again in the app. */
function addNumbers(full) {
  const sections = outlineOf(full).groups.flatMap((g) => g.sections);
  const steps = new Map(sections.flatMap((s) => s.blocks).map((b) => [b.key, b.number]));
  for (const phase of full.phases) {
    phase.number = sections.find((s) => s.phaseId === phase.id)?.number;
    for (const step of phase.steps) step.number = steps.get(step.key);
  }
  return full;
}

export class RunbookView {
  constructor({ store, config, settings, catalog }) {
    Object.assign(this, { store, config, settings, catalog });
  }

  /** Every recorded deployment, newest first. */
  history() {
    const all = this.store.list('history').map((h) => ({ ...h, manual: true }));
    for (const rb of this.store.list('runbooks')) {
      for (const t of rb.release.targets) {
        for (const [env, d] of Object.entries(rb.matrix[t.id] || {})) {
          if (['none', 'running'].includes(d.status)) continue;
          all.push({
            ...d,
            id: `${rb.id}.${t.id}.${env}`,
            targetId: t.id,
            env,
            day: dayIn(d.at, rb.release.timeZone),
            changeNumber: rb.release.changeNumber,
            runbookId: rb.id,
            number: rb.number,
            title: rb.release.title,
          });
        }
      }
    }
    const names = new Map(this.catalog().map((c) => [c.id, c.name]));
    return all
      .map((h) => ({ ...h, name: names.get(h.targetId) || h.targetId, statusLabel: DEPLOY_STATUS[h.status] }))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  /** One row of the Releases page. */
  row(rb) {
    const r = rb.release;
    return {
      id: rb.id,
      number: rb.number,
      title: r.title,
      type: r.type,
      status: rb.status,
      statusLabel: RUNBOOK_STATUS[rb.status],
      outcome: rb.closure ? OUTCOME[rb.closure.outcome] : '',
      outcomeId: rb.closure?.outcome || '',
      jiraKey: r.jiraKey,
      changeNumber: r.changeNumber,
      prod: r.dates.prod,
      windowStart: r.windowStart,
      deployer: r.deployer,
      targets: r.targets.map((t) => t.name),
      waitingFor: rb.signoffs.filter((s) => s.status === 'pending').map((s) => s.role),
      progress: progressOf(rb),
      downloaded: rb.downloaded,
      needsRecord: needsRecord(rb),
      updatedAt: rb.updatedAt,
    };
  }

  /** The whole runbook, with the placeholders filled in. */
  full(rb) {
    const { closure } = rb;
    const release = { ...rb.release, timeZone: rb.release.timeZone || HOME_ZONE };
    const withLinks = linker(release, { jiraBase: this.config.jira.base, tools: this.config.tools });
    const settings = this.settings();
    const catalog = this.catalog();

    // A closed runbook keeps the history it was closed with.
    const earlier = this.history().filter((h) => h.runbookId !== rb.id);
    const find = (targetId, env, wanted) =>
      earlier.find((h) => h.targetId === targetId && h.env === env && wanted(h.status)) || null;
    const last =
      closure?.last ||
      Object.fromEntries(
        release.targets.map((t) => [
          t.id,
          Object.fromEntries(ENVS.map((env) => [env, find(t.id, env, (s) => GOOD.includes(s))])),
        ]),
      );
    const lastAttempt =
      closure?.lastAttempt || Object.fromEntries(release.targets.map((t) => [t.id, find(t.id, 'PROD', () => true)]));
    const lastGood = (targetId, env) => last[targetId]?.[env] || null;

    const phases = rb.phases.map((phase) => {
      const values = (targetId) => valuesFor(rb, targetId || phase.targetId, catalog, settings, lastGood);
      return {
        ...phase,
        notes: phase.notes.map((n) => ({ ...n, html: withLinks(fill(n.html, values())) })),
        steps: phase.steps.map((s) => fillStep(s, values(s.targetId), withLinks)),
        references: phase.references.map((s) => fillStep(s, values(), withLinks)),
      };
    });

    const matrix = {};
    for (const [targetId, row] of Object.entries(rb.matrix)) {
      matrix[targetId] = Object.fromEntries(
        Object.entries(row).map(([env, d]) => [env, { ...d, statusLabel: DEPLOY_STATUS[d.status] }]),
      );
    }

    const isOutdated = (used) => {
      const current = this.store.get('documents', used.id);
      return !current || current.archived || current.version !== used.version;
    };
    // A document that was missing when the steps were built, and is there now.
    const documents = this.store.list('documents').filter((d) => !d.archived);
    const wanted = new Set(rb.phases.flatMap((p) => p.steps.filter((s) => s.missing && s.role).map((s) => s.role)));
    const arrived = documents.filter((d) => wanted.has(d.role));
    const mistakes = checkDocs(documents.filter((d) => !d.starter && rb.documents.some((used) => used.id === d.id)))
      .filter((p) => p.level === 'stop')
      .map((p) => ({
        level: 'stop',
        text: `${p.docs.map((d) => d.name).join(', ')}: ${p.text}`,
        area: 'problems',
      }));

    return addNumbers({
      ...rb,
      release,
      phases,
      matrix,
      last,
      lastAttempt,
      statusLabel: RUNBOOK_STATUS[rb.status],
      gaps: closure?.gaps || [...gapsOf(rb, { settings, catalog, last: lastGood }), ...mistakes],
      signoffs: rb.signoffs.map((s) => ({ ...s, statusLabel: SIGN_STATUS[s.status] })),
      closure: closure && { ...closure, outcomeLabel: OUTCOME[closure.outcome] },
      progress: progressOf(rb),
      needsRecord: needsRecord(rb),
      newerDocs: closure ? [] : [...rb.documents.filter(isOutdated), ...arrived].map((d) => d.name),
    });
  }
}
