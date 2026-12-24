// The procedures a release needs: is each one there, and what to do when it is not.
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, PenLine, Plus, Trash2 } from 'lucide-react';
import { Field, Link, State, api, useApp } from './lib.jsx';
import { Speak } from './speak.jsx';

const WORD = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A button that opens the file chooser for Word files. */
export function ChooseWord({ label, onFiles, multiple, primary, disabled }) {
  const input = useRef();
  const pick = (e) => {
    const files = [...e.target.files];
    e.target.value = ''; // so the same file can be chosen again
    if (files.length) onFiles(files);
  };
  return (
    <>
      <input ref={input} type="file" hidden multiple={multiple} accept={WORD} onChange={pick} />
      <button
        type="button"
        className={primary ? 'primary' : ''}
        disabled={disabled}
        onClick={() => input.current.click()}
      >
        {label}
      </button>
    </>
  );
}

/** Asks the server which procedures this release needs. Asks again when the services or the changes differ. */
export function useProcedures({ targets, database }) {
  const { run } = useApp();
  const [list, setList] = useState(null);
  const asked = JSON.stringify({ targets, database });
  const ask = () => run(() => api('POST', '/runbooks/check', JSON.parse(asked))).then((x) => x && setList(x));
  useEffect(() => {
    const timer = setTimeout(ask, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- "ask" only depends on what is asked
  }, [asked]);
  return { list, ask };
}

/** One needed procedure. onChanged runs after a document was added. */
export function Procedure({ need: n, onChanged }) {
  const { run, say, canEdit } = useApp();
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const upload = async (files, replaces) => {
    const form = new FormData();
    if (replaces) form.append('replaces', replaces);
    else form.append('role', n.role);
    for (const file of files) form.append('files', file);
    setBusy(true);
    const answer = await run(() => api('POST', '/documents', form));
    setBusy(false);
    if (!answer) return;
    const failed = answer.find((r) => !r.ok);
    if (failed) say(`${failed.name}: ${failed.error}`, 'bad');
    else say(`${answer[0].name} is in use now, with ${answer[0].stepCount} steps`);
    onChanged();
  };
  const steps = n.docs.flatMap((d) => d.steps);
  const tbd = n.docs.reduce((sum, d) => sum + d.tbd, 0);
  const mistakes = n.problems.filter((p) => p.level === 'stop');
  const kind = n.state === 'missing' || mistakes.length ? 'bad' : n.state === 'example' ? 'warn' : 'good';
  const word = {
    missing: 'No steps yet',
    example: 'Only the built-in example',
    ready: mistakes.length ? 'Has a mistake' : 'Steps are ready',
  }[n.state];
  const written = n.docs.find((d) => d.written);
  return (
    <div className={`need ${kind}`} role={n.state === 'missing' ? 'alert' : undefined}>
      <div className="what">
        <div>
          <b>{n.title}</b>
          {n.targets.length > 0 && <span className="muted small"> {n.targets.join(', ')}</span>}
        </div>
        <State kind={kind}>{word}</State>
      </div>
      {n.state === 'missing' && (
        <p>
          The app has no steps for this
          {n.without.length > 0 && n.without.length < n.targets.length && ` for ${n.without.join(', ')}`}, so the
          runbook would have a hole here. Upload your Word document, or write the steps now.
        </p>
      )}
      {n.state === 'example' && (
        <p>
          You have not given your own document for this
          {n.without.length > 0 && n.without.length < n.targets.length && ` for ${n.without.join(', ')}`}. Upload it, or
          check that the example fits.
        </p>
      )}
      {n.sameMistakeAs ? (
        <p>
          The same document and the same mistake as <b>{n.sameMistakeAs}</b>. One fixed file solves both.
        </p>
      ) : (
        mistakes.map((p) => (
          <p key={p.text}>
            {p.text} <b>How to fix:</b> {p.fix}
          </p>
        ))
      )}
      {steps.length > 0 && (
        <details>
          <summary className="small">
            {n.docs.map((d) => (d.only.length ? `${d.name} (only ${d.only.join(', ')})` : d.name)).join(', ')}:{' '}
            {steps.length} {steps.length === 1 ? 'step' : 'steps'}
            {tbd > 0 && `, ${tbd} with TBD`}
          </summary>
          <ol className="small">
            {steps.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ol>
          {n.docs.map((d) => (
            <Link key={d.id} className="small" to={`/documents/${d.id}`}>
              Read {d.name}
            </Link>
          ))}
        </details>
      )}
      {canEdit && (kind !== 'good' || written) && !n.sameMistakeAs && (
        <div className="row">
          <ChooseWord
            label={busy ? 'Reading' : mistakes.length ? 'Upload the fixed file' : 'Upload Word file'}
            primary={kind === 'bad'}
            disabled={busy}
            onFiles={(files) => upload(files.slice(0, 1), mistakes[0]?.docs[0].id)}
          />
          {(n.state !== 'ready' || written) && (
            <button type="button" onClick={() => setWriting(true)}>
              <PenLine size={16} aria-hidden="true" />
              {written ? 'Change the steps' : 'Write the steps here'}
            </button>
          )}
        </div>
      )}
      {writing && (
        <WriteSteps
          role={n.role}
          title={n.roleLabel}
          docId={written?.id}
          onClose={() => setWriting(false)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}

const NEW_STEP = { title: '', where: '', action: '', expected: '', ifNot: '' };

/** A window to type the steps of a procedure. The server keeps them as a Word file. */
export function WriteSteps({ role, title, docId, services = [], onClose, onSaved }) {
  const { run, message } = useApp();
  const dialog = useRef();
  const [steps, setSteps] = useState([NEW_STEP]);
  const [service, setService] = useState(''); // empty: all services
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current.showModal();
    if (docId) run(() => api('GET', `/documents/${docId}`)).then((doc) => doc?.written && setSteps(doc.written));
  }, [docId, run]);

  const change = (at, changes) => setSteps((old) => old.map((s, i) => (i === at ? { ...s, ...changes } : s)));
  const move = (at, by) =>
    setSteps((old) => {
      const next = [...old];
      [next[at], next[at + by]] = [next[at + by], next[at]];
      return next;
    });
  const isEmpty = steps.every((s) => !Object.values(s).some(Boolean));
  const close = () => {
    if (isEmpty || confirm('Close without saving these steps?')) onClose();
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const done = `Saved ${steps.length} steps for ${title}`;
    const saved = await run(
      () => api('POST', '/documents/written', { id: docId, role, steps, services: service ? [service] : [] }),
      done,
    );
    setBusy(false);
    if (!saved) return;
    onSaved();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className="picker write"
      aria-label={`Steps for ${title}`}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <h2>{title}</h2>
          <p className="muted small">
            Write what to do, one step at a time. The steps are saved as a Word file in the documents folder. Never type
            a password or a token.
            {/deployment$/.test(role) &&
              !/^(pre|post)/.test(role) &&
              ' Write UAT or PROD in the title of a deployment step, so it goes to the right part.'}
          </p>
        </div>
      </header>
      <form onSubmit={save}>
        {!docId && services.length > 0 && (
          <div className="write-for">
            <Field label="Which service are these steps for?">
              <select value={service} onChange={(e) => setService(e.target.value)}>
                <option value="">All services</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    Only {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <ol className="write-list">
          {steps.map((s, i) => (
            <li key={i} className="enter">
              <span className="place num">{i + 1}</span>
              <div className="fields two">
                <Field label="Title" wide>
                  <Speak>
                    <input
                      required
                      value={s.title}
                      placeholder="Run the database script in PROD"
                      onChange={(e) => change(i, { title: e.target.value })}
                    />
                  </Speak>
                </Field>
                <Field label="What to do" wide>
                  <Speak>
                    <textarea required value={s.action} onChange={(e) => change(i, { action: e.target.value })} />
                  </Speak>
                </Field>
                <Field label="Where (optional)">
                  <Speak>
                    <input value={s.where} onChange={(e) => change(i, { where: e.target.value })} />
                  </Speak>
                </Field>
                <Field label="What you should see (optional)">
                  <Speak>
                    <input value={s.expected} onChange={(e) => change(i, { expected: e.target.value })} />
                  </Speak>
                </Field>
                <Field label="What to do if it goes wrong (optional)" wide>
                  <Speak>
                    <input value={s.ifNot} onChange={(e) => change(i, { ifNot: e.target.value })} />
                  </Speak>
                </Field>
              </div>
              <div>
                <button type="button" className="icon" disabled={!i} title="Move up" onClick={() => move(i, -1)}>
                  <ArrowUp size={16} aria-label={`Move step ${i + 1} up`} />
                </button>
                <button
                  type="button"
                  className="icon"
                  disabled={i === steps.length - 1}
                  title="Move down"
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={16} aria-label={`Move step ${i + 1} down`} />
                </button>
                <button
                  type="button"
                  className="icon"
                  disabled={steps.length === 1}
                  title="Remove"
                  onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                >
                  <Trash2 size={16} aria-label={`Remove step ${i + 1}`} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        <footer>
          <button type="button" onClick={() => setSteps([...steps, NEW_STEP])}>
            <Plus size={16} aria-hidden="true" />
            Add a step
          </button>
          {message?.kind === 'bad' && <State kind="bad">{message.text}</State>}
          <div className="row">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              {busy ? 'Saving' : 'Save the steps'}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
