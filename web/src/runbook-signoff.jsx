// The end of a runbook: updates from the team, sign-off, closing.
import { useEffect, useState } from 'react';
import { Field, Note, Section, State, Table, fmtTime, formValues, useApp, useLoad } from './lib.jsx';
import { Speak } from './speak.jsx';

const TEAM = ['Developer', 'QA', 'Platform engineer', 'SRE', 'Release owner', 'Other'];

/** Sends a form, and empties it when the change was accepted. */
const useSend = (act) => (method, url, done) => async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  if (await act(method, url, formValues(form), done)) form.reset();
};

export function Signoff({ rb, act, closed, editable }) {
  const { status } = useApp();
  const send = useSend(act);
  return (
    <div className="stack">
      <Section
        title="Updates from the team"
        about="Developers and platform engineers write here what they checked or found."
      >
        {rb.updates.length ? (
          <ul className="updates">
            {[...rb.updates].reverse().map((u) => (
              <li key={u.id}>
                <b>{u.by}</b>{' '}
                <span className="small muted">
                  {u.role}, {fmtTime(u.at, rb.release.timeZone)}
                </span>
                <p className="prewrap">{u.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No updates yet.</p>
        )}
        {!closed && (
          <form className="stack noprint" onSubmit={send('POST', '/updates', 'Update added')}>
            <Field label="Your update">
              <Speak>
                <textarea name="text" required />
              </Speak>
            </Field>
            <div className="row">
              <select name="role" aria-label="Your role">
                {TEAM.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
              <button>Add update</button>
            </div>
          </form>
        )}
      </Section>
      <Section title="Sign-off" flush>
        <Table columns={['Role', 'Decision', 'Name', 'Comment', ...(editable ? ['Change'] : [])]}>
          {rb.signoffs.map((s) => (
            <SignoffRow
              key={s.role}
              timeZone={rb.release.timeZone}
              signoff={s}
              act={act}
              editable={editable}
              labels={status.labels.sign}
            />
          ))}
        </Table>
      </Section>
      {editable && <CloseForm rb={rb} send={send} outcomes={status.labels.outcome} />}
      {closed && <ReopenForm send={send} />}
    </div>
  );
}

function SignoffRow({ timeZone, signoff: s, act, editable, labels }) {
  const [comment, setComment] = useState('');
  const decide = async (e) => {
    if (await act('PATCH', `/signoffs/${encodeURIComponent(s.role)}`, { status: e.target.value, comment }, 'Saved'))
      setComment('');
  };
  return (
    <tr>
      <td>{s.role}</td>
      <td>
        <State id={s.status}>{s.statusLabel}</State>
      </td>
      <td>
        {s.name}
        {s.at && <div className="small muted">{fmtTime(s.at, timeZone)}</div>}
      </td>
      <td>{s.comment}</td>
      {editable && (
        <td className="noprint decide">
          <input
            aria-label={`Comment for ${s.role} sign-off`}
            placeholder="Comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <select aria-label={`${s.role} decision`} value={s.status} onChange={decide}>
            {Object.entries(labels).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </td>
      )}
    </tr>
  );
}

function CloseForm({ rb, send, outcomes }) {
  const open = useLoad(`/runbooks/${rb.id}/open-items`);
  const { reload } = open;
  useEffect(() => {
    reload();
  }, [rb.updatedAt, reload]);
  const items = open.data || [];
  return (
    <Section title="Close this runbook" className="section noprint">
      {items.length > 0 && (
        <Note kind="warn" title="Still open">
          <ul>
            {items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Note>
      )}
      <form className="stack" onSubmit={send('POST', '/close', 'Runbook closed')}>
        <div className="narrow">
          <Field label="Result">
            <select name="outcome" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {Object.entries(outcomes).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Summary: what was deployed, and any issue">
          <Speak>
            <textarea name="summary" required />
          </Speak>
        </Field>
        {items.length > 0 && (
          <Field label="Why it can close with these items open">
            <input name="reason" required />
          </Field>
        )}
        <div>
          <button className="primary">Close runbook</button>
        </div>
      </form>
    </Section>
  );
}

function ReopenForm({ send }) {
  const { canEdit } = useApp();
  if (!canEdit) return null;
  return (
    <Section className="section noprint">
      <form className="stack" onSubmit={send('POST', '/reopen', 'Runbook reopened')}>
        <Field label="Reopen this runbook: why?">
          <input name="reason" required />
        </Field>
        <div>
          <button>Reopen</button>
        </div>
      </form>
    </Section>
  );
}
