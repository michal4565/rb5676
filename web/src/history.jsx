import { useState } from 'react';
import {
  Empty,
  Field,
  Link,
  Loaded,
  Page,
  Section,
  State,
  Table,
  api,
  fmtDate,
  formValues,
  useApp,
  useLoad,
} from './lib.jsx';

const RESULTS = ['success', 'issues', 'failed', 'rolled-back'];

function AddEarlier({ onAdded }) {
  const { status, run } = useApp();
  const services = useLoad('/catalog');
  const save = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await run(() => api('POST', '/history', formValues(form)), 'Saved')) {
      form.reset();
      onAdded();
    }
  };
  return (
    <Section
      title="Add an earlier deployment"
      about="Add the build that runs in PROD today for each service. A new runbook then knows what to roll back to."
    >
      <form onSubmit={save} className="stack">
        <div className="fields">
          <Field label="Service">
            <select name="targetId" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {(services.data || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Environment">
            <select name="env" defaultValue="PROD">
              {status.envs.map((env) => (
                <option key={env}>{env}</option>
              ))}
            </select>
          </Field>
          <Field label="Build number">
            <input name="build" required />
          </Field>
          <Field label="Date">
            <input type="date" name="date" required />
          </Field>
          <Field label="Result">
            <select name="status">
              {RESULTS.map((id) => (
                <option key={id} value={id}>
                  {status.labels.deploy[id]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Change number">
            <input name="changeNumber" placeholder="CHG0012345" />
          </Field>
          <Field label="Issues or notes" wide>
            <input name="note" />
          </Field>
        </div>
        <div>
          <button className="primary">Save</button>
        </div>
      </form>
    </Section>
  );
}

export function History() {
  const { canEdit } = useApp();
  const state = useLoad('/history');
  const [service, setService] = useState('');
  const [adding, setAdding] = useState(false);
  return (
    <Page
      title="Deployment history"
      about="Filled in by the runbooks. It gives each new runbook its last good build."
      actions={
        canEdit && (
          <button onClick={() => setAdding(!adding)}>{adding ? 'Close the form' : 'Add an earlier deployment'}</button>
        )
      }
    >
      {adding && <AddEarlier onAdded={state.reload} />}
      <Loaded state={state}>
        {(all) => {
          if (!all.length)
            return (
              <Section>
                <Empty title="Nothing recorded yet">
                  <p className="muted">Results appear here when a deployment is recorded in a runbook.</p>
                </Empty>
              </Section>
            );
          const names = [...new Map(all.map((h) => [h.targetId, h.name]))];
          return (
            <Section flush>
              <div className="toolbar">
                <select aria-label="Service" value={service} onChange={(e) => setService(e.target.value)}>
                  <option value="">All services</option>
                  {names.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <Table columns={['Date', 'Service', 'Environment', 'Build', 'Result', 'Change', 'Runbook', 'Notes']}>
                {all
                  .filter((h) => !service || h.targetId === service)
                  .map((h) => (
                    <tr key={h.id}>
                      <td className="nowrap">{fmtDate(h.at)}</td>
                      <td>{h.name}</td>
                      <td>{h.env}</td>
                      <td className="mono">{h.build}</td>
                      <td>
                        <State id={h.status}>{h.statusLabel}</State>
                      </td>
                      <td className="mono">{h.changeNumber}</td>
                      <td>
                        {h.runbookId ? <Link to={`/runbooks/${h.runbookId}`}>{h.number}</Link> : `Added by ${h.by}`}
                      </td>
                      <td>{h.note}</td>
                    </tr>
                  ))}
              </Table>
            </Section>
          );
        }}
      </Loaded>
    </Page>
  );
}
