// The two places where people work with the long list of services:
// choosing some of them for a release, and editing one of them in Settings.
import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { Empty, Field, Link, Loaded, Section, api, useApp, useLoad } from './lib.jsx';

const matches = (service, text) =>
  [service.name, service.build, service.deployment, service.repo, ...(service.aliases || [])]
    .join(' ')
    .toLowerCase()
    .includes(text.trim().toLowerCase());

const SearchBox = ({ value, onChange }) => (
  <div className="search">
    <Search size={16} aria-hidden="true" />
    <input
      type="search"
      aria-label="Find a service"
      placeholder="Find a service"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </div>
);

/**
 * A button that opens a large window with every service. The number on a chosen tile is its place
 * in the deployment order. onDone receives the chosen ids, in that order.
 */
export function ServicePicker({ services, chosen, onDone }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={chosen.length ? '' : 'primary'} onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden="true" />
        {chosen.length ? 'Add or remove services' : 'Choose services'}
      </button>
      {open && (
        <PickerWindow
          services={services}
          chosen={chosen}
          onClose={() => setOpen(false)}
          onDone={(ids) => {
            setOpen(false);
            onDone(ids);
          }}
        />
      )}
    </>
  );
}

function PickerWindow({ services, chosen, onClose, onDone }) {
  const dialog = useRef();
  const [ids, setIds] = useState(chosen);
  const [find, setFind] = useState('');
  useEffect(() => dialog.current.showModal(), []);

  const isRhdh = (id) => services.find((s) => s.id === id)?.kind === 'rhdh';
  const toggle = (service) => {
    if (ids.includes(service.id)) return setIds(ids.filter((id) => id !== service.id));
    // Services go before RHDH, because that is the deployment order.
    const firstRhdh = ids.findIndex(isRhdh);
    const at = service.kind === 'service' && firstRhdh >= 0 ? firstRhdh : ids.length;
    return setIds(ids.toSpliced(at, 0, service.id));
  };
  const shown = services.filter((s) => matches(s, find));

  return (
    <dialog ref={dialog} className="picker" onClose={onClose} aria-label="Choose what is deployed">
      <header>
        <div>
          <h2>What is deployed in this release?</h2>
          <p className="muted small">The number shows the deployment order. You can change the order afterwards.</p>
        </div>
        <SearchBox value={find} onChange={setFind} />
      </header>
      <div className="tiles">
        {shown.map((s) => {
          const place = ids.indexOf(s.id) + 1;
          return (
            <button key={s.id} type="button" className="tile" aria-pressed={place > 0} onClick={() => toggle(s)}>
              <span className="mark num">{place || <Plus size={14} aria-hidden="true" />}</span>
              <span>
                <b>{s.name}</b>
                <small>
                  {s.build || s.deployment}
                  {s.manual && ' (deployed by hand)'}
                </small>
              </span>
            </button>
          );
        })}
        {!shown.length && <p className="muted">No service matches.</p>}
      </div>
      <footer>
        <span>{ids.length} chosen</span>
        <div className="row">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => onDone(ids)}>
            Use these
          </button>
        </div>
      </footer>
    </dialog>
  );
}

const FIELDS = [
  ['name', 'Name'],
  ['build', 'Lightspeed name'],
  ['deployment', 'Deployment'],
  ['repo', 'Repository'],
  ['configMap', 'ConfigMap'],
  ['vaultPath', 'Vault path'],
];
const NEW_SERVICE = { id: '', name: '', kind: 'service', manual: false, aliases: [], dependsOn: [] };
const missingFields = (s) => FIELDS.filter(([key]) => !s[key]).map(([, label]) => label);

/** Settings: the list on the left, the chosen service on the right. */
export function ServiceSettings() {
  const state = useLoad('/catalog');
  return <Loaded state={state}>{(items) => <ServiceEditor items={items} onSaved={state.set} />}</Loaded>;
}

function ServiceEditor({ items, onSaved }) {
  const { run, isAdmin } = useApp();
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState(items[0]?.id);
  // The guide opens this page at the list of services.
  useEffect(() => {
    if (location.hash === '#services') document.getElementById('services')?.scrollIntoView();
  }, []);
  const [draft, setDraft] = useState(null); // the changes to the open service that are not saved yet

  const open = (id) => {
    if (draft && !confirm('The changes to this service are not saved. Leave them?')) return;
    setDraft(id ? null : NEW_SERVICE);
    setOpenId(id);
  };
  const service = draft || items.find((s) => s.id === openId);
  const change = (changes) => setDraft({ ...service, ...changes });
  const saveList = async (list, done) => {
    const saved = await run(() => api('PUT', '/catalog', list), done);
    if (!saved) return;
    onSaved(saved);
    setDraft(null);
    setOpenId(openId && saved.some((s) => s.id === openId) ? openId : saved.at(openId ? 0 : -1)?.id);
  };
  const save = (e) => {
    e.preventDefault();
    saveList(openId ? items.map((s) => (s.id === openId ? draft : s)) : [...items, draft], 'Service saved');
  };
  const remove = () => {
    if (confirm(`Remove ${service.name} from the list?`))
      saveList(
        items.filter((s) => s.id !== openId),
        `${service.name} was removed`,
      );
  };

  return (
    <Section
      id="services"
      title={`Services (${items.length})`}
      about={
        <>
          These names fill the commands in the steps, and tell which documents are for which service.{' '}
          <Link to="/guide">How to update</Link>
        </>
      }
      actions={isAdmin && <button onClick={() => open('')}>Add a service</button>}
      flush
    >
      <div className="split">
        <div className="list">
          <SearchBox value={find} onChange={setFind} />
          <ul>
            {items
              .filter((s) => matches(s, find))
              .map((s) => {
                const missing = missingFields(s).length;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-current={s.id === openId ? 'true' : undefined}
                      onClick={() => open(s.id)}
                    >
                      <span>{s.name}</span>
                      <small>{missing ? `${missing} missing` : <Check size={14} aria-label="Complete" />}</small>
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
        {service ? (
          <form className="stack" onSubmit={save}>
            <h3>{service.name || 'New service'}</h3>
            <fieldset className="stack" disabled={!isAdmin}>
              <div className="fields">
                {FIELDS.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      value={service[key] || ''}
                      required={key === 'name'}
                      onChange={(e) => change({ [key]: e.target.value })}
                    />
                  </Field>
                ))}
                <Field label="Type">
                  <select value={service.kind} onChange={(e) => change({ kind: e.target.value })}>
                    <option value="service">Service</option>
                    <option value="rhdh">RHDH</option>
                  </select>
                </Field>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={service.manual}
                  onChange={(e) => change({ manual: e.target.checked })}
                />
                Deployed by hand
              </label>
              {isAdmin && (
                <div className="row">
                  <button className="primary" disabled={!draft}>
                    Save service
                  </button>
                  {draft && (
                    <button type="button" onClick={() => (setDraft(null), openId || setOpenId(items[0]?.id))}>
                      Undo changes
                    </button>
                  )}
                  {openId && (
                    <button type="button" className="plain" onClick={remove}>
                      Remove
                    </button>
                  )}
                </div>
              )}
            </fieldset>
          </form>
        ) : (
          <Empty title="Choose a service" />
        )}
      </div>
    </Section>
  );
}
