// One phase of the runbook as a run sheet. The next step to do is open; the others are one line each.
import { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ImagePlus } from 'lucide-react';
import { Html, Note, Section, State, StepIcon, Table, fmtTime, useApp } from './lib.jsx';

export const FINISHED = ['done', 'skipped', 'na'];
const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

export function Phase({ phase, rb, act, editable, print }) {
  const [showAll, setShowAll] = useState(false);
  const target = rb.release.targets.find((t) => t.id === phase.targetId);
  const next = phase.steps.find((s) => !FINISHED.includes(s.status));
  const about = {
    before: 'This can be finished before the change window opens.',
    during:
      target &&
      `Build ${target.build || 'not entered yet'}. Roll back to ${rb.last[target.id]?.PROD?.build || 'a build that is not recorded yet'}.`,
    'if-needed': 'Only when the deployment has to be reversed. The backout owner decides.',
  }[phase.when];
  return (
    <section className="phase stack">
      <header className="phase-head">
        <div>
          <h2>{phase.title}</h2>
          {about && <p className="muted">{about}</p>}
        </div>
        {!print && (
          <button className="plain noprint" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show only the next step' : 'Show all steps in full'}
          </button>
        )}
      </header>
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
        <details className="section fold" open={print}>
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
            act={act}
            editable={editable}
            print={print}
            isNext={s === next && phase.when !== 'if-needed'}
            openAtFirst={showAll || s === next}
            suffix={phase.id === 'close' ? rb.release.targets.find((t) => t.id === s.targetId)?.name : ''}
          />
        ))}
      </ol>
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
    </section>
  );
}

const Plugins = ({ list }) => (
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

const Variables = ({ list }) => (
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

function StepText({ step: s }) {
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

function Step({ step: s, act, editable, print, isNext, openAtFirst, suffix }) {
  const { status, say } = useApp();
  const [toggled, setToggled] = useState(null); // null: follow openAtFirst
  const [draft, setDraft] = useState(null); // a comment that is not saved yet
  const file = useRef();
  const finished = FINISHED.includes(s.status);
  const open = print || (toggled ?? openAtFirst);
  const url = `/steps/${encodeURIComponent(s.key)}`;
  const comment = draft ?? s.comment;

  const setStatus = async (next) => {
    if (['failed', 'skipped'].includes(next) && !comment.trim())
      return say('Write a short reason in the comment first.', 'bad');
    if (await act('PATCH', url, { status: next, comment })) {
      setDraft(null);
      setToggled(null);
    }
    return undefined;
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
  const Arrow = open ? ChevronDown : ChevronRight;

  return (
    <li
      className={`step ${finished ? 'finished' : ''} ${isNext ? 'next' : ''} ${s.status === 'failed' ? 'failed' : ''}`}
    >
      <button className="line" aria-expanded={open} onClick={() => setToggled(!open)}>
        <StepIcon status={s.status} />
        <span className="mono id">{s.id}</span>
        <span className="name">
          {s.title}
          {suffix && `: ${suffix}`}
        </span>
        {s.tbd && <State kind="warn">{s.missing ? 'No document' : 'Has TBD'}</State>}
        <span className="small muted who">
          {s.status !== 'todo' && [status.labels.step[s.status], s.by, fmtTime(s.at)].filter(Boolean).join(', ')}
        </span>
        <Arrow size={16} aria-hidden="true" className="noprint" />
      </button>
      {open && (
        <div className="content">
          <StepText step={s} />
          {s.proof.length > 0 && (
            <div className="proof">
              {s.proof.map((p) => (
                <a key={p.id} href={`/api/assets/${p.id}`} target="_blank" rel="noreferrer">
                  <img src={`/api/assets/${p.id}`} alt={`Evidence added by ${p.by}`} />
                </a>
              ))}
            </div>
          )}
          {s.comment && (!editable || print) && <p>Comment: {s.comment}</p>}
          {editable && !print && (
            <div className="result noprint">
              <input
                aria-label={`Comment for ${s.id}`}
                placeholder="Comment, or the reason when it failed or was skipped"
                value={comment}
                onChange={(e) => setDraft(e.target.value)}
              />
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
            </div>
          )}
        </div>
      )}
    </li>
  );
}
