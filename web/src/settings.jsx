import { useState } from 'react';
import { Field, Loaded, Note, Page, Section, State, Table, api, fmtTime, formValues, useApp, useLoad } from './lib.jsx';
import { ServiceSettings } from './services.jsx';

export function Settings() {
  const { isAdmin, mode } = useApp();
  return (
    <Page title="Settings">
      {!isAdmin && <Note>You can look at the settings. Changing them needs the level Administrator.</Note>}
      <Connections />
      <Defaults />
      <ServiceSettings />
      {isAdmin && mode === 'ldap' && <People />}
    </Page>
  );
}

function Connections() {
  const { status, isAdmin, run } = useApp();
  const { storage } = status;
  const [tested, setTested] = useState({});
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    const answer = await run(() => api('POST', '/connections'));
    setBusy(false);
    if (answer) setTested(answer);
  };
  const source = (name, ready, address, result) => (
    <tr key={name}>
      <th scope="row">{name}</th>
      <td>
        <State kind={!ready ? 'warn' : result ? (result.ok ? 'good' : 'bad') : 'good'}>
          {!ready ? 'Not set up' : result ? (result.ok ? 'Works' : 'Does not work') : 'Set up'}
        </State>
      </td>
      <td className="break">
        {ready
          ? result?.text || address
          : 'Add the address and token to the .env file and restart. Until then, paste the curl answer.'}
      </td>
    </tr>
  );
  return (
    <Section
      title="Connections"
      about="The addresses and tokens come from the .env file. After you change it, restart the app."
      actions={
        isAdmin && (
          <button disabled={busy} onClick={test}>
            {busy ? 'Testing' : 'Test the connections'}
          </button>
        )
      }
      flush
    >
      <Table columns={['Name', 'State', 'About']}>
        {source('Jira', status.jira, status.jiraAddress, tested.jira)}
        {source('Confluence', status.confluence, status.confluenceAddress, tested.confluence)}
        <tr>
          <th scope="row">Storage</th>
          <td>
            <State kind={storage.mode === 'postgres-offline' ? 'warn' : 'good'}>
              {{ local: 'Local files', postgres: 'Postgres', 'postgres-offline': 'Postgres is offline' }[storage.mode]}
            </State>
          </td>
          <td className="muted">
            {storage.mode === 'local'
              ? 'Set DATABASE_URL in the .env file to use Postgres.'
              : `A local copy is always kept. ${storage.waiting} changes are waiting to be sent.`}
          </td>
        </tr>
      </Table>
    </Section>
  );
}

function Defaults() {
  const { run, isAdmin } = useApp();
  const state = useLoad('/settings');
  const save = async (e) => {
    e.preventDefault();
    const values = formValues(e.currentTarget);
    const saved = await run(
      () => api('PUT', '/settings', { ...values, signoffs: values.signoffs.split('\n') }),
      'Settings saved',
    );
    if (saved) state.set(saved);
  };
  return (
    <Loaded state={state}>
      {(s) => (
        <Section title="Used in every runbook">
          <form onSubmit={save}>
            <fieldset className="stack" disabled={!isAdmin}>
              <div className="fields">
                <Field label="OpenShift namespace" hint="Fills <NAMESPACE> in commands">
                  <input name="namespace" defaultValue={s.namespace} />
                </Field>
                <Field label="Usual backout owner">
                  <input name="backoutOwner" defaultValue={s.backoutOwner} />
                </Field>
                <Field label="Process owner">
                  <input name="processOwner" defaultValue={s.processOwner} />
                </Field>
                <Field label="Communication channel">
                  <input name="commsChannel" defaultValue={s.commsChannel} />
                </Field>
                <Field label="Deployment order">
                  <select name="deployOrder" defaultValue={s.deployOrder}>
                    <option value="services-first">Services, then RHDH</option>
                    <option value="rhdh-first">RHDH, then services</option>
                  </select>
                </Field>
                <Field label="Sign-offs needed, one on each line" wide>
                  <textarea name="signoffs" rows={4} defaultValue={s.signoffs.join('\n')} />
                </Field>
              </div>
              {isAdmin && (
                <div>
                  <button className="primary">Save settings</button>
                </div>
              )}
            </fieldset>
          </form>
        </Section>
      )}
    </Loaded>
  );
}

function People() {
  const { run, user } = useApp();
  const state = useLoad('/people');
  const setLevel = async (person, role) => {
    const saved = await run(
      () => api('PATCH', `/people/${encodeURIComponent(person.username)}`, { role }),
      `Saved. ${person.name} has to sign in again.`,
    );
    if (saved) state.set(saved);
  };
  return (
    <Loaded state={state}>
      {(people) => (
        <Section
          title="People"
          about="Everybody who has signed in. A level set here is kept until you give it back to the directory groups."
          flush
        >
          <Table columns={['Name', 'SOE ID', 'E-mail', 'Last sign-in', 'Level now', 'Set by']}>
            {people.map((p) => (
              <tr key={p.username}>
                <td>{p.name}</td>
                <td className="mono">{p.username}</td>
                <td>{p.email}</td>
                <td className="nowrap">{fmtTime(p.lastSignIn)}</td>
                <td>{p.roleLabel}</td>
                <td>
                  {p.fixed ? (
                    'The .env file'
                  ) : p.username === user.username ? (
                    'You cannot change your own'
                  ) : (
                    <select
                      aria-label={`Level of ${p.name}`}
                      value={p.roleByHand || ''}
                      onChange={(e) => setLevel(p, e.target.value)}
                    >
                      <option value="">Directory groups</option>
                      <option value="reader">By hand: Reader</option>
                      <option value="editor">By hand: Editor</option>
                      <option value="admin">By hand: Administrator</option>
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
    </Loaded>
  );
}
