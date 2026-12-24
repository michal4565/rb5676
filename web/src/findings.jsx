// What the app understood from the release ticket (RFP) and the Jira IDs in it. A person can check it at a glance.
import { Plus } from 'lucide-react';
import { Ticket, Section, State, Table } from './lib.jsx';

const QUESTIONS = [
  ['config', 'Configuration change'],
  ['secret', 'Secret change'],
  ['database', 'Database change'],
  ['restart', 'Restart'],
];
const NEEDS = { config: 'Configuration', secret: 'Secret', database: 'Database', restart: 'Restart' };

function Answer({ answer: a, isWholeRelease, count }) {
  if (a.value === 'unknown') return <State kind="none">Not mentioned</State>;
  if (a.value === 'no') return <State kind="good">No</State>;
  const isAll = count > 1 && a.services.length === count;
  const where = isAll ? 'all of them' : a.services.join(', ');
  if (where) return <State kind="warn">{`${a.value === 'check' ? 'Please check' : 'Yes'}: ${where}`}</State>;
  return <State kind="warn">{isWholeRelease ? 'Yes' : 'Yes, but it does not say for which service'}</State>;
}

/** The lines that led to an answer. */
const Because = ({ list }) =>
  list.length > 0 && (
    <details>
      <summary className="small">Why</summary>
      <ul className="small">
        {list.map((e, i) => (
          <li key={i}>
            <b>{e.from}</b>: {e.text}
          </li>
        ))}
      </ul>
    </details>
  );

export function Findings({ findings: f, chosen, onAdd }) {
  const read = f.tickets.filter((t) => t.isRead).length;
  const offered = f.suggestions.filter((s) => !chosen.includes(s.id));
  return (
    <Section
      title="What the release ticket says"
      about={
        <>
          <Ticket id={f.key} />: {f.title}. The app opened {read} of the {f.tickets.length} Jira IDs in it.
        </>
      }
    >
      <dl className="says">
        <div>
          <dt>Deployed</dt>
          <dd>
            {f.services.length ? (
              <ul>
                {f.services.map((s) => (
                  <li key={s.id}>
                    <b>{s.name}</b> <span className="small muted">{s.why}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <State kind="bad">No service was found. Choose it below.</State>
            )}
          </dd>
        </div>
        {QUESTIONS.map(([topic, label]) => (
          <div key={topic}>
            <dt>{label}</dt>
            <dd>
              <Answer answer={f.answers[topic]} count={f.services.length} isWholeRelease={topic === 'database'} />
              <Because list={f.answers[topic].evidence} />
            </dd>
          </div>
        ))}
        <div>
          <dt>Downtime</dt>
          <dd>
            <State kind={f.downtime ? 'warn' : 'good'}>{f.downtime ? 'Yes' : 'No'}</State>
          </dd>
        </div>
      </dl>
      {f.tickets.length > 0 && (
        <details>
          <summary>The Jira IDs, one by one</summary>
          <Table columns={['Jira ID', 'What it is', 'Service', 'Needs']}>
            {f.tickets.map((t) => (
              <tr key={t.key}>
                <td className="nowrap">
                  <Ticket id={t.key} />
                </td>
                <td>
                  {t.title} {!t.isRead && <State kind="warn">Could not be opened</State>}
                </td>
                <td>{t.services.join(', ') || <State kind="warn">Not clear</State>}</td>
                <td>{t.needs.map((n) => NEEDS[n]).join(', ') || <span className="muted">Nothing extra</span>}</td>
              </tr>
            ))}
          </Table>
        </details>
      )}
      {offered.length > 0 && (
        <div className="offered">
          <p>
            <b>Only on the Confluence page.</b> The release ticket does not name these, so they were not added.
          </p>
          <div className="row">
            {offered.map((s) => (
              <button key={s.id} type="button" className="chip" title={s.why} onClick={() => onAdd(s.id)}>
                <Plus size={14} aria-hidden="true" /> {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}
