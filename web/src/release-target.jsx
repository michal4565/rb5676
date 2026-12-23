// One service, or RHDH, in the release form.
import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { Field, Table } from './lib.jsx';

const VARIABLE_TYPES = {
  A: 'A: new, not sensitive',
  B: 'B: new, sensitive',
  C: 'C: changed value',
  D: 'D: renamed or merged',
  E: 'E: removed',
};
const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];

export function Evidence({ list }) {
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

/** One service, or RHDH, with its build and plugins. Its settings and secrets are asked in the next part. */
export function Target({ target: t, place, set, remove, up, down }) {
  const [open, setOpen] = useState(false);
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
  const count = (list, one, many) => list.length > 0 && `${list.length} ${list.length === 1 ? one : many}`;
  const summary = [
    t.jiras.join(', '),
    t.flags.config && 'settings change',
    t.flags.secret && 'secrets change',
    t.flags.restart && 'restart',
    count(t.plugins, 'plugin', 'plugins'),
    count(t.variables, 'variable', 'variables'),
  ].filter(Boolean);
  return (
    <div className="target">
      <header>
        <button type="button" className="opener" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          <span className="place num">{place}</span>
          <span>
            <b>{t.name}</b>
            <small className="muted">{summary.join(', ') || 'Only the build changes'}</small>
          </span>
        </button>
        <label className="build-field">
          <span className="small">Build</span>
          <input value={t.build} placeholder="Add later" onChange={(e) => change({ build: e.target.value })} />
        </label>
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
      {open && (
        <div className="stack inside">
          <div className="row wide-gap">
            <Field label="Branch">
              <input value={t.branch} onChange={(e) => change({ branch: e.target.value })} />
            </Field>
            <div className="row flags">{flag('restart', 'Restart needed')}</div>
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
                <button
                  onClick={() => change({ plugins: [...t.plugins, { package: '', version: '', integrity: '' }] })}
                >
                  Add a plugin
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The names of the settings and secrets that change for one service. */
export function Variables({ target: t, change }) {
  const changeRow = (index, changes) =>
    change({ variables: t.variables.map((x, i) => (i === index ? { ...x, ...changes } : x)) });
  const add = (type) =>
    change({ variables: [...t.variables, { name: '', type, sensitive: type === 'B', values: {} }] });
  return (
    <div className="stack tight">
      <h4>Which names change for {t.name}?</h4>
      <p className="small muted">Never type the value of a secret here. Its name is enough.</p>
      {t.variables.length > 0 && (
        <Table columns={['Name', 'Type', 'Sensitive', 'Old name', ...ENVS, '']} className="inputs">
          {t.variables.map((v, i) => (
            <Variable
              key={i}
              n={i + 1}
              variable={v}
              change={(changes) => changeRow(i, changes)}
              remove={() => change({ variables: t.variables.filter((_, j) => j !== i) })}
            />
          ))}
        </Table>
      )}
      <div className="row">
        <button type="button" onClick={() => add('A')}>
          Add a setting
        </button>
        <button type="button" onClick={() => add('B')}>
          Add a secret
        </button>
      </div>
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
