// Finishing work with few clicks: a whole stage, some chosen parts, or everything. Every click can be undone.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Undo2 } from 'lucide-react';
import { Field, Note, Section, State, StepIcon, fmtTime, formValues, useApp } from './lib.jsx';

const isOpen = (status) => ['todo', 'doing'].includes(status);
const isOpenResult = (status) => ['none', 'running'].includes(status);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The result that belongs to a phase: "uat.x" is x in UAT, "deploy.x" is x in PROD. */
export function resultsOf(phase) {
  const [kind, targetId] = phase.id.split(/\.(.*)/);
  const env = { uat: 'UAT', deploy: 'PROD' }[kind];
  return env ? [{ targetId, env }] : [];
}

/** One line of the list. phase and result are both optional. */
function lineOf(rb, label, phase, result) {
  const steps = phase?.steps || [];
  const deployment = result && rb.matrix[result.targetId][result.env];
  const openSteps = steps.filter((s) => isOpen(s.status)).length;
  const failed = steps.some((s) => s.status === 'failed') || ['failed', 'rolled-back'].includes(deployment?.status);
  const open = openSteps > 0 || (!!deployment && isOpenResult(deployment.status));
  return {
    key: `${phase?.id || ''}/${result?.env || ''}/${result?.targetId || ''}`,
    label,
    phases: phase ? [phase.id] : [],
    results: result ? [result] : [],
    open,
    status: failed ? 'failed' : open ? (openSteps < steps.length ? 'doing' : 'todo') : 'done',
    about: [
      steps.length && `${steps.length - openSteps} of ${plural(steps.length, 'step')}`,
      deployment && deployment.status !== 'none' && deployment.statusLabel,
    ]
      .filter(Boolean)
      .join(', '),
  };
}

/** The runbook as a few stages, in the order of the work. */
function stagesOf(rb) {
  const phase = (id) => rb.phases.find((p) => p.id === id);
  const lines = (when) => rb.phases.filter((p) => p.when === when).map((p) => lineOf(rb, `${p.number}. ${p.title}`, p));
  const deployed = (env, prefix) =>
    rb.release.targets.map((t) => lineOf(rb, t.name, prefix && phase(`${prefix}.${t.id}`), { targetId: t.id, env }));
  const isEarly = (line) => !/^(uat\.|go\/)/.test(line.key);
  return [
    { id: 'checks', title: 'Checks and settings before the deployment', lines: lines('before').filter(isEarly) },
    { id: 'DEV', title: 'DEV deployment', env: true, lines: deployed('DEV') },
    { id: 'UAT', title: 'UAT deployment', env: true, lines: deployed('UAT', 'uat') },
    { id: 'go', title: 'Go or no-go', lines: phase('go') ? [lineOf(rb, 'Go or no-go', phase('go'))] : [] },
    { id: 'PROD', title: 'PROD deployment', env: true, lines: deployed('PROD', 'deploy') },
    { id: 'COB', title: 'COB deployment', env: true, lines: deployed('COB') },
    { id: 'after', title: 'Checks after the deployment', lines: lines('after') },
  ].filter((s) => s.lines.length);
}

/**
 * Returns finish(work) and the small window it needs when the change number is still missing.
 * afterNumber runs when the work was finished from that window.
 */
export function useFinish(rb, act, afterNumber = () => {}) {
  const { message, say } = useApp();
  const [waiting, setWaiting] = useState(null); // work that waits for the change number
  const dialog = useRef();
  useEffect(() => {
    if (waiting) dialog.current.showModal();
  }, [waiting]);

  const finish = async (work, changeNumber) => {
    const needsNumber = work.results?.some(
      (r) => ['PROD', 'COB'].includes(r.env) && isOpenResult(rb.matrix[r.targetId][r.env].status),
    );
    if (needsNumber && !rb.release.changeNumber && !changeNumber) {
      say('');
      setWaiting(work);
      return undefined;
    }
    const next = await act('POST', '/finish', { ...work, changeNumber }, 'Done. You can undo this.');
    if (next) setWaiting(null);
    if (next && changeNumber) afterNumber(next);
    return next;
  };
  const askNumber = waiting && (
    <dialog ref={dialog} onClose={() => setWaiting(null)}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          finish(waiting, formValues(e.currentTarget).changeNumber);
        }}
      >
        <h2>Change number</h2>
        <p>A PROD or COB deployment is recorded with its change number. You enter it only once.</p>
        {message?.kind === 'bad' && <Note kind="bad">{message.text}</Note>}
        <Field label="Change number">
          <input name="changeNumber" placeholder="CHG0012345" required />
        </Field>
        <div className="row">
          <button className="primary">Save and mark successful</button>
          <button type="button" onClick={() => setWaiting(null)}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
  return [finish, askNumber];
}

export function UndoLast({ rb, act }) {
  const last = rb.lastFinish;
  if (!last) return null;
  const what = [
    last.steps.length && plural(last.steps.length, 'step'),
    last.results.length && plural(last.results.length, 'deployment'),
  ].filter(Boolean);
  return (
    <div className="row small undo noprint">
      <span className="muted">
        Last click: {what.join(' and ')} finished by {last.by}, {fmtTime(last.at, rb.release.timeZone)}
      </span>
      <button className="plain" onClick={() => act('POST', '/finish/undo', {}, 'Undone')}>
        <Undo2 size={16} aria-hidden="true" />
        Undo
      </button>
    </div>
  );
}

const together = (lines) => ({
  phases: lines.flatMap((l) => l.phases),
  results: lines.flatMap((l) => l.results),
});

export function QuickFinish({ rb, act, open }) {
  const [chosen, setChosen] = useState([]); // keys of lines
  const [shown, setShown] = useState([]); // ids of stages that show their lines
  const [finish, askNumber] = useFinish(rb, act);
  const stages = stagesOf(rb);
  const allOpen = stages.flatMap((s) => s.lines).filter((l) => l.open);
  const selected = allOpen.filter((l) => chosen.includes(l.key));

  const choose = (lines, on) => {
    const keys = lines.filter((l) => l.open).map((l) => l.key);
    setChosen((old) => [...old.filter((k) => !keys.includes(k)), ...(on ? keys : [])]);
  };
  const finishLines = async (lines) => {
    if (await finish(together(lines.filter((l) => l.open)))) setChosen([]);
  };
  const toggle = (id) => setShown((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));

  return (
    <Section
      title="Quick finish: record the results"
      about="One click finishes a whole stage. Open a stage to do one service, or tick several and finish them together."
      id="record"
      className="section quick noprint"
      actions={
        selected.length ? (
          <div className="row">
            <button className="plain" onClick={() => setChosen([])}>
              Clear
            </button>
            <button className="primary" onClick={() => finishLines(selected)}>
              Finish {selected.length} selected
            </button>
          </div>
        ) : (
          allOpen.length > 0 && <button onClick={() => finishLines(allOpen)}>Finish everything</button>
        )
      }
      flush
    >
      <ul>
        {stages.map((stage) => (
          <Stage
            key={stage.id}
            stage={stage}
            chosen={chosen}
            choose={choose}
            finish={finishLines}
            isShown={shown.includes(stage.id)}
            toggle={() => toggle(stage.id)}
            openPart={open}
          />
        ))}
      </ul>
      <UndoLast rb={rb} act={act} />
      {askNumber}
    </Section>
  );
}

/** A tick box that shows a line when only some of its parts are ticked. */
function Tick({ label, lines, chosen, choose }) {
  const box = useRef();
  const open = lines.filter((l) => l.open);
  const ticked = open.filter((l) => chosen.includes(l.key)).length;
  useEffect(() => {
    box.current.indeterminate = ticked > 0 && ticked < open.length;
  });
  return (
    <input
      ref={box}
      type="checkbox"
      aria-label={`Select ${label}`}
      disabled={!open.length}
      checked={open.length > 0 && ticked === open.length}
      onChange={(e) => choose(lines, e.target.checked)}
    />
  );
}

function Stage({ stage, chosen, choose, finish, isShown, toggle, openPart }) {
  const { lines, title, env } = stage;
  const left = lines.filter((l) => l.open).length;
  const failed = lines.some((l) => l.status === 'failed');
  const status = failed ? 'failed' : !left ? 'done' : lines.some((l) => l.status !== 'todo') ? 'doing' : 'todo';
  const Arrow = isShown ? ChevronDown : ChevronRight;
  const verb = env ? 'successful' : 'done';
  return (
    <li>
      <div className="stage">
        <Tick label={title} lines={lines} chosen={chosen} choose={choose} />
        <button className="name" aria-expanded={isShown} onClick={toggle}>
          <Arrow size={16} aria-hidden="true" />
          <StepIcon status={status} />
          <b>{title}</b>
          <span className="small muted">
            {lines.length - left} of {plural(lines.length, env ? 'service' : 'part')} finished
          </span>
        </button>
        {left > 0 ? (
          <button onClick={() => finish(lines)}>{lines.length === 1 ? `Mark ${verb}` : `All ${verb}`}</button>
        ) : (
          <State id={failed ? 'failed' : 'success'}>{failed ? 'Has a failure' : 'Finished'}</State>
        )}
      </div>
      {isShown && (
        <ul>
          {lines.map((line) => (
            <li key={line.key} className="stage">
              <Tick label={line.label} lines={[line]} chosen={chosen} choose={choose} />
              <span className="name">
                <StepIcon status={line.status} />
                <span>{line.label}</span>
                <span className="small muted">{line.about}</span>
              </span>
              {line.phases.length > 0 && (
                <button className="plain" onClick={() => openPart(line.phases[0])}>
                  See the steps
                </button>
              )}
              {line.open && <button onClick={() => finish([line])}>Mark {verb}</button>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
