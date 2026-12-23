// One runbook: the header with the facts, the list of phases, and the chosen part.
import { ChevronRight } from 'lucide-react';
import {
  Link,
  Loaded,
  Note,
  Section,
  State,
  StepIcon,
  Ticket,
  Progress,
  api,
  fmtDate,
  fmtTime,
  fmtWindow,
  go,
  useApp,
  useLoad,
  useUrl,
} from './lib.jsx';
import { Follow, followUrl } from './follow.jsx';
import { Downloads, Journey } from './start-panel.jsx';
import { Overview } from './runbook-overview.jsx';
import { HEADINGS, MarkAllDone } from './quick-finish.jsx';
import { FINISHED, Phase } from './runbook-steps.jsx';
import { Signoff } from './runbook-signoff.jsx';

export function Runbook({ id }) {
  const { run, canEdit } = useApp();
  const state = useLoad(`/runbooks/${id}`, 10000);
  const address = useUrl().searchParams;
  const part = address.get('part') || 'overview';
  const wanted = address.get('step');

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
            return <Phase key={phase.id} phase={phase} next={next} open={open} wanted={wanted} {...shared} />;
          }
          if (part === 'signoff') return <Signoff {...shared} />;
          if (part === 'activity') return <Activity rb={rb} />;
          return <Overview {...shared} open={open} reload={state.reload} />;
        };

        if (part === 'follow') return <Follow {...shared} wanted={wanted} />;
        return (
          <>
            <RunbookHeader {...shared} open={open} isOverview={part === 'overview'} />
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
            <div className="runbook">
              <Phases rb={rb} part={phase ? phase.id : part} open={open} />
              <div>{chosen()}</div>
            </div>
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

function RunbookHeader({ rb, act, closed, editable, open, isOverview }) {
  const { status } = useApp();
  const r = rb.release;
  const showDownloads = !isOverview || !editable; // the overview has its own panel for them
  return (
    <header className="runbook-head">
      <div className="title">
        <div>
          <p className="small muted">
            {rb.number}
            {r.jiraKey && ' | '}
            <Ticket id={r.jiraKey} />
          </p>
          <h1>{r.title}</h1>
        </div>
        <div className="row noprint">
          {editable && (
            <Link className="btn" to={`/runbooks/${rb.id}/edit`}>
              Edit release
            </Link>
          )}
          {editable && showDownloads && (
            <Link className="btn primary" to={followUrl(rb.id)}>
              Step by step
            </Link>
          )}
          {showDownloads && <Downloads rb={rb} />}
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
        <Fact label="Change window">{fmtWindow(r) || fmtDate(r.dates.prod)}</Fact>
        <Fact label="Main deployer">{r.deployer}</Fact>
        <Fact label="Secondary deployer">{r.secondDeployer}</Fact>
        <Fact label="Progress">
          <Progress {...rb.progress} />
        </Fact>
      </dl>
      <Journey rb={rb} open={open} />
      {editable && !isOverview && <MarkAllDone rb={rb} act={act} />}
    </header>
  );
}

function statusOf(steps) {
  if (steps.some((s) => s.status === 'failed')) return 'failed';
  if (steps.every((s) => FINISHED.includes(s.status))) return 'done';
  return steps.some((s) => s.status !== 'todo') ? 'doing' : 'todo';
}

/** Only the headings. A heading opens when somebody clicks it, or when one of its parts is on the screen. */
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
      {HEADINGS.map(([label, belongs]) => {
        const phases = rb.phases.filter(belongs);
        if (!phases.length) return null;
        const icon = <StepIcon status={statusOf(phases.flatMap((p) => p.steps))} />;
        if (phases.length === 1)
          return (
            <ol className="heading" key={label}>
              {item(phases[0].id, label, icon)}
            </ol>
          );
        const isHere = phases.some((p) => p.id === part);
        return (
          <details key={`${label} ${isHere}`} open={isHere}>
            <summary>
              {icon}
              <span>{label}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </summary>
            <ol>{phases.map((p) => item(p.id, `${p.number}. ${p.title}`, <StepIcon status={statusOf(p.steps)} />))}</ol>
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
            <td className="nowrap">{fmtTime(l.at, rb.release.timeZone)}</td>
            <td>{l.by}</td>
            <td>{l.text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Section>
);
