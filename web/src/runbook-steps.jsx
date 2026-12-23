// One phase of the runbook as a run sheet. The next step to do is open; the others are one line each.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ImagePlus, Plus } from 'lucide-react';
import { UndoLast, resultsOf, useFinish } from './quick-finish.jsx';
import { Speak } from './speak.jsx';
import { Field, Html, Link, Note, Section, State, StepIcon, Table, fmtTime, formValues, useApp } from './lib.jsx';

export const FINISHED = ['done', 'skipped', 'na'];
const isOpen = (step) => ['todo', 'doing'].includes(step.status);
const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

export function Phase({ phase, rb, act, editable, next: nextPhase, open, wanted }) {
  const [showAll, setShowAll] = useState(false);
  const [chosen, setChosen] = useState([]); // keys of steps
  const [finish, askNumber] = useFinish(rb, act);
  const results = resultsOf(phase);
  const canFinish =
    editable &&
    (phase.steps.some(isOpen) ||
      results.some((r) => ['none', 'running'].includes(rb.matrix[r.targetId][r.env].status)));
  const finishAll = () => finish({ phases: [phase.id], results });
  const allText = results.length ? `${results[0].env} successful, mark all done` : 'Mark all done';
  const selected = phase.steps.filter((s) => isOpen(s) && chosen.includes(s.key)).map((s) => s.key);
  const finishSelected = async () => {
    if (await finish({ steps: selected })) setChosen([]);
  };
  const choose = (key, on) => setChosen((old) => (on ? [...old, key] : old.filter((k) => k !== key)));
  const target = rb.release.targets.find((t) => t.id === phase.targetId);
  const next = phase.steps.find((s) => !FINISHED.includes(s.status));
  const about = {
    before: 'This can be finished before the change window opens.',
    during:
      target &&
      `${target.build ? `Build ${target.build}. ` : ''}Roll back to ${rb.last[target.id]?.PROD?.build || 'a build that is not recorded yet'}.`,
    'if-needed': 'Only when the deployment has to be reversed. The main deployer decides.',
  }[phase.when];
  return (
    <section className="phase stack">
      <header className="phase-head">
        <div>
          <h2>
            {phase.number}. {phase.title}
          </h2>
          {about && <p className="muted">{about}</p>}
        </div>
        <div className="row noprint">
          <button className="plain" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show only the next step' : 'Show all steps in full'}
          </button>
          {selected.length > 0 ? (
            <>
              <button className="plain" onClick={() => setChosen([])}>
                Clear
              </button>
              <button className="primary" onClick={finishSelected}>
                Mark {selected.length} selected done
              </button>
            </>
          ) : (
            canFinish && (
              <button className="primary" onClick={finishAll}>
                {allText}
              </button>
            )
          )}
        </div>
      </header>
      {editable && <UndoLast rb={rb} act={act} />}
      {askNumber}
      {phase.manual && (
        <Note kind="warn">This service is deployed by hand. Check that these steps fit it before you start.</Note>
      )}
      {phase.showPlugins && target?.plugins.length > 0 && <Plugins list={target.plugins} />}
      {phase.showVariables && target?.variables.length > 0 && <Variables list={target.variables} />}
      {phase.showDatabase && (
        <Section title="Database change">
          <dl className="details">
            <dt>Change</dt>
            <dd>{rb.release.database.notes || 'Not described'}</dd>
            <dt>To reverse</dt>
            <dd>{rb.release.database.rollback || 'Not described'}</dd>
          </dl>
        </Section>
      )}
      {phase.notes.length > 0 && (
        <details className="section fold">
          <summary>Rules and notes from the procedure</summary>
          <div className="body">
            {phase.notes.map((n, i) => (
              <div key={i}>
                <h3>{n.heading}</h3>
                <Html html={n.html} />
              </div>
            ))}
          </div>
        </details>
      )}
      <ol className="steps">
        {phase.steps.map((s) => (
          <Step
            key={s.key}
            step={s}
            timeZone={rb.release.timeZone}
            act={act}
            editable={editable}
            chosen={chosen.includes(s.key)}
            choose={choose}
            isNext={s === next && phase.when !== 'if-needed'}
            openAtFirst={showAll || s === next || s.key === wanted}
            wanted={s.key === wanted}
            suffix={phase.id === 'close' ? rb.release.targets.find((t) => t.id === s.targetId)?.name : ''}
          />
        ))}
      </ol>
      {editable && (
        <div className="noprint">
          <AddStep phase={phase} act={act} label="Add a step to this part" />
        </div>
      )}
      {phase.references.length > 0 && (
        <details className="section fold">
          <summary>Exact commands from your other procedures ({phase.references.length})</summary>
          <div className="body">
            {phase.references.map((s) => (
              <div key={s.key}>
                <p className="muted small">
                  {s.doc.name}, {s.section}
                </p>
                <h3>{s.title}</h3>
                <StepText step={s} />
              </div>
            ))}
          </div>
        </details>
      )}
      {nextPhase && (
        <div className="row noprint">
          {canFinish && phase.when !== 'if-needed' && (
            <button className="primary" onClick={async () => (await finishAll()) && open(nextPhase.id)}>
              {allText}, then go to the next part
            </button>
          )}
          <button onClick={() => open(nextPhase.id)}>Next: {nextPhase.title}</button>
        </div>
      )}
    </section>
  );
}

export const Plugins = ({ list }) => (
  <Section title="Plugin versions" flush>
    <Table columns={['Package', 'Version', 'Integrity']}>
      {list.map((p) => (
        <tr key={p.package}>
          <td className="mono">{p.package}</td>
          <td className="mono">{p.version}</td>
          <td className="mono break">{p.integrity || <State kind="bad">Missing</State>}</td>
        </tr>
      ))}
    </Table>
  </Section>
);

export const Variables = ({ list }) => (
  <Section title="Variables" flush>
    <Table columns={['Variable', 'Type', ...ENVS]}>
      {list.map((v) => (
        <tr key={v.name}>
          <td className="mono">
            {v.name}
            {v.oldName && <div className="small muted">was {v.oldName}</div>}
          </td>
          <td>{v.type}</td>
          {ENVS.map((env) => (
            <td key={env} className="break">
              {v.sensitive ? (
                <span className="muted">In Vault</span>
              ) : (
                v.values[env] || <State kind="bad">Missing</State>
              )}
            </td>
          ))}
        </tr>
      ))}
    </Table>
  </Section>
);

export function StepText({ step: s }) {
  const rows = [
    ['When', s.when],
    ['Where', s.where],
    ['Do', s.action],
    ['Expected', s.expected],
    ['If not', s.ifNot],
    ['Evidence', s.evidence],
    ['Note', s.note],
  ].filter(([, html]) => html);
  return (
    <>
      {s.warning && (
        <Note kind="warn" title="Before you start">
          <Html html={s.warning} />
        </Note>
      )}
      {rows.length > 0 && (
        <dl className="details">
          {rows.map(([label, html]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <Html html={html} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {s.body && <Html html={s.body} />}
    </>
  );
}

/** What can be done with one step: its result, comment and pictures. Shared with the step by step screen. */
export function useStep(s, act, onSaved = () => {}) {
  const { say } = useApp();
  const [draft, setDraft] = useState(null); // a comment that is not saved yet
  const url = `/steps/${encodeURIComponent(s.key)}`;
  const comment = draft ?? s.comment;

  const setStatus = async (next) => {
    if (['failed', 'skipped'].includes(next) && !comment.trim())
      return say('Write a short reason in the comment first.', 'bad');
    const saved = await act('PATCH', url, { status: next, comment });
    if (saved) {
      setDraft(null);
      onSaved();
    }
    return saved;
  };
  const saveComment = async () => {
    if (await act('PATCH', url, { comment })) setDraft(null);
  };
  const addPicture = async (e) => {
    const form = new FormData();
    form.append('file', e.target.files[0]);
    e.target.value = '';
    await act('POST', `${url}/proof`, form, 'Picture added');
  };
  return { draft, comment, setDraft, setStatus, saveComment, addPicture };
}

/** Who gave the result of a step, and when. */
export function Signed({ step: s, timeZone }) {
  const { status } = useApp();
  return (
    <span className={`signed ${s.status}`}>
      {[
        status.labels.step[s.status],
        s.by && `${s.status === 'done' ? 'signed off' : 'recorded'} by ${s.by}`,
        fmtTime(s.at, timeZone),
      ]
        .filter(Boolean)
        .join(', ')}
    </span>
  );
}

export const Proof = ({ list }) =>
  list.length > 0 && (
    <div className="proof">
      {list.map((p) => (
        <a key={p.id} href={`/api/assets/${p.id}`} target="_blank" rel="noreferrer">
          <img src={`/api/assets/${p.id}`} alt={`Evidence added by ${p.by}`} />
        </a>
      ))}
    </div>
  );

/** Adds a step to this runbook only. */
export function AddStep({ phase, after, act, label = 'Add a step' }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef();
  useEffect(() => {
    if (open) dialog.current.showModal();
  }, [open]);
  const save = async (e) => {
    e.preventDefault();
    const body = { ...formValues(e.currentTarget), phaseId: phase.id, after };
    if (await act('POST', '/own-steps', body, 'Step added')) setOpen(false);
  };
  return (
    <>
      <button type="button" className="plain" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden="true" />
        {label}
      </button>
      {open && (
        <dialog ref={dialog} onClose={() => setOpen(false)}>
          <form className="stack" onSubmit={save}>
            <h2>Add a step to {phase.title}</h2>
            <p className="small muted">Only for this runbook. Your Word document stays as it is.</p>
            <Field label="Title">
              <Speak>
                <input name="title" required />
              </Speak>
            </Field>
            <Field label="What to do">
              <Speak>
                <textarea name="action" />
              </Speak>
            </Field>
            <Field label="What you should see (optional)">
              <Speak>
                <input name="expected" />
              </Speak>
            </Field>
            <div className="row">
              <button className="primary">Add the step</button>
              <button type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}

function Step({ step: s, timeZone, act, editable, chosen, choose, isNext, openAtFirst, wanted, suffix }) {
  const { status } = useApp();
  const [toggled, setToggled] = useState(null); // null: follow openAtFirst
  const file = useRef();
  const finished = FINISHED.includes(s.status);
  const open = toggled ?? openAtFirst;
  const { draft, comment, setDraft, setStatus, saveComment, addPicture } = useStep(s, act, () => setToggled(null));
  const line = useRef();
  // Opened from a link in the downloaded file.
  useEffect(() => {
    if (wanted) line.current.scrollIntoView({ block: 'center' });
  }, [wanted]);
  const Arrow = open ? ChevronDown : ChevronRight;

  return (
    <li
      ref={line}
      className={`step ${finished ? 'finished' : ''} ${isNext ? 'next' : ''} ${s.status === 'failed' ? 'failed' : ''} ${wanted ? 'wanted' : ''}`}
    >
      <div className="with-tick">
        {editable && (
          <input
            type="checkbox"
            className="noprint"
            aria-label={`Select ${s.id} ${s.title}`}
            disabled={!isOpen(s)}
            checked={chosen && isOpen(s)}
            onChange={(e) => choose(s.key, e.target.checked)}
          />
        )}
        <button className="line" aria-expanded={open} onClick={() => setToggled(!open)}>
          <StepIcon status={s.status} />
          <span className="id">
            <b className="num">{s.number}</b> <span className="mono">{s.id}</span>
          </span>
          <span className="name">
            {s.title}
            {suffix && `: ${suffix}`}
          </span>
          {s.own && <span className="small muted">Added for this release</span>}
          {s.tbd && <State kind={s.missing ? 'bad' : 'warn'}>{s.missing ? 'No document' : 'Has TBD'}</State>}
          {s.status !== 'todo' && <Signed step={s} timeZone={timeZone} />}
          <Arrow size={16} aria-hidden="true" className="noprint" />
        </button>
      </div>
      {open && (
        <div className="content">
          <StepText step={s} />
          {s.missing && (
            <Link className="btn" to={`/documents?for=${s.role || ''}`}>
              Add the document now
            </Link>
          )}
          <Proof list={s.proof} />
          {s.comment && !editable && <p>Comment: {s.comment}</p>}
          {editable && (
            <div className="result noprint">
              <Speak>
                <input
                  aria-label={`Comment for ${s.id}`}
                  placeholder="Comment, or the reason when it failed or was skipped"
                  value={comment}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </Speak>
              {draft !== null && draft !== s.comment && (
                <button className="plain" onClick={saveComment}>
                  Save comment
                </button>
              )}
              <input ref={file} type="file" hidden accept="image/png,image/jpeg" onChange={addPicture} />
              <button onClick={() => file.current.click()}>
                <ImagePlus size={16} aria-hidden="true" />
                Add picture
              </button>
              <select aria-label={`Status of ${s.id}`} value={s.status} onChange={(e) => setStatus(e.target.value)}>
                {Object.entries(status.labels.step).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              {!finished && (
                <button className="primary" onClick={() => setStatus('done')}>
                  Mark done
                </button>
              )}
              {s.own && s.status === 'todo' && (
                <button className="plain" onClick={() => act('DELETE', `/own-steps/${encodeURIComponent(s.key)}`)}>
                  Remove this step
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
