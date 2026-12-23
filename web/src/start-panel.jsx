// The top of the overview: do the deployment here, or take the runbook along as a file and come back.
import { FileDown, MonitorPlay } from 'lucide-react';
import { fmtTime, go } from './lib.jsx';
import { followUrl, itemsOf } from './follow.jsx';

export function Downloads({ rb, onDownload }) {
  const at = `/api/runbooks/${rb.id}/export`;
  return (
    <>
      <a className="btn" href={`${at}.docx`} onClick={onDownload}>
        Word
      </a>
      <a className="btn" href={`${at}.html?print`} target="_blank" rel="noreferrer" onClick={onDownload}>
        PDF
      </a>
      <a className="btn" href={`${at}.html`} onClick={onDownload}>
        HTML
      </a>
    </>
  );
}

const toRecord = () => document.getElementById('record')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export function StartPanel({ rb, reload }) {
  const items = itemsOf(rb);
  const next = items.find((i) => i.isOpen);
  const started = items.some((i) => !i.isOpen);
  const { downloaded: file } = rb;
  return (
    <>
      {rb.needsRecord && (
        <section className="reminder enter" role="status">
          <div>
            <h2>Back from the deployment? Please record the results.</h2>
            <p>
              {file.by} downloaded the {file.format} file, {fmtTime(file.at, rb.release.timeZone)}. If all went well,
              one click below records everything. The part and step numbers here are the same as in the file.
            </p>
          </div>
          <button className="primary" onClick={toRecord}>
            Record the results
          </button>
        </section>
      )}
      <div className="ways">
        <section className="way main">
          <MonitorPlay size={30} aria-hidden="true" />
          <h2>Do it here, step by step</h2>
          <p>
            One step at a time on the screen. You click the result of each step, and the record is finished when you
            are.
          </p>
          <button className="primary big" onClick={() => go(followUrl(rb.id))}>
            {next ? (started ? 'Continue' : 'Start') : 'Sign off and close'}
          </button>
          {next && <p className="small muted">Next: {next.step ? next.label : `result of ${next.phase.title}`}</p>}
        </section>
        <section className="way">
          <FileDown size={30} aria-hidden="true" />
          <h2>Take the runbook with you</h2>
          <p>
            The complete runbook as one file, also to print. When you are done, come back here to record the results.
            The file has a link that brings you back.
          </p>
          <div className="row">
            <Downloads rb={rb} onDownload={() => setTimeout(reload, 1500)} />
          </div>
        </section>
      </div>
    </>
  );
}

const PARTS = [
  ['before', 'Before the window'],
  ['during', 'Change window'],
  ['after', 'After the deployment'],
];
/** The way of the release as one line: how far each part is. A click opens the first part that is not finished. */
export function Journey({ rb, open }) {
  const signed = rb.signoffs.filter((s) => s.status !== 'pending').length;
  const parts = PARTS.map(([when, label]) => {
    const phases = rb.phases.filter((p) => p.when === when);
    const steps = phases.flatMap((p) => p.steps);
    const isOpen = (s) => !['done', 'skipped', 'na'].includes(s.status);
    return {
      label,
      total: steps.length,
      done: steps.filter((s) => !isOpen(s)).length,
      failed: steps.some((s) => s.status === 'failed'),
      to: (phases.find((p) => p.steps.some(isOpen)) || phases[0])?.id,
    };
  }).filter((p) => p.total);
  parts.push({
    label: 'Sign off and close',
    total: rb.signoffs.length + 1,
    done: signed + (rb.closure ? 1 : 0),
    to: 'signoff',
  });
  const now = parts.findIndex((p) => p.done < p.total);
  return (
    <ol className="journey noprint" aria-label="Progress of the release">
      {parts.map((p, i) => (
        <li key={p.label} className={p.failed ? 'failed' : p.done === p.total ? 'done' : i === now ? 'now' : ''}>
          <button onClick={() => open(p.to)}>
            <span>
              {p.label}
              <small className="num">
                {p.done}/{p.total}
              </small>
            </span>
            <span className="meter" aria-hidden="true">
              <i style={{ transform: `scaleX(${p.total ? p.done / p.total : 0})` }} />
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
