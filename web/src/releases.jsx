import { useState } from 'react';
import { Empty, Link, Loaded, Note, Page, Section, State, Table, fmtDate, useApp, useLoad } from './lib.jsx';

const Missing = ({ children }) => <span className="muted">{children}</span>;

function Row({ r }) {
  const { done, total } = r.progress;
  return (
    <tr>
      <td>
        <Link className="strong" to={`/runbooks/${r.id}`}>
          {r.title}
        </Link>
        <div className="small muted">{[r.number, r.jiraKey, r.targets.join(', ')].filter(Boolean).join(' | ')}</div>
      </td>
      <td>
        <State id={r.outcomeId || r.status}>{r.outcome || r.statusLabel}</State>
      </td>
      <td className="nowrap">{fmtDate(r.prod) || <Missing>Not set</Missing>}</td>
      <td className="mono">{r.changeNumber || <Missing>Not entered</Missing>}</td>
      <td>{r.deployer || <Missing>Not set</Missing>}</td>
      <td className="num nowrap">
        <progress value={done} max={total || 1} aria-label={`${done} of ${total} steps`} /> {done}/{total}
      </td>
      <td className="small">{r.status === 'closed' ? '' : r.waitingFor.join(', ') || 'Nobody'}</td>
    </tr>
  );
}

export function Releases() {
  const { canEdit } = useApp();
  const state = useLoad('/runbooks', 20000);
  const [show, setShow] = useState('open');
  const [find, setFind] = useState('');
  return (
    <Page
      title="Releases"
      actions={
        canEdit && (
          <Link className="btn primary" to="/new">
            New release
          </Link>
        )
      }
    >
      <Loaded state={state}>
        {(all) => {
          if (!all.length) {
            return (
              <Section>
                <Empty title="No releases yet">
                  <p className="muted">
                    Give the release ticket and the Confluence page. The runbook is built from them and from your
                    procedures.
                  </p>
                </Empty>
              </Section>
            );
          }
          const toRecord = all.filter((r) => r.needsRecord);
          const words = find.toLowerCase();
          const rows = all
            .filter((r) => show === 'all' || (show === 'closed') === (r.status === 'closed'))
            .filter((r) =>
              JSON.stringify([r.title, r.number, r.jiraKey, r.changeNumber, r.deployer, r.targets])
                .toLowerCase()
                .includes(words),
            );
          const tabs = [
            ['open', 'Open'],
            ['closed', 'Closed'],
            ['all', 'All'],
          ];
          return (
            <>
              {toRecord.length > 0 && (
                <Note title="Downloaded, and the results are not recorded yet">
                  <ul>
                    {toRecord.map((r) => (
                      <li key={r.id}>
                        <Link to={`/runbooks/${r.id}#record`}>{r.title}</Link>: {r.progress.done} of {r.progress.total}{' '}
                        steps
                      </li>
                    ))}
                  </ul>
                </Note>
              )}
              <Section flush>
                <div className="toolbar">
                  <div className="tabs" role="group" aria-label="Which releases">
                    {tabs.map(([id, label]) => (
                      <button key={id} aria-pressed={show === id} onClick={() => setShow(id)}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    aria-label="Find a release"
                    placeholder="Find by name, ticket, change or service"
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                  />
                </div>
                <Table
                  columns={['Release', 'Status', 'PROD date', 'Change', 'Deployer', 'Steps', 'Sign-off waiting for']}
                >
                  {rows.map((r) => (
                    <Row key={r.id} r={r} />
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={7} className="muted">
                        Nothing matches.
                      </td>
                    </tr>
                  )}
                </Table>
              </Section>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
