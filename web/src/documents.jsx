// The procedures. People bring Word files; one row for each kind of procedure shows which file is used.
import { useEffect, useState } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import {
  Html,
  Link,
  Loaded,
  Note,
  Page,
  Section,
  State,
  Table,
  api,
  fmtDate,
  fmtTime,
  useApp,
  useLoad,
  useUrl,
} from './lib.jsx';
import { ChooseWord, WriteSteps } from './procedures.jsx';

function DropArea({ onFiles, busy }) {
  const [over, setOver] = useState(false);
  const drop = (e) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
  };
  return (
    <div
      className={`drop ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <Upload size={22} aria-hidden="true" />
      <div>
        <strong>Drop your Word files here</strong>
        <p className="muted small">
          Word documents (.docx), up to 20 at once. Screenshots inside them stay next to their step. The file name
          decides what each one is used for, and you can change that below. Is a file for one service only? Put the name
          of the service in the file name, such as <b>CIMS-Deployment.docx</b>. Add the word <b>Special</b> when its
          steps come after the general ones, not in place of them.
        </p>
      </div>
      <ChooseWord label={busy ? 'Reading' : 'Choose Word files'} multiple primary disabled={busy} onFiles={onFiles} />
    </div>
  );
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function usedFor(r, roles) {
  if (r.unknown) return `not used yet, because "${r.unknown}" is not in your list of services`;
  if (r.role === 'reference') return 'not used in runbooks. Choose below what it is for';
  if (r.role.startsWith('rhdh-')) return `used for "${roles[r.role]}"`;
  return `used for "${roles[r.role]}", ${r.services.length ? `only ${r.serviceNames.join(' and ')}` : 'all services'}`;
}

function resultText(r, roles) {
  if (!r.ok) return r.error;
  if (r.unchanged) return 'the same as before, so nothing changed';
  const parts = [
    usedFor(r, roles),
    count(r.stepCount, 'step'),
    `${r.pictures} ${r.pictures === 1 ? 'picture' : 'pictures'}`,
  ];
  if (r.lostPictures)
    parts.push(`${r.lostPictures} pictures could not be shown (in Word, paste them again as a PNG picture)`);
  if (r.removedSecrets) parts.push(`${r.removedSecrets} possible passwords or tokens removed`);
  return parts.join(', ');
}

// These can be written for each service. With them, a document of one service can also take the general one's place.
const PER_SERVICE = ['service-deployment', 'service-config', 'vault-secrets', 'config-update'];
const hasScope = (role) => role !== 'reference' && !role.startsWith('rhdh-');

/** Which services a document is for. */
function Scope({ doc, services, onChange, canEdit }) {
  if (doc.starter || !hasScope(doc.role)) return null;
  const isOne = doc.services.length > 0;
  if (!canEdit)
    return <div className="small muted">{isOne ? `Only ${doc.serviceNames.join(' and ')}` : 'All services'}</div>;
  const value = doc.unknown ? '?' : doc.services.join(',');
  return (
    <div className="scope">
      {doc.unknown && <State kind="bad">Not used: "{doc.unknown}" is not in your services</State>}
      <select
        aria-label={`Services for ${doc.name}`}
        value={value}
        onChange={(e) => onChange({ services: e.target.value ? e.target.value.split(',') : [] })}
      >
        {doc.unknown && <option value="?">Choose the service</option>}
        <option value="">All services</option>
        {isOne && !services.some((s) => s.id === value) && (
          <option value={value}>Only {doc.serviceNames.join(' and ')}</option>
        )}
        {services.map((s) => (
          <option key={s.id} value={s.id}>
            Only {s.name}
          </option>
        ))}
      </select>
      {isOne && PER_SERVICE.includes(doc.role) && (
        <select
          aria-label={`How ${doc.name} is used`}
          value={doc.adds ? 'adds' : ''}
          onChange={(e) => onChange({ adds: !!e.target.value })}
        >
          <option value="">In place of the general steps</option>
          <option value="adds">After the general steps</option>
        </select>
      )}
    </div>
  );
}

export function Documents() {
  const { status, run, canEdit } = useApp();
  const state = useLoad('/documents');
  const services = useLoad('/catalog').data || [];
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);

  const [fixed, setFixed] = useState([]);
  const [writing, setWriting] = useState(null); // { role, docId }
  // A button such as "Add the document" opens this page at the right row.
  const wanted = useUrl().searchParams.get('for');
  const isLoaded = !!state.data;
  useEffect(() => {
    if (!isLoaded) return;
    const place = wanted ? document.querySelector('tr.wanted') : document.getElementById(location.hash.slice(1));
    place?.scrollIntoView({ block: 'center' });
  }, [isLoaded, wanted]);
  const writeButton = (role, docId) => (
    <button className="plain" disabled={busy} onClick={() => setWriting({ role, docId })}>
      {docId ? 'Change the steps' : 'Write the steps'}
    </button>
  );

  /** Shows the newest problems, and says which of the earlier ones are gone. */
  const showNewest = (next) => {
    const left = new Set(next.problems.map((p) => p.text));
    setFixed((state.data?.problems || []).filter((p) => !left.has(p.text)).map((p) => p.text));
    state.set(next);
  };
  const checkAgain = async () => {
    setBusy(true);
    const next = await run(() => api('POST', '/documents/check'), 'Checked again');
    setBusy(false);
    if (next) showNewest(next);
  };
  const upload = async (files, extra = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(extra)) form.append(name, value);
    for (const file of files) form.append('files', file);
    setBusy(true);
    const answer = await run(() => api('POST', '/documents', form));
    setBusy(false);
    if (answer) {
      setResults(answer);
      const next = await run(() => api('GET', '/documents'));
      if (next) showNewest(next);
    }
  };
  const change = async (doc, body, done) => {
    await run(() => api('PATCH', `/documents/${doc.id}`, body), done);
    state.reload();
  };
  const stopUsing = (doc) => {
    if (confirm(`Stop using ${doc.name}? You can upload it again later.`))
      change(doc, { archived: true }, `${doc.name} is no longer used`);
  };

  const documentRow = (role, label, doc) => (
    <tr key={doc.id} className={role === wanted ? 'wanted' : ''}>
      <td>
        {doc.starter || !canEdit ? (
          label
        ) : (
          <select
            aria-label={`${doc.name} is used for`}
            value={doc.role}
            onChange={(e) => change(doc, { role: e.target.value }, 'Saved')}
          >
            {Object.entries(status.roles).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        <Scope doc={doc} services={services} canEdit={canEdit} onChange={(body) => change(doc, body, 'Saved')} />
      </td>
      <td>
        {doc.starter ? (
          <>
            <State kind="warn">Not uploaded yet</State>
            <div className="small muted">
              A <Link to={`/documents/${doc.id}`}>built-in example</Link> is used until you upload yours.
            </div>
          </>
        ) : (
          <>
            <Link className="strong" to={`/documents/${doc.id}`}>
              {doc.name}
            </Link>
            <div className="small muted">
              Version {doc.version}, {fmtDate(doc.uploadedAt)}, {doc.uploadedBy}
            </div>
          </>
        )}
      </td>
      <td className="num">{doc.stepCount}</td>
      <td className="num">{doc.starter ? '' : doc.pictures}</td>
      <td className="num">{doc.tbd ? <State kind="warn">{doc.tbd}</State> : ''}</td>
      <td>
        {canEdit && (
          <div className="row right">
            {!doc.starter && (
              <button className="plain" onClick={() => stopUsing(doc)}>
                Stop using
              </button>
            )}
            {(doc.starter || doc.written) && writeButton(role, doc.written && doc.id)}
            <ChooseWord
              label={doc.starter ? 'Upload Word file' : 'Replace'}
              disabled={busy}
              onFiles={(files) => upload(files, doc.starter ? { role } : { replaces: doc.id })}
            />
          </div>
        )}
      </td>
    </tr>
  );
  const emptyRow = (role, label) =>
    role !== 'reference' && (
      <tr key={role} className={role === wanted ? 'wanted' : ''}>
        <td>{label}</td>
        <td>
          <State kind={role === wanted ? 'bad' : 'none'}>No document</State>
        </td>
        <td />
        <td />
        <td />
        <td>
          {canEdit && (
            <div className="row right">
              {writeButton(role)}
              <ChooseWord
                label="Upload Word file"
                primary={role === wanted}
                disabled={busy}
                onFiles={(files) => upload(files, { role })}
              />
            </div>
          )}
        </td>
      </tr>
    );

  return (
    <Page
      title="Procedures"
      about={
        <>
          The Word documents every runbook is built from. Add, change or remove them at any time.{' '}
          <Link to="/guide">How to update</Link>
        </>
      }
    >
      {canEdit && <DropArea busy={busy} onFiles={(files) => upload(files)} />}
      {results.length > 0 && (
        <Note
          kind={results.some((r) => !r.ok || r.lostPictures || r.unknown) ? 'warn' : 'good'}
          title="Result"
          role="status"
        >
          <ul>
            {results.map((r) => (
              <li key={r.name}>
                <b>{r.name}</b>: {resultText(r, status.roles)}
              </li>
            ))}
          </ul>
        </Note>
      )}
      {wanted && status.roles[wanted] && (
        <Note kind="warn" title={`Needed: ${status.roles[wanted]}`}>
          Upload your Word file in the marked row, or write the steps there. A runbook that is still being prepared
          takes them over by itself.{' '}
          <a href="/" onClick={(e) => (e.preventDefault(), history.back())}>
            Go back to the runbook
          </a>
        </Note>
      )}
      {writing && (
        <WriteSteps
          {...writing}
          title={status.roles[writing.role]}
          services={hasScope(writing.role) ? services : []}
          onClose={() => setWriting(null)}
          onSaved={state.reload}
        />
      )}
      <Loaded state={state}>
        {({ documents, problems, checkedAt }) => (
          <>
            <Section flush>
              <Table columns={['Used for', 'Word document', 'Steps', 'Pictures', 'Steps with TBD', '']}>
                {Object.entries(status.roles).flatMap(([role, label]) => {
                  const docs = documents.filter((d) => d.role === role);
                  const hasGeneral = docs.some((d) => !d.services.length && !d.unknown);
                  return [
                    !hasGeneral && emptyRow(role, docs.length ? `${label}, all other services` : label),
                    ...docs.map((d) => documentRow(role, label, d)),
                  ];
                })}
              </Table>
            </Section>
            <Problems
              problems={problems}
              fixed={fixed}
              checkedAt={checkedAt}
              busy={busy}
              canEdit={canEdit}
              onCheck={checkAgain}
              onUpload={(files, doc) => upload(files, { replaces: doc.id })}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}

function Problems({ problems, fixed, checkedAt, busy, canEdit, onCheck, onUpload }) {
  const mustFix = problems.filter((p) => p.level === 'stop').length;
  return (
    <Section
      id="problems"
      title={problems.length ? `Problems in your documents (${problems.length})` : 'No problems in your documents'}
      about={`${mustFix ? `${mustFix} must be fixed. ` : ''}Last checked ${fmtTime(checkedAt)}.`}
      actions={
        canEdit && (
          <button disabled={busy} onClick={onCheck}>
            <RefreshCw size={16} aria-hidden="true" />
            {busy ? 'Checking' : 'Check again'}
          </button>
        )
      }
    >
      {fixed.length > 0 && (
        <Note kind="good" title={`${fixed.length} fixed`} role="status">
          <ul>
            {fixed.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Note>
      )}
      {problems.length > 0 && (
        <p className="muted">
          Fix the Word file, save it, then choose <b>Upload the fixed file</b>. The check runs by itself and the problem
          disappears from this list.
        </p>
      )}
      <ul className="problems">
        {problems.map((p) => (
          <li key={p.text + p.docs[0].id}>
            <State kind={p.level === 'stop' ? 'bad' : 'warn'}>{p.level === 'stop' ? 'Must fix' : 'Check'}</State>
            <div>
              <p>{p.text}</p>
              <p>
                <b>How to fix:</b> {p.fix}
              </p>
              {p.docs.map((doc) => (
                <div key={doc.id} className="row">
                  <Link to={`/documents/${doc.id}`}>{doc.name}</Link>
                  {canEdit && (
                    <ChooseWord
                      label="Upload the fixed file"
                      disabled={busy}
                      onFiles={(files) => onUpload(files, doc)}
                    />
                  )}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const SCOPE = { both: 'All', rhdh: 'RHDH', service: 'Services' };

export function DocumentPage({ id }) {
  const { status } = useApp();
  const state = useLoad(`/documents/${id}`);
  return (
    <Loaded state={state}>
      {(d) => (
        <Page
          title={d.title}
          back={<Link to="/documents">Procedures</Link>}
          about={`${d.starter ? 'Built-in example' : `${d.name}, version ${d.version}`}. Used for ${status.roles[d.role]}${d.services.length ? `, only ${d.serviceNames.join(' and ')}` : ''}.`}
        >
          <Section
            title={`Steps found: ${d.steps.length}`}
            about={
              d.mode === 'sections'
                ? 'This document has no "STEP" or "[1]" lines, so each heading became one step.'
                : ''
            }
            flush
          >
            <Table columns={['Step', 'Title', 'Part of the document', 'Applies to']}>
              {d.steps.map((s) => (
                <tr key={s.id}>
                  <td className="mono nowrap">{s.id}</td>
                  <td>
                    {s.title} {s.tbd && <State kind="warn">TBD</State>}
                  </td>
                  <td className="muted">{s.section}</td>
                  <td>{SCOPE[s.scope]}</td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="Full text">
            <Html html={d.html} />
          </Section>
          {d.versions.length > 0 && (
            <Section title="Earlier versions">
              <ul>
                {d.versions.map((v) => (
                  <li key={v.version}>
                    Version {v.version}, {fmtDate(v.uploadedAt)}, {v.uploadedBy}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </Page>
      )}
    </Loaded>
  );
}
