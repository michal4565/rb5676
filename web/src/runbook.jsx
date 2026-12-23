// One runbook: the header with the facts, the list of phases, and the chosen part.
import { useEffect, useState } from 'react';
import {
  Link,
  Loaded,
  Note,
  Section,
  State,
  StepIcon,
  api,
  fmtDate,
  fmtTime,
  go,
  useApp,
  useLoad,
  useUrl,
} from './lib.jsx';
import { Overview } from './runbook-overview.jsx';
import { FINISHED, Phase } from './runbook-steps.jsx';
import { Signoff } from './runbook-signoff.jsx';

const GROUPS = [
  ['before', 'Before the window'],
  ['during', 'Change window'],
  ['after', 'After the deployment'],
  ['if-needed', 'Only if needed'],
];

export function Runbook({ id }) {
  const { run, canEdit } = useApp();
  const state = useLoad(`/runbooks/${id}`, 10000);
  const part = useUrl().searchParams.get('part') || 'overview';
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return undefined;
    const timer = setTimeout(() => {
      print();
      setPrinting(false);
    }, 400); // give the pictures a moment to appear
    return () => clearTimeout(timer);
  }, [printing]);

  /** Sends a change and shows the new state at once. */
  const act = async (method, url, body, done) => {
    const next = await run(() => api(method, `/runbooks/${id}${url}`, body), done);
    if (next) state.set(next);
    return next;
  };
  const open = (name) => go(`/runbooks/${id}${name === 'overview' ? '' : `?part=${encodeURIComponent(name)}`}`);

  return (
    <Loaded state={state}>
      {(rb) => {
        const closed = !!rb.closure;
        const shared = { rb, act, closed, editable: canEdit && !closed };
        const phase = rb.phases.find((p) => p.id === part);
        const next = phase && rb.phases[rb.phases.indexOf(phase) + 1];

        const chosen = () => {
          if (phase) {
            return (
              <div className="stack">
                <Phase key={phase.id} phase={phase} {...shared} />
                {next && (
                  <div className="noprint">
                    <button onClick={() => open(next.id)}>Next: {next.title}</button>
                  </div>
                )}
              </div>
            );
          }
          if (part === 'signoff') return <Signoff {...shared} />;
          if (part === 'activity') return <Activity rb={rb} />;
          return <Overview {...shared} open={open} />;
        };

        return (
          <>
            <RunbookHeader {...shared} onPrint={() => setPrinting(true)} />
            {shared.editable && rb.newerDocs.length > 0 && (
              <Note kind="warn" title="Newer procedures are available">
                {rb.newerDocs.join(', ')} changed after this runbook was built. Finished steps stay finished.{' '}
                <button
                  onClick={() => act('PUT', '/release', rb.release, 'The runbook now uses the newest procedures')}
                >
                  Use the new text
                </button>
              </Note>
            )}
            {printing ? (
              <div className="stack">
                <Overview {...shared} open={open} />
                {rb.phases.map((p) => (
                  <Phase key={p.id} phase={p} {...shared} print />
                ))}
                <Signoff {...shared} />
                <Activity rb={rb} />
              </div>
            ) : (
              <div className="runbook">
                <Phases rb={rb} part={phase ? phase.id : part} open={open} />
                <div>{chosen()}</div>
              </div>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

const Fact = ({ label, children }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children || <span className="muted">Not set</span>}</dd>
  </div>
);

function RunbookHeader({ rb, act, closed, editable, onPrint }) {
  const { status } = useApp();
  const r = rb.release;
  const { done, total } = rb.progress;
  return (
    <header className="runbook-head">
      <div className="title">
        <div>
          <p className="small muted">{[rb.number, r.jiraKey].filter(Boolean).join(' | ')}</p>
          <h1>{r.title}</h1>
        </div>
        <div className="row noprint">
          {editable && (
            <Link className="btn" to={`/runbooks/${rb.id}/edit`}>
              Edit release
            </Link>
          )}
          <a className="btn" href={`/api/runbooks/${rb.id}/export.docx`}>
            Download Word
          </a>
          <button onClick={onPrint}>Print or PDF</button>
        </div>
      </div>
      <dl className="facts">
        <Fact label="Status">
          {editable ? (
            <select
              aria-label="Runbook status"
              value={rb.status}
              onChange={(e) => act('PATCH', '', { status: e.target.value })}
            >
              {['preparing', 'deploying', 'waiting'].map((id) => (
                <option key={id} value={id}>
                  {status.labels.runbook[id]}
                </option>
              ))}
            </select>
          ) : (
            <State id={closed ? rb.closure.outcome : rb.status}>
              {closed ? `Closed, ${rb.closure.outcomeLabel}` : rb.statusLabel}
            </State>
          )}
        </Fact>
        <Fact label="Change number">{r.changeNumber && <span className="mono">{r.changeNumber}</span>}</Fact>
        <Fact label="Change window">
          {r.windowStart ? `${fmtTime(r.windowStart)} to ${fmtTime(r.windowEnd)}` : fmtDate(r.dates.prod)}
        </Fact>
        <Fact label="Deployer">{r.deployer}</Fact>
        <Fact label="Backout owner">{r.backoutOwner}</Fact>
        <Fact label="Steps finished">
          <progress value={done} max={total || 1} aria-hidden="true" />{' '}
          <span className="num">
            {done} of {total}
          </span>
        </Fact>
      </dl>
    </header>
  );
}

function phaseStatus(phase) {
  if (phase.steps.some((s) => s.status === 'failed')) return 'failed';
  if (phase.steps.every((s) => FINISHED.includes(s.status))) return 'done';
  return phase.steps.some((s) => s.status !== 'todo') ? 'doing' : 'todo';
}

function Phases({ rb, part, open }) {
  const item = (id, label, extra) => (
    <li key={id}>
      <button aria-current={part === id ? 'true' : undefined} onClick={() => open(id)}>
        {extra}
        <span>{label}</span>
      </button>
    </li>
  );
  return (
    <nav className="phases noprint" aria-label="Parts of the runbook">
      <ol>{item('overview', 'Overview')}</ol>
      {GROUPS.map(([when, label]) => {
        const phases = rb.phases.filter((p) => p.when === when);
        if (!phases.length) return null;
        return (
          <details key={when} open>
            <summary>
              {label}
              <small className="num">
                {phases.filter((p) => phaseStatus(p) === 'done').length}/{phases.length}
              </small>
            </summary>
            <ol>
              {phases.map((p) => {
                const finished = p.steps.filter((s) => FINISHED.includes(s.status)).length;
                return (
                  <li key={p.id}>
                    <button aria-current={part === p.id ? 'true' : undefined} onClick={() => open(p.id)}>
                      <StepIcon status={phaseStatus(p)} />
                      <span>{p.title}</span>
                      <small className="num" aria-label={`${finished} of ${p.steps.length} finished`}>
                        {finished}/{p.steps.length}
                      </small>
                    </button>
                  </li>
                );
              })}
            </ol>
          </details>
        );
      })}
      <div>
        <h2>Finish</h2>
        <ol>
          {item('signoff', 'Updates, sign-off, closing')}
          {item('activity', 'Activity record')}
        </ol>
      </div>
    </nav>
  );
}

const Activity = ({ rb }) => (
  <Section title="Activity record" flush>
    <table>
      <thead>
        <tr>
          <th>Time</th>
          <th>Who</th>
          <th>What</th>
        </tr>
      </thead>
      <tbody>
        {[...rb.log].reverse().map((l, i) => (
          <tr key={i}>
            <td className="nowrap">{fmtTime(l.at)}</td>
            <td>{l.by}</td>
            <td>{l.text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Section>
);
