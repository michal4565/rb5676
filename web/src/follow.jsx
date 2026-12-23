// Doing the deployment on the screen: one step at a time, in the order of the runbook.
import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCheck, ImagePlus, Undo2, X } from 'lucide-react';
import { Note, State, StepIcon, fmtTime, fmtWindow, formValues, go, percent } from './lib.jsx';
import { MarkAllDone, resultsOf, useFinish } from './quick-finish.jsx';
import { AddStep, FINISHED, Plugins, Proof, Signed, StepText, Variables, useStep } from './runbook-steps.jsx';
import { Speak } from './speak.jsx';

const isDeployed = (status) => !['none', 'running'].includes(status);

/** Every step, and after the steps of a deployment the question how it went. Rollback is left out. */
export function itemsOf(rb) {
  return rb.phases
    .filter((p) => p.when !== 'if-needed')
    .flatMap((phase) => {
      const [first] = resultsOf(phase);
      const results = first ? (first.env === 'PROD' ? [first, { ...first, env: 'COB' }] : [first]) : [];
      const steps = phase.steps.map((step) => ({
        key: step.key,
        phase,
        step,
        label: `${step.number || ''} ${step.title}`.trim(),
        status: step.status,
        isOpen: !FINISHED.includes(step.status),
      }));
      if (!results.length) return steps;
      const states = results.map((r) => rb.matrix[r.targetId][r.env].status);
      const isOpen = !isDeployed(states[0]); // COB can come later
      const isBad = states.some((s) => ['failed', 'rolled-back'].includes(s));
      return [
        ...steps,
        {
          key: `result.${phase.id}`,
          phase,
          results,
          label: 'How did it go?',
          status: isBad ? 'failed' : isOpen ? 'todo' : 'done',
          isOpen,
        },
      ];
    });
}
export const followUrl = (id, key) => `/runbooks/${id}?part=follow${key ? `&step=${encodeURIComponent(key)}` : ''}`;

export function Follow({ rb, act, editable, wanted }) {
  const items = itemsOf(rb);
  const at = wanted === 'end' ? items.length : items.findIndex((i) => i.key === wanted);
  const firstOpen = items.findIndex((i) => i.isOpen);
  const place = at >= 0 ? at : firstOpen >= 0 ? firstOpen : items.length;
  const item = items[place];
  const done = items.filter((i) => !i.isOpen).length;
  const show = (index) => go(followUrl(rb.id, items[index]?.key || 'end'));
  // The address keeps the place, so the regular refresh of the page never jumps to another step.
  useEffect(() => {
    if (at < 0) history.replaceState(null, '', followUrl(rb.id, items[place]?.key || 'end'));
  });
  /** To the next open step after this one. Then to one that was passed over. Then to the end. */
  const onward = (next) => {
    const now = itemsOf(next);
    const here = now.findIndex((i) => i.key === item?.key);
    const after = now.findIndex((i, n) => n > here && i.isOpen);
    const before = now.findIndex((i) => i.isOpen && i.key !== item?.key);
    go(followUrl(rb.id, now[after >= 0 ? after : before]?.key || 'end'));
  };

  /** After a click on "Mark all done": stay on this step when it is still open. */
  const afterMark = (next) => {
    if (!itemsOf(next).some((i) => i.key === item?.key && i.isOpen)) onward(next);
  };

  return (
    <div className="follow">
      <header className="follow-head">
        <button className="plain" onClick={() => go(`/runbooks/${rb.id}`)}>
          <X size={16} aria-hidden="true" />
          Leave step by step
        </button>
        <div>
          <b>{rb.release.title}</b>
          <span className="small muted">
            {[rb.release.changeNumber, fmtWindow(rb.release)].filter(Boolean).join(' | ')}
          </span>
        </div>
        <span className="num">{percent(done, items.length)}% finished</span>
        <div className="meter" aria-hidden="true">
          <i style={{ transform: `scaleX(${items.length ? done / items.length : 0})` }} />
        </div>
      </header>
      {editable && <MarkAllDone rb={rb} act={act} onDone={afterMark} />}
      {item ? (
        <div className="follow-body">
          <nav className="phases" aria-label="Steps of this part">
            <h2>
              {item.phase.number}. {item.phase.title}
            </h2>
            <ol>
              {items.map(
                (i, n) =>
                  i.phase.id === item.phase.id && (
                    <li key={i.key}>
                      <button aria-current={n === place ? 'step' : undefined} onClick={() => show(n)}>
                        <StepIcon status={i.status} />
                        <span>{i.label}</span>
                      </button>
                    </li>
                  ),
              )}
            </ol>
            <NextPart items={items} place={place} show={show} />
          </nav>
          <div className="stack">
            {item.step ? (
              <OneStep key={item.key} {...{ item, rb, act, editable, onward }} />
            ) : (
              <HowDidItGo key={item.key} {...{ item, rb, act, editable, onward }} />
            )}
            <div className="row between">
              <button disabled={!place} onClick={() => show(place - 1)}>
                <ArrowLeft size={16} aria-hidden="true" />
                Back
              </button>
              <button className="plain" onClick={() => show(place + 1)}>
                Look at the next step, without finishing this one
              </button>
            </div>
          </div>
        </div>
      ) : (
        <TheEnd rb={rb} items={items} show={show} />
      )}
    </div>
  );
}

function NextPart({ items, place, show }) {
  const next = items.findIndex((i, n) => n > place && i.phase.id !== items[place].phase.id);
  if (next < 0) return null;
  return (
    <button className="next-part small" onClick={() => show(next)}>
      Then: {items[next].phase.number}. {items[next].phase.title}
    </button>
  );
}

function OneStep({ item, rb, act, editable, onward }) {
  const { step: s, phase } = item;
  const { comment, setDraft, setStatus, addPicture } = useStep(s, act);
  const file = useRef();
  const target = rb.release.targets.find((t) => t.id === (s.targetId || phase.targetId));
  const finished = FINISHED.includes(s.status);
  const isFirst = phase.steps[0] === s;
  const [finishMany, askNumber] = useFinish(rb, act, onward);
  const results = resultsOf(phase);
  const finishPart = async () => {
    const next = await finishMany({ phases: [phase.id], results, comment });
    if (next) onward(next);
  };
  const finish = async (next) => {
    const rebuilt = await setStatus(next);
    if (rebuilt && next !== 'failed') onward(rebuilt);
  };
  return (
    <article className={`card-step enter ${s.status}`}>
      <p className="muted">
        Step {s.number || s.id} {target && `for ${target.name}`}
      </p>
      <h1>{s.title}</h1>
      {finished && <Signed step={s} timeZone={rb.release.timeZone} />}
      {isFirst && phase.showDatabase && (
        <Note title="Database change">
          <p className="prewrap">{rb.release.database.notes || 'Not described yet'}</p>
          <p className="prewrap">To reverse: {rb.release.database.rollback || 'Not described yet'}</p>
        </Note>
      )}
      {isFirst && phase.showPlugins && target?.plugins.length > 0 && <Plugins list={target.plugins} />}
      {isFirst && phase.showVariables && target?.variables.length > 0 && <Variables list={target.variables} />}
      {s.missing ? (
        <Note kind="bad" title="There are no steps for this part">
          <p>Nobody has uploaded a document for it. Get the steps before you go on.</p>
          <button className="primary" onClick={() => go(`/documents?for=${s.role || ''}`)}>
            Add the document now
          </button>
        </Note>
      ) : (
        <StepText step={s} />
      )}
      <Proof list={s.proof} />
      {s.status === 'failed' && (
        <Note kind="bad" title="This step failed" role="alert">
          <p>
            {s.comment} {fmtTime(s.at, rb.release.timeZone)}
          </p>
          <p>Stop here and decide with the main deployer: fix it and try again, or roll back.</p>
          <div className="row">
            <button onClick={() => setStatus('todo')}>
              <Undo2 size={16} aria-hidden="true" />
              Try again
            </button>
            {rb.phases.some((p) => p.id === 'rollback') && (
              <button onClick={() => go(`/runbooks/${rb.id}?part=rollback`)}>Open the rollback steps</button>
            )}
            <button className="plain" onClick={() => onward(rb)}>
              Go on anyway
            </button>
          </div>
        </Note>
      )}
      {editable && s.status !== 'failed' && (
        <footer>
          <Speak>
            <textarea
              rows={2}
              aria-label="Comment"
              placeholder="Comment, or what went wrong"
              value={comment}
              onChange={(e) => setDraft(e.target.value)}
            />
          </Speak>
          <div className="row">
            <button className="primary big" onClick={() => finish('done')}>
              <Check size={18} aria-hidden="true" />
              Done, next step
            </button>
            <button onClick={finishPart}>
              <CheckCheck size={18} aria-hidden="true" />
              {results.length ? `${results[0].env} successful, whole part done` : 'Whole part done'}
            </button>
            <button className="danger" onClick={() => finish('failed')}>
              It failed
            </button>
            <button onClick={() => finish('skipped')}>Skip it</button>
            <input ref={file} type="file" hidden accept="image/png,image/jpeg" onChange={addPicture} />
            <button className="plain" onClick={() => file.current.click()}>
              <ImagePlus size={16} aria-hidden="true" />
              Add picture
            </button>
            <AddStep phase={phase} after={s.key} act={act} label="Add a step after this" />
          </div>
          {askNumber}
        </footer>
      )}
    </article>
  );
}

/** After the steps of one deployment. */
function HowDidItGo({ item, rb, act, editable, onward }) {
  const [finish, askNumber] = useFinish(rb, act, onward);
  const name = rb.release.targets.find((t) => t.id === item.phase.targetId).name;
  const [first] = item.results;
  const openSteps = item.phase.steps.filter((s) => ['todo', 'doing'].includes(s.status)).length;
  const good = async (results) => {
    const next = await finish({ results });
    if (next) onward(next);
  };
  const notGood = async (e) => {
    e.preventDefault();
    const { note, env } = formValues(e.currentTarget);
    const status = e.nativeEvent.submitter.value;
    const next = await act('PATCH', `/deployments/${first.targetId}/${env}`, { status, note }, 'Recorded');
    if (next && status === 'issues') onward(next);
    else if (next) go(`/runbooks/${rb.id}?part=rollback`);
  };
  const states = item.results.map((r) => ({ ...r, ...rb.matrix[r.targetId][r.env] }));
  const open = states.filter((r) => !isDeployed(r.status));
  return (
    <article className="card-step enter">
      <p className="muted">After the steps of part {item.phase.number}</p>
      <h1>
        Is {name} deployed in {item.results.map((r) => r.env).join(' and ')}?
      </h1>
      {openSteps > 0 && <State kind="warn">{openSteps} steps of this part are not finished yet.</State>}
      {states
        .filter((r) => isDeployed(r.status))
        .map((r) => (
          <p key={r.env}>
            {r.env}: <State id={r.status}>{r.statusLabel}</State>{' '}
            <span className="muted small">
              {r.by}, {fmtTime(r.at, rb.release.timeZone)}
            </span>
          </p>
        ))}
      {askNumber}
      {editable && open.length > 0 && (
        <footer>
          <div className="row">
            {open.length > 1 && (
              <button className="primary big" onClick={() => good(open)}>
                <Check size={18} aria-hidden="true" />
                Yes, {open.map((r) => r.env).join(' and ')} are successful
              </button>
            )}
            {open.map((r) => (
              <button key={r.env} className={open.length === 1 ? 'primary big' : ''} onClick={() => good([r])}>
                {open.length === 1 ? 'Yes, successful' : `Only ${r.env} is successful`}
              </button>
            ))}
          </div>
          <details>
            <summary>No, or not completely</summary>
            <form className="stack tight" onSubmit={notGood}>
              <Speak>
                <textarea name="note" required aria-label="What happened" placeholder="What happened?" />
              </Speak>
              <div className="row">
                <select name="env" aria-label="Environment">
                  {open.map((r) => (
                    <option key={r.env}>{r.env}</option>
                  ))}
                </select>
                <button value="issues">It works, with issues</button>
                <button className="danger" value="failed">
                  It failed, show the rollback steps
                </button>
              </div>
            </form>
          </details>
        </footer>
      )}
      {!item.isOpen && (
        <div>
          <button className="primary" onClick={() => onward(rb)}>
            Go on
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  );
}

function TheEnd({ rb, items, show }) {
  const open = items.filter((i) => i.isOpen);
  return (
    <article className={`card-step enter ${open.length ? '' : 'done'}`}>
      {!open.length && (
        <span className="big-check" aria-hidden="true">
          <Check size={34} />
        </span>
      )}
      <h1>{open.length ? `${open.length} steps are still open` : 'Every step has a result'}</h1>
      <p>
        {open.length
          ? 'You reached the end, but some steps were passed over.'
          : 'Well done. Two things are left: the sign-offs, and closing the runbook with the final result.'}
      </p>
      <div className="row">
        {open.length > 0 && (
          <button className="primary big" onClick={() => show(items.indexOf(open[0]))}>
            Go to the first open step
          </button>
        )}
        <button className={open.length ? '' : 'primary big'} onClick={() => go(`/runbooks/${rb.id}?part=signoff`)}>
          Sign off and close
        </button>
        <button onClick={() => go(`/runbooks/${rb.id}`)}>Back to the overview</button>
      </div>
    </article>
  );
}
