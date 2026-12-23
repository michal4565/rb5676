// The first page of a runbook: what is missing, what is deployed where, and what changes.
import { useEffect, useRef, useState } from 'react';
import {
  Field,
  Link,
  SaveInput,
  Section,
  State,
  Table,
  Ticket,
  Note,
  fmtDate,
  fmtTime,
  formValues,
  useApp,
} from './lib.jsx';
import { TimeZoneSelect } from './time-zone.jsx';
import { QuickFinish } from './quick-finish.jsx';
import { Reminder, StartPanel } from './start-panel.jsx';
import { Speak } from './speak.jsx';

const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];
const TYPE = { planned: 'Planned release', hotfix: 'Hotfix', maintenance: 'Maintenance' };

export function Overview({ rb, act, closed, editable, open, reload }) {
  const r = rb.release;
  const mustFix = rb.gaps.some((g) => g.level === 'stop');
  const gaps = !closed && rb.gaps.length > 0 && <Gaps gaps={rb.gaps} id={rb.id} editable={editable} />;
  // A link in the downloaded file ends in #record.
  useEffect(() => {
    if (location.hash === '#record') document.getElementById('record')?.scrollIntoView({ block: 'start' });
  }, []);
  return (
    <div className="stack">
      {closed && (
        <Note
          kind={['success', 'issues'].includes(rb.closure.outcome) ? 'good' : 'bad'}
          title={rb.closure.outcomeLabel}
        >
          <p>{rb.closure.summary}</p>
          <p className="small">
            Closed by {rb.closure.by}, {fmtTime(rb.closure.at, r.timeZone)}
          </p>
          {rb.closure.exceptions && <p className="small">Accepted when closing: {rb.closure.exceptions}</p>}
        </Note>
      )}
      {mustFix && gaps}
      {editable && <Reminder rb={rb} />}
      {editable && <QuickFinish rb={rb} act={act} open={open} />}
      {editable && <StartPanel rb={rb} reload={reload} />}
      {!mustFix && gaps}
      <Deployments rb={rb} act={act} editable={editable} />
      <Details rb={rb} act={act} editable={editable} />
      {r.items.length > 0 && (
        <Section title={`Changes in this release: ${r.items.length}`} flush>
          <Table columns={['Jira', 'Change', 'Assignee', 'Status', 'Pull requests', 'Comments']}>
            {r.items.map((i, n) => (
              <tr key={n}>
                <td className="mono nowrap">
                  {i.jira.map((key) => (
                    <div key={key}>
                      <Ticket id={key} />
                    </div>
                  ))}
                </td>
                <td className="prewrap">{i.feature}</td>
                <td>{i.assignee}</td>
                <td>{i.uatQa || i.status}</td>
                <td className="small">
                  {i.prs.map((url) => (
                    <div key={url}>
                      <a href={url} target="_blank" rel="noreferrer">
                        {url.split('/').slice(-3).join('/')}
                      </a>
                    </div>
                  ))}
                </td>
                <td>{i.comments}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
      <Section title="Procedures used" flush>
        <Table columns={['Document', 'Version']}>
          {rb.documents.map((d) => (
            <tr key={d.id}>
              <td>
                {d.name}
                {d.starter && (
                  <>
                    {' '}
                    <State kind="warn">Built-in example, not your text</State>
                  </>
                )}
              </td>
              <td className="num">{d.version}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </div>
  );
}

/** Where a problem is fixed: the address, and the words on the button. */
function fixOf(gap, id) {
  const places = {
    what: [`/runbooks/${id}/edit?step=what`, 'Fix this'],
    changes: [`/runbooks/${id}/edit?step=changes`, 'Fix this'],
    details: [`/runbooks/${id}/edit?step=details`, 'Fill this in'],
    documents: [`/documents?for=${gap.role || ''}`, gap.role ? 'Add the document' : 'Open the procedures'],
    problems: ['/documents#problems', 'See how to fix it'],
    settings: ['/settings', 'Open the settings'],
    history: ['/history', 'Add the last good build'],
  };
  return places[gap.area];
}

const Gap = ({ gap, id, editable }) => {
  const fix = editable && fixOf(gap, id);
  return (
    <li>
      <State kind={gap.level === 'stop' ? 'bad' : 'warn'}>{gap.text}</State>
      {fix && (
        <Link className="btn small-btn" to={fix[0]}>
          {fix[1]}
        </Link>
      )}
    </li>
  );
};

function Gaps({ gaps, id, editable }) {
  const mustFix = gaps.filter((g) => g.level === 'stop');
  const check = gaps.filter((g) => g.level !== 'stop');
  return (
    <Section
      className={`section ${mustFix.length ? 'alarm' : ''}`}
      title={mustFix.length ? `Fix before PROD: ${mustFix.length}` : 'Check before PROD'}
      about={
        mustFix.length ? 'The runbook is not complete yet. Each button takes you to the place where you fix it.' : ''
      }
    >
      {mustFix.length > 0 && (
        <ul className="gaps">
          {mustFix.map((g) => (
            <Gap key={g.text} gap={g} id={id} editable={editable} />
          ))}
        </ul>
      )}
      {check.length > 0 && (
        <details open={!mustFix.length}>
          <summary>Also check ({check.length})</summary>
          <ul className="gaps">
            {check.map((g) => (
              <Gap key={g.text} gap={g} id={id} editable={editable} />
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function Details({ rb, act, editable }) {
  const r = rb.release;
  const edit = (key, label, rest) => (
    <Field label={label}>
      <SaveInput
        disabled={!editable}
        value={key === 'prod' ? r.dates.prod : r[key]}
        onSave={(value) => act('PATCH', '', { [key]: value })}
        {...rest}
      />
    </Field>
  );
  const facts = [
    ['Type', TYPE[r.type]],
    ['UAT date', fmtDate(r.dates.uat)],
    ['Release branch', r.branch],
    ...(r.clusters || []).map((c) => [`${c.env} cluster`, c.value]),
    ['Downtime', r.downtime ? 'Yes' : 'No'],
    ['Database change', r.database.needed ? 'Yes' : 'No'],
    ['Confluence', r.sources.confluence?.section],
  ].filter(([, value]) => value);
  return (
    <Section title="Release details">
      {r.overview && <p className="prewrap">{r.overview}</p>}
      <div className="fields">
        {edit('changeNumber', 'Change number', { placeholder: 'CHG0012345' })}
        {edit('deployer', 'Main deployer')}
        {edit('secondDeployer', 'Secondary deployer')}
        {edit('prod', 'PROD date', { type: 'date' })}
        {edit('windowStart', 'Window start', { type: 'datetime-local' })}
        {edit('windowEnd', 'Window end', { type: 'datetime-local' })}
        <Field label="Time zone">
          <TimeZoneSelect
            disabled={!editable}
            value={r.timeZone}
            onChange={(timeZone) => act('PATCH', '', { timeZone })}
          />
        </Field>
      </div>
      <dl className="facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Deployments({ rb, act, editable }) {
  return (
    <Section title="Deployments" about={editable ? 'Choose a cell to record a result.' : ''} flush>
      <Table columns={['Name', 'Build', 'Roll back to', ...ENVS]} className="matrix">
        {rb.release.targets.map((t) => {
          const good = rb.last[t.id]?.PROD;
          const previous = rb.lastAttempt?.[t.id];
          return (
            <tr key={t.id}>
              <th scope="row">{t.name}</th>
              <td>
                <SaveInput
                  className="build"
                  aria-label={`Build number of ${t.name}`}
                  disabled={!editable}
                  value={t.build}
                  onSave={(value) => act('PATCH', '', { build: { targetId: t.id, value } })}
                />
              </td>
              <td>
                {good?.build ? (
                  <>
                    <span className="mono">{good.build}</span>
                    <div className="small muted">
                      {fmtDate(good.at)}
                      {good.note && `, ${good.note}`}
                    </div>
                  </>
                ) : (
                  <Link className="small" to="/history">
                    Not recorded
                  </Link>
                )}
                {['failed', 'rolled-back'].includes(previous?.status) && (
                  <div className="small">
                    <State kind="bad">Last try: {previous.statusLabel}</State> {previous.note}
                  </div>
                )}
              </td>
              {ENVS.map((env) => (
                <Deployment
                  key={env}
                  target={t}
                  timeZone={rb.release.timeZone}
                  env={env}
                  result={rb.matrix[t.id][env]}
                  act={act}
                  editable={editable}
                />
              ))}
            </tr>
          );
        })}
      </Table>
    </Section>
  );
}

/** One cell: the result of one service in one environment. Opens a small form. */
function Deployment({ timeZone, target, env, result, act, editable }) {
  const { status, message, say } = useApp();
  const [open, setOpen] = useState(false);
  const dialog = useRef();
  useEffect(() => {
    if (open) dialog.current.showModal();
  }, [open]);
  const recorded = result.status !== 'none';
  const save = async (e) => {
    e.preventDefault();
    if (await act('PATCH', `/deployments/${target.id}/${env}`, formValues(e.currentTarget), 'Saved')) setOpen(false);
  };
  return (
    <td>
      <button
        className="cell"
        disabled={!editable}
        aria-label={`${target.name} in ${env}: ${result.statusLabel}. Change`}
        onClick={() => {
          say(''); // no old message inside the form
          setOpen(true);
        }}
      >
        <State id={result.status}>{result.statusLabel}</State>
        {recorded && (
          <span className="small muted">{[result.build, fmtTime(result.at, timeZone)].filter(Boolean).join(', ')}</span>
        )}
        {result.note && <span className="small">{result.note}</span>}
      </button>
      {open && (
        <dialog ref={dialog} onClose={() => setOpen(false)}>
          <form className="stack" onSubmit={save}>
            <h2>
              {target.name} in {env}
            </h2>
            {message?.kind === 'bad' && <Note kind="bad">{message.text}</Note>}
            <Field label="Result">
              <select name="status" defaultValue={recorded ? result.status : 'success'}>
                {Object.entries(status.labels.deploy).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Build number">
              <input name="build" defaultValue={result.build || target.build} />
            </Field>
            <Field label="Issues or notes">
              <Speak>
                <textarea name="note" defaultValue={result.note} />
              </Speak>
            </Field>
            <div className="row">
              <button className="primary">Save</button>
              <button type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
    </td>
  );
}
