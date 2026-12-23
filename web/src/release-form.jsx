// Making a release: read it from Jira and Confluence, check it, build the runbook.
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { Field, Link, Loaded, Note, Page, Section, Table, api, go, useApp, useLoad } from './lib.jsx';

const NO_SOURCE = { jiraKey: '', confluenceUrl: '', query: '', endText: '', jiraText: '', confluenceText: '' };
const EMPTY_RELEASE = {
  title: '',
  type: 'planned',
  jiraKey: '',
  changeNumber: '',
  dates: {},
  branch: '',
  downtime: false,
  clusters: [],
  overview: '',
  validation: [],
  database: { needed: false, notes: '', rollback: '', evidence: [] },
  targets: [],
  items: [],
  regression: [],
  facts: [],
  sources: {},
};
const NO_FLAGS = { config: false, secret: false, restart: false };
const VARIABLE_TYPES = {
  A: 'A: new, not sensitive',
  B: 'B: new, sensitive',
  C: 'C: changed value',
  D: 'D: renamed or merged',
  E: 'E: removed',
};
const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

// The form is kept while the browser tab is open, so nothing is lost by looking at another page.
const DRAFT = 'runbook-new-release';
const readDraft = () => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT)) || {};
  } catch {
    return {};
  }
};

export function NewRelease() {
  const { status, run, canEdit } = useApp();
  const [kept] = useState(readDraft);
  const [source, setSource] = useState(kept.source || NO_SOURCE);
  const [found, setFound] = useState(kept.found || null);
  const [release, setRelease] = useState(kept.release || null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify({ source, found, release }));
    } catch {
      /* too large to keep */
    }
  }, [source, found, release]);

  const input = (key, rest) => (
    <input value={source[key]} onChange={(e) => setSource({ ...source, [key]: e.target.value })} {...rest} />
  );
  const area = (key) => (
    <textarea value={source[key]} onChange={(e) => setSource({ ...source, [key]: e.target.value })} />
  );
  const read = async (sectionId = '') => {
    setBusy(true);
    const answer = await run(() => api('POST', '/import', { ...source, sectionId }));
    setBusy(false);
    if (answer) {
      setFound(answer);
      setRelease(answer.draft);
    }
  };
  const startAgain = () => {
    setFound(null);
    setRelease(null);
    setSource(NO_SOURCE);
  };
  const create = async () => {
    const rb = await run(() => api('POST', '/runbooks', release), 'Runbook created');
    if (!rb) return;
    sessionStorage.removeItem(DRAFT);
    go(`/runbooks/${rb.id}`);
  };

  if (!canEdit)
    return (
      <Page title="New release">
        <Note>Your access level is Reader. Making a runbook needs the level Editor.</Note>
      </Page>
    );
  const mustPaste = !status.jira || !status.confluence || source.jiraText || source.confluenceText;
  return (
    <Page
      title="New release"
      back={<Link to="/">Releases</Link>}
      actions={(found || release) && <button onClick={startAgain}>Start again</button>}
    >
      <Section title="Where the release is described">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            read();
          }}
        >
          <div className="fields">
            <Field label="Release ticket in Jira (RFP)">{input('jiraKey', { placeholder: 'ABC-12345' })}</Field>
            <Field label="Confluence page, link or number">
              {input('confluenceUrl', { placeholder: 'https://.../viewpage.action?pageId=123' })}
            </Field>
            <Field label="Text to look for on the page" hint="A title or a date, such as December 29">
              {input('query')}
            </Field>
            <Field label="Stop at this text (optional)" hint="Only needed when the text above is not a title">
              {input('endText')}
            </Field>
          </div>
          <details open={!!mustPaste}>
            <summary>Paste the curl answers instead</summary>
            <div className="fields two">
              <Field label="Jira answer (JSON)" hint="Several tickets can be pasted, one after another">
                {area('jiraText')}
              </Field>
              <Field
                label="Confluence answer (JSON or HTML)"
                hint="From /rest/api/content/PAGE_ID?expand=body.storage,version"
              >
                {area('confluenceText')}
              </Field>
            </div>
          </details>
          <div className="row">
            <button className="primary" disabled={busy}>
              {busy ? 'Reading' : 'Read the release'}
            </button>
            {!release && (
              <button type="button" className="plain" onClick={() => setRelease(EMPTY_RELEASE)}>
                Fill it in by hand
              </button>
            )}
          </div>
        </form>
      </Section>

      {found?.errors.map((e) => (
        <Note key={e.source + e.message} kind="bad" title={e.source} role="alert">
          {e.message}
        </Note>
      ))}
      {found?.sections.length > 0 && (
        <Section>
          <Field label="Part of the Confluence page">
            <select value={found.sectionId ?? ''} onChange={(e) => read(e.target.value)}>
              <option value="" disabled>
                Choose a part
              </option>
              {found.sectionId === 'text' && <option value="text">Text found: {source.query}</option>}
              {found.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </Field>
          {found.sectionText && (
            <details>
              <summary>Show the text that was read</summary>
              <p className="small prewrap">{found.sectionText}</p>
            </details>
          )}
        </Section>
      )}
      {found?.warnings.length > 0 && (
        <Note kind="warn" title="Please check">
          <ul>
            {found.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Note>
      )}
      {release && <ReleaseForm release={release} setRelease={setRelease} label="Build the runbook" onSave={create} />}
    </Page>
  );
}

export function EditRelease({ id }) {
  const state = useLoad(`/runbooks/${id}`);
  return <Loaded state={state}>{(rb) => <EditForm rb={rb} />}</Loaded>;
}

function EditForm({ rb }) {
  const { run } = useApp();
  const [release, setRelease] = useState({ ...EMPTY_RELEASE, ...rb.release });
  const save = async () => {
    if (await run(() => api('PUT', `/runbooks/${rb.id}/release`, release), 'Runbook rebuilt')) go(`/runbooks/${rb.id}`);
  };
  return (
    <Page
      title="Edit release"
      back={<Link to={`/runbooks/${rb.id}`}>{rb.release.title}</Link>}
      about="Saving rebuilds the steps from the current procedures. Finished steps stay finished."
    >
      <ReleaseForm release={release} setRelease={setRelease} label="Save and rebuild" onSave={save} />
    </Page>
  );
}

function ReleaseForm({ release: r, setRelease, onSave, label }) {
  const services = useLoad('/catalog');
  const [busy, setBusy] = useState(false);
  const set = (changes) => setRelease({ ...r, ...changes });
  const text = (key, rest) => <input value={r[key] || ''} onChange={(e) => set({ [key]: e.target.value })} {...rest} />;
  const date = (key) => (
    <input
      type="date"
      value={r.dates[key] || ''}
      onChange={(e) => set({ dates: { ...r.dates, [key]: e.target.value } })}
    />
  );
  const setDatabase = (changes) => set({ database: { ...r.database, ...changes } });

  const setTarget = (index, target) => set({ targets: r.targets.map((t, i) => (i === index ? target : t)) });
  const removeTarget = (index) => set({ targets: r.targets.filter((_, i) => i !== index) });
  const moveTarget = (index, by) => {
    const targets = [...r.targets];
    [targets[index], targets[index + by]] = [targets[index + by], targets[index]];
    set({ targets });
  };
  const addTarget = (id) => {
    const { name, kind } = services.data.find((c) => c.id === id);
    const target = {
      id,
      name,
      kind,
      build: '',
      branch: r.branch || 'main',
      prs: [],
      jiras: [],
      flags: NO_FLAGS,
      evidence: [],
      variables: [],
      plugins: [],
      notes: '',
    };
    // Services go before RHDH, because that is the deployment order.
    const firstRhdh = r.targets.findIndex((t) => t.kind === 'rhdh');
    const at = kind === 'service' && firstRhdh >= 0 ? firstRhdh : r.targets.length;
    set({ targets: r.targets.toSpliced(at, 0, target) });
  };
  const notUsed = (services.data || []).filter((c) => !r.targets.some((t) => t.id === c.id));
  const save = async () => {
    setBusy(true);
    await onSave();
    setBusy(false);
  };

  return (
    <>
      <Section title="Release details">
        <div className="fields">
          <Field label="Release name" wide>
            {text('title', { required: true })}
          </Field>
          <Field label="Type">
            <select value={r.type} onChange={(e) => set({ type: e.target.value })}>
              <option value="planned">Planned release</option>
              <option value="maintenance">Maintenance (package upgrades)</option>
              <option value="hotfix">Hotfix</option>
            </select>
          </Field>
          <Field label="Release ticket">{text('jiraKey')}</Field>
          <Field label="Change number">{text('changeNumber', { placeholder: 'CHG0012345' })}</Field>
          <Field label="Release branch">{text('branch')}</Field>
          <Field label="Deployer">{text('deployer')}</Field>
          <Field label="Backout owner">{text('backoutOwner')}</Field>
          <Field label="Communication channel">{text('commsChannel')}</Field>
          <Field label="UAT date">{date('uat')}</Field>
          <Field label="PROD date">{date('prod')}</Field>
          <Field label="Change window start">{text('windowStart', { type: 'datetime-local' })}</Field>
          <Field label="Change window end">{text('windowEnd', { type: 'datetime-local' })}</Field>
          {r.clusters.map((c, i) => (
            <Field key={i} label={`${c.env} cluster`}>
              <input
                value={c.value}
                onChange={(e) =>
                  set({ clusters: r.clusters.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })
                }
              />
            </Field>
          ))}
          <Field label="Overview" wide>
            <textarea value={r.overview || ''} onChange={(e) => set({ overview: e.target.value })} />
          </Field>
          <Field
            label="Checks after the deployment, one on each line"
            hint="These are added to the post-deployment steps"
            wide
          >
            <textarea
              value={r.validation.join('\n')}
              onChange={(e) => set({ validation: e.target.value.split('\n') })}
            />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={r.downtime} onChange={(e) => set({ downtime: e.target.checked })} />
          Users will notice downtime
        </label>
      </Section>

      <Section title="What is deployed" about="In this order. Tick what has to change and list the names.">
        {!r.targets.length && <Note kind="warn">Nothing is selected yet. Add RHDH or a service below.</Note>}
        {r.targets.map((t, i) => (
          <Target
            key={t.id}
            target={t}
            set={(next) => setTarget(i, next)}
            remove={() => removeTarget(i)}
            up={i > 0 && (() => moveTarget(i, -1))}
            down={i < r.targets.length - 1 && (() => moveTarget(i, 1))}
          />
        ))}
        <div className="narrow">
          <Field label="Add RHDH or a service">
            <select value="" onChange={(e) => addTarget(e.target.value)}>
              <option value="">Choose</option>
              {notUsed.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Database">
        <label className="check">
          <input
            type="checkbox"
            checked={r.database.needed}
            onChange={(e) => setDatabase({ needed: e.target.checked })}
          />
          This release changes a database
        </label>
        <Evidence list={r.database.evidence} />
        {r.database.needed && (
          <div className="fields two">
            <Field label="What changes, and where the script is">
              <textarea value={r.database.notes} onChange={(e) => setDatabase({ notes: e.target.value })} />
            </Field>
            <Field label="How to reverse it">
              <textarea value={r.database.rollback} onChange={(e) => setDatabase({ rollback: e.target.value })} />
            </Field>
          </div>
        )}
      </Section>
      <div>
        <button className="primary" disabled={busy} onClick={save}>
          {busy ? 'Working' : label}
        </button>
      </div>
    </>
  );
}

function Evidence({ list }) {
  if (!list?.length) return null;
  return (
    <details>
      <summary className="small">What Jira and Confluence say ({list.length})</summary>
      <ul className="small">
        {list.map((e, i) => (
          <li key={i}>
            <b>{e.from}</b>: {e.text}
          </li>
        ))}
      </ul>
    </details>
  );
}

const RemoveButton = ({ label, onClick }) => (
  <button className="icon" aria-label={label} title={label} onClick={onClick}>
    <Trash2 size={16} />
  </button>
);

/** One service, or RHDH, with its build, plugins and variables. */
function Target({ target: t, set, remove, up, down }) {
  const change = (changes) => set({ ...t, ...changes });
  const changeRow = (listName, index, changes) =>
    change({ [listName]: t[listName].map((x, i) => (i === index ? { ...x, ...changes } : x)) });
  const removeRow = (listName, index) => change({ [listName]: t[listName].filter((_, i) => i !== index) });
  const flag = (key, label) => (
    <label className="check">
      <input
        type="checkbox"
        checked={!!t.flags[key]}
        onChange={(e) => change({ flags: { ...t.flags, [key]: e.target.checked } })}
      />
      {label}
    </label>
  );
  const showVariables = t.flags.config || t.flags.secret || t.variables.length > 0;
  return (
    <div className="target">
      <header>
        <div>
          <h3>{t.name}</h3>
          {t.jiras.length > 0 && <span className="muted small">{t.jiras.join(', ')}</span>}
        </div>
        <div className="row tight">
          <button
            className="icon"
            disabled={!up}
            aria-label={`Move ${t.name} up`}
            title="Move up"
            onClick={up || undefined}
          >
            <ArrowUp size={16} />
          </button>
          <button
            className="icon"
            disabled={!down}
            aria-label={`Move ${t.name} down`}
            title="Move down"
            onClick={down || undefined}
          >
            <ArrowDown size={16} />
          </button>
          <RemoveButton label={`Remove ${t.name}`} onClick={remove} />
        </div>
      </header>
      <div className="row wide-gap">
        <Field label="Build number">
          <input value={t.build} placeholder="Can be added later" onChange={(e) => change({ build: e.target.value })} />
        </Field>
        <Field label="Branch">
          <input value={t.branch} onChange={(e) => change({ branch: e.target.value })} />
        </Field>
        <div className="row flags">
          {flag('config', 'URL or ConfigMap change')}
          {flag('secret', 'Vault secret change')}
          {flag('restart', 'Restart needed')}
        </div>
      </div>
      <Evidence list={t.evidence} />
      {t.kind === 'rhdh' && (
        <div className="stack tight">
          <h4>Plugin versions</h4>
          {t.plugins.length > 0 && (
            <Table columns={['Package', 'Version', 'Integrity (sha512)', '']} className="inputs">
              {t.plugins.map((p, i) => (
                <tr key={i}>
                  {['package', 'version', 'integrity'].map((key) => (
                    <td key={key} className={key}>
                      <input
                        aria-label={`${key} ${i + 1}`}
                        value={p[key]}
                        onChange={(e) => changeRow('plugins', i, { [key]: e.target.value })}
                      />
                    </td>
                  ))}
                  <td>
                    <RemoveButton label={`Remove plugin ${i + 1}`} onClick={() => removeRow('plugins', i)} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <div>
            <button onClick={() => change({ plugins: [...t.plugins, { package: '', version: '', integrity: '' }] })}>
              Add a plugin
            </button>
          </div>
        </div>
      )}
      {showVariables && (
        <div className="stack tight">
          <h4>Variables</h4>
          <p className="small muted">Never type the value of a secret here. Its name is enough.</p>
          {t.variables.length > 0 && (
            <Table columns={['Name', 'Type', 'Sensitive', 'Old name', ...ENVS, '']} className="inputs">
              {t.variables.map((v, i) => (
                <Variable
                  key={i}
                  n={i + 1}
                  variable={v}
                  change={(changes) => changeRow('variables', i, changes)}
                  remove={() => removeRow('variables', i)}
                />
              ))}
            </Table>
          )}
          <div className="row">
            <button
              onClick={() =>
                change({ variables: [...t.variables, { name: '', type: 'A', sensitive: false, values: {} }] })
              }
            >
              Add a setting
            </button>
            <button
              onClick={() =>
                change({ variables: [...t.variables, { name: '', type: 'B', sensitive: true, values: {} }] })
              }
            >
              Add a secret
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Variable({ variable: v, n, change, remove }) {
  const sensitive = v.sensitive || v.type === 'B';
  // Making a variable sensitive also forgets any value that was typed.
  const setSensitive = (yes) => (yes ? { sensitive: true, values: {} } : { sensitive: false });
  const setType = (type) =>
    change({ type, ...(type === 'A' ? setSensitive(false) : type === 'B' ? setSensitive(true) : {}) });
  return (
    <tr>
      <td className="varname">
        <input aria-label={`Variable name ${n}`} value={v.name} onChange={(e) => change({ name: e.target.value })} />
      </td>
      <td className="vartype">
        <select aria-label={`Type ${n}`} value={v.type} onChange={(e) => setType(e.target.value)}>
          {Object.entries(VARIABLE_TYPES).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </td>
      <td>
        <input
          type="checkbox"
          aria-label={`Sensitive ${n}`}
          checked={sensitive}
          disabled={v.type === 'A' || v.type === 'B'}
          onChange={(e) => change(setSensitive(e.target.checked))}
        />
      </td>
      <td>
        <input
          aria-label={`Old name ${n}`}
          disabled={!'DE'.includes(v.type)}
          value={v.oldName || ''}
          onChange={(e) => change({ oldName: e.target.value })}
        />
      </td>
      {ENVS.map((env) => (
        <td key={env}>
          {sensitive ? (
            <span className="muted small">In Vault</span>
          ) : (
            <input
              aria-label={`${env} value ${n}`}
              value={v.values?.[env] || ''}
              onChange={(e) => change({ values: { ...v.values, [env]: e.target.value } })}
            />
          )}
        </td>
      ))}
      <td>
        <RemoveButton label={`Remove variable ${n}`} onClick={remove} />
      </td>
    </tr>
  );
}
