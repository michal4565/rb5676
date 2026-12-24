// Making a release, one question at a time: find it, what is deployed, what changes, the details, check and create.
import { useEffect, useState } from 'react';
import { Field, Link, Loaded, Note, Page, Section, api, go, useApp, useLoad, useUrl } from './lib.jsx';
import { myTimeZone } from './time-zone.jsx';
import { useProcedures } from './procedures.jsx';
import { ReleaseStep, STEPS, Stepper } from './release-steps.jsx';

const NO_SOURCE = {
  jiraKey: '',
  jiraEmail: '',
  confluenceUrl: '',
  query: '',
  endText: '',
  jiraText: '',
  confluenceText: '',
};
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
// The form is kept while the browser tab is open, so nothing is lost by looking at another page.
const DRAFT = 'runbook-new-release';
const readDraft = () => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT)) || {};
  } catch {
    return {};
  }
};

const fromEntry = ({ jiraKey = '', confluenceUrl = '', query = '', endText = '' }) => ({
  ...NO_SOURCE,
  jiraKey,
  confluenceUrl,
  query,
  endText,
});

export function NewRelease() {
  const { status, run, canEdit } = useApp();
  const [kept] = useState(readDraft);
  const [source, setSource] = useState({ ...NO_SOURCE, ...kept.source });
  const [found, setFound] = useState(kept.found || null);
  const [release, setRelease] = useState(kept.release || null);
  const [step, setStep] = useState(kept.step || 'find');
  const [busy, setBusy] = useState(false);
  const recent = useLoad('/recent');
  const { entries = [], teamPage = '' } = recent.data || {};
  // Start with what this person entered last time.
  useEffect(() => {
    if (!recent.data) return;
    const last = recent.data.entries[0] || { confluenceUrl: recent.data.teamPage };
    setSource((now) => {
      const { jiraEmail, ...rest } = now;
      const start = Object.values(rest).some(Boolean) ? now : fromEntry(last);
      return { ...start, jiraEmail: jiraEmail || recent.data.jiraEmail };
    });
  }, [recent.data]);
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify({ source, found, release, step }));
    } catch {
      /* too large to keep */
    }
  }, [source, found, release, step]);

  // The e-mail stays when another ticket is chosen.
  const use = (entry) => setSource((now) => ({ ...fromEntry(entry), jiraEmail: now.jiraEmail }));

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
      if (answer.jiraEmail) setSource((now) => ({ ...now, jiraEmail: answer.jiraEmail }));
      recent.reload();
      // Straight to the first question when the release ticket could be read. The page only adds details.
      const isRead = answer.draft?.findings || (answer.draft && !answer.errors.length);
      if (isRead && !sectionId) setStep('what');
    }
  };
  const startAgain = () => {
    setFound(null);
    setRelease(null);
    setStep('find');
    use(entries[0] || { confluenceUrl: teamPage });
  };
  const forget = async () => {
    if (await run(() => api('DELETE', '/recent'), 'Your earlier entries were removed')) {
      use({});
      recent.reload();
    }
  };
  const create = async () => {
    const rb = await run(
      () => api('POST', '/runbooks', { ...release, timeZone: release.timeZone || myTimeZone() }),
      'Runbook created',
    );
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
  const errors = found?.errors.map((e) => (
    <Note key={e.source + e.message} kind="bad" title={e.source} role="alert">
      {e.message}
    </Note>
  ));
  const warnings = found?.warnings.length > 0 && (
    <Note kind="warn" title="Please check">
      <ul>
        {found.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </Note>
  );
  const mustPaste = !status.jira || !status.confluence || source.jiraText || source.confluenceText;
  return (
    <Page
      title="New release"
      back={<Link to="/">Releases</Link>}
      about="Answer a few questions. The app then puts the whole runbook together."
      actions={(found || release) && <button onClick={startAgain}>Start again</button>}
    >
      <Wizard
        first="find"
        release={release}
        setRelease={setRelease}
        findings={found?.draft?.findings}
        notes={
          <>
            {errors}
            {warnings}
          </>
        }
        step={step}
        setStep={setStep}
        onSave={create}
      >
        <Section title="Which release is it?" about="What you enter is remembered for next time.">
          {entries.length > 1 && (
            <div className="recent">
              <span className="small muted">Used before:</span>
              {entries.slice(0, 5).map((e) => (
                <button key={e.at} type="button" className="chip" title={e.title} onClick={() => use(e)}>
                  {[e.jiraKey, e.query].filter(Boolean).join(', ') || `Page ${e.confluenceUrl}`}
                </button>
              ))}
              <button type="button" className="plain small" onClick={forget}>
                Clear
              </button>
            </div>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              read();
            }}
          >
            <p className="muted small">
              The release ticket decides what is deployed. The app reads it, then opens every Jira ID in it.
            </p>
            <div className="fields fill">
              <Field label="Jira ticket number (RFP)" hint={status.jiraAddress && `From ${status.jiraAddress}`}>
                {input('jiraKey', { placeholder: 'ABC-12345' })}
              </Field>
              {status.jiraNeedsEmail && (
                <Field label="Jira e-mail" hint="Of the person who made the Jira token. Kept when it works.">
                  {input('jiraEmail', { type: 'email', placeholder: 'first.last@company.com' })}
                </Field>
              )}
            </div>
            <h3>More details from Confluence (optional)</h3>
            <p className="muted small">
              Adds branches, test results and dates that the ticket leaves out. It never adds a service by itself.
            </p>
            <div className="fields fill">
              <Field
                label="Confluence page number"
                hint={status.confluenceAddress && `From ${status.confluenceAddress}. A page link works too.`}
              >
                {input('confluenceUrl', { placeholder: '123456789' })}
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
                <button type="button" className="plain" onClick={() => (setRelease(EMPTY_RELEASE), setStep('what'))}>
                  Fill it in by hand
                </button>
              )}
            </div>
          </form>
        </Section>

        {errors}
        {warnings}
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
        {release && (
          <div>
            <button className="primary" onClick={() => setStep('what')}>
              Continue with what was found
            </button>
          </div>
        )}
      </Wizard>
    </Page>
  );
}

/** The questions, with the list of them on top. The children are the extra first question of a new release. */
function Wizard({
  first,
  release,
  setRelease,
  findings,
  notes,
  step,
  setStep,
  onSave,
  saveLabel = 'Create the runbook',
  children,
}) {
  const steps = first ? [[first, 'Find the release'], ...STEPS] : STEPS;
  const ids = steps.map(([id]) => id);
  const now = release && ids.includes(step) ? step : ids[0];
  const go = (id) => {
    setStep(id);
    scrollTo(0, 0);
  };
  return (
    <>
      <Stepper steps={steps} now={now} go={release ? go : undefined} />
      <div key={now} className="stack enter">
        {now === first ? (
          children
        ) : (
          <Questions
            step={now}
            release={release}
            setRelease={setRelease}
            findings={findings}
            notes={notes}
            go={go}
            back={ids[ids.indexOf(now) - 1]}
            next={ids[ids.indexOf(now) + 1]}
            onSave={onSave}
            saveLabel={saveLabel}
          />
        )}
      </div>
    </>
  );
}

function Questions({ back, next, onSave, saveLabel, ...rest }) {
  const procedures = useProcedures(rest.release);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await onSave();
    setBusy(false);
  };
  return (
    <>
      <ReleaseStep {...rest} procedures={procedures} />
      <div className="row wizard-foot">
        {back && <button onClick={() => rest.go(back)}>Back</button>}
        {next && (
          <button className="primary" onClick={() => rest.go(next)}>
            Continue
          </button>
        )}
        {(!next || saveLabel !== 'Create the runbook') && (
          <button className={next ? '' : 'primary'} disabled={busy} onClick={save}>
            {busy ? 'Working' : saveLabel}
          </button>
        )}
      </div>
    </>
  );
}

export function EditRelease({ id }) {
  const state = useLoad(`/runbooks/${id}`);
  return <Loaded state={state}>{(rb) => <EditForm rb={rb} />}</Loaded>;
}

function EditForm({ rb }) {
  const { run } = useApp();
  const [release, setRelease] = useState({ ...EMPTY_RELEASE, ...rb.release });
  // A button such as "Fix this" opens the right question.
  const [step, setStep] = useState(useUrl().searchParams.get('step') || 'what');
  const save = async () => {
    if (await run(() => api('PUT', `/runbooks/${rb.id}/release`, release), 'Runbook rebuilt')) go(`/runbooks/${rb.id}`);
  };
  return (
    <Page
      title="Edit release"
      back={<Link to={`/runbooks/${rb.id}`}>{rb.release.title}</Link>}
      about="Saving rebuilds the steps from the current procedures. Finished steps stay finished."
    >
      <Wizard
        release={release}
        setRelease={setRelease}
        step={step}
        setStep={setStep}
        onSave={save}
        saveLabel="Save and rebuild"
      />
    </Page>
  );
}
