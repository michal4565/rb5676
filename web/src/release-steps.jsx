// The questions of the release form. Each one is a screen of its own.
import { useState } from 'react';
import { Check } from 'lucide-react';
import { Field, Note, Section, State, fmtDate, fmtWindow, useLoad } from './lib.jsx';
import { Findings } from './findings.jsx';
import { TimeZoneSelect, myTimeZone } from './time-zone.jsx';
import { ServicePicker } from './services.jsx';
import { Procedure } from './procedures.jsx';
import { Speak } from './speak.jsx';
import { Evidence, Target, Variables } from './release-target.jsx';

export const STEPS = [
  ['what', 'What is deployed'],
  ['changes', 'Vault, configuration, database'],
  ['details', 'Change number, window, people'],
  ['check', 'Check and create'],
];
const NO_FLAGS = { config: false, secret: false, restart: false };

/** The list of questions on top. The ones that were passed show a check mark. */
export function Stepper({ steps, now, go }) {
  const at = steps.findIndex(([id]) => id === now);
  return (
    <ol className="stepper" style={{ '--count': steps.length, '--at': at }}>
      {steps.map(([id, label], i) => (
        <li key={id} className={i < at ? 'passed' : ''}>
          <button
            type="button"
            disabled={!go}
            aria-current={i === at ? 'step' : undefined}
            onClick={go && (() => go(id))}
          >
            <span className="place num">{i < at ? <Check size={15} aria-label="Done" /> : i + 1}</span>
            {label}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function ReleaseStep({ step, ...rest }) {
  const Screen = { what: What, changes: Changes, details: Details, check: CheckAll }[step];
  return <Screen {...rest} />;
}

/** "RHDH and 4 services" */
function whatText(targets) {
  const services = targets.filter((t) => t.kind !== 'rhdh').length;
  return (
    [
      services && `${services} ${services === 1 ? 'service' : 'services'}`,
      targets.length > services && 'RHDH (Orion portal)',
    ]
      .filter(Boolean)
      .join(' and ') || 'Nothing is chosen yet'
  );
}

// ---- 1. What is deployed
function What({ release: r, setRelease, findings, notes }) {
  const services = useLoad('/catalog');
  const setTargets = (targets) => setRelease({ ...r, targets });
  const move = (index, by) => {
    const targets = [...r.targets];
    [targets[index], targets[index + by]] = [targets[index + by], targets[index]];
    setTargets(targets);
  };
  const newTarget = (id) => {
    const { name, kind } = services.data.find((c) => c.id === id);
    return {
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
  };
  // A service that stays chosen keeps everything that was entered for it.
  const choose = (ids) => setTargets(ids.map((id) => r.targets.find((t) => t.id === id) || newTarget(id)));
  const ids = r.targets.map((t) => t.id);
  // Services go before RHDH, because that is the deployment order.
  const add = (id) => {
    const target = newTarget(id);
    const firstRhdh = r.targets.findIndex((t) => t.kind === 'rhdh');
    const at = target.kind === 'service' && firstRhdh >= 0 ? firstRhdh : r.targets.length;
    setTargets(r.targets.toSpliced(at, 0, target));
  };
  return (
    <>
      {findings && services.data && <Findings findings={findings} chosen={ids} onAdd={add} />}
      {notes}
      <Section
        title="What is being deployed?"
        about={`${whatText(r.targets)}. They are deployed in this order.`}
        actions={services.data && <ServicePicker services={services.data} chosen={ids} onDone={choose} />}
      >
        {!r.targets.length && (
          <Note kind="warn" title="Nothing is chosen yet">
            Choose RHDH, one or more services, or both.
          </Note>
        )}
        {r.targets.map((t, i) => (
          <Target
            key={t.id}
            target={t}
            place={i + 1}
            set={(next) => setTargets(r.targets.map((x, j) => (j === i ? next : x)))}
            remove={() => setTargets(r.targets.filter((_, j) => j !== i))}
            up={i > 0 && (() => move(i, -1))}
            down={i < r.targets.length - 1 && (() => move(i, 1))}
          />
        ))}
      </Section>
    </>
  );
}

// ---- 2. Vault, configuration, database
const KINDS = {
  secret: { title: 'Does a Vault secret change?', about: 'A token, password or key that is new or gets a new value.' },
  config: { title: 'Does the configuration change?', about: 'A URL, a ConfigMap value or another setting.' },
};
const isKind = { secret: (v) => v.sensitive, config: (v) => !v.sensitive };
const changesIn = (t, kind) => t.flags[kind] || t.variables.some(isKind[kind]);

function Question({ title, about, answer, onAnswer, children }) {
  return (
    <section className={`section question ${answer ? 'yes' : ''}`}>
      <header>
        <div>
          <h2>{title}</h2>
          <p className="muted small">{about}</p>
        </div>
        <div className="yesno" role="group" aria-label={title}>
          {[
            [true, 'Yes'],
            [false, 'No'],
          ].map(([value, label]) => (
            <button key={label} type="button" aria-pressed={answer === value} onClick={() => onAnswer(value)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      {children}
    </section>
  );
}

function Changes({ release: r, setRelease, procedures }) {
  const [asked, setAsked] = useState({}); // "Yes" was clicked, and no service is chosen yet
  const { list, ask } = procedures;
  const needs = (test) => (list || []).filter((n) => test(n.id));
  const setTarget = (target) => setRelease({ ...r, targets: r.targets.map((t) => (t.id === target.id ? target : t)) });
  const setKind = (t, kind, yes) => ({
    ...t,
    flags: { ...t.flags, [kind]: yes },
    variables: yes ? t.variables : t.variables.filter((v) => !isKind[kind](v)),
  });
  const answer = (kind, yes) => {
    const listed = r.targets.some((t) => t.variables.some(isKind[kind]));
    if (!yes && listed && !confirm('The names you listed for this are removed. Continue?')) return;
    setAsked({ ...asked, [kind]: yes });
    const only = r.targets.length === 1;
    if (!yes || only) setRelease({ ...r, targets: r.targets.map((t) => setKind(t, kind, yes)) });
  };
  const setDatabase = (changes) => setRelease({ ...r, database: { ...r.database, ...changes } });
  const changed = r.targets.filter((t) => changesIn(t, 'secret') || changesIn(t, 'config'));
  const said = r.targets.flatMap((t) => t.evidence);

  return (
    <>
      {said.length > 0 && (
        <Section>
          <Evidence list={said} />
        </Section>
      )}
      {Object.entries(KINDS).map(([kind, { title, about }]) => {
        const chosen = r.targets.filter((t) => changesIn(t, kind));
        const yes = chosen.length > 0 || !!asked[kind];
        return (
          <Question key={kind} title={title} about={about} answer={yes} onAnswer={(value) => answer(kind, value)}>
            {yes && (
              <div className="body enter">
                <div className="row" role="group" aria-label="For which services">
                  <span className="small muted">For which ones?</span>
                  {r.targets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="chip"
                      aria-pressed={changesIn(t, kind)}
                      onClick={() => setTarget(setKind(t, kind, !changesIn(t, kind)))}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
                {!chosen.length && <State kind="warn">Choose at least one.</State>}
                {needs((id) => (kind === 'secret' ? id === 'vault' : id.startsWith('config.'))).map((n) => (
                  <Procedure key={n.id} need={n} onChanged={ask} />
                ))}
              </div>
            )}
          </Question>
        );
      })}
      {changed.length > 0 && (
        <Section>
          {changed.map((t) => (
            <Variables key={t.id} target={t} change={(changes) => setTarget({ ...t, ...changes })} />
          ))}
        </Section>
      )}
      <Question
        title="Does a database change?"
        about="A new table or column, a script, or changed data."
        answer={r.database.needed}
        onAnswer={(needed) => setDatabase({ needed })}
      >
        {(r.database.needed || r.database.evidence?.length > 0) && (
          <div className="body enter">
            <Evidence list={r.database.evidence} />
            {r.database.needed && (
              <>
                <div className="fields two">
                  <Field label="What changes, and where the script is">
                    <Speak>
                      <textarea value={r.database.notes} onChange={(e) => setDatabase({ notes: e.target.value })} />
                    </Speak>
                  </Field>
                  <Field label="How to reverse it">
                    <Speak>
                      <textarea
                        value={r.database.rollback}
                        onChange={(e) => setDatabase({ rollback: e.target.value })}
                      />
                    </Speak>
                  </Field>
                </div>
                {needs((id) => id === 'database').map((n) => (
                  <Procedure key={n.id} need={n} onChanged={ask} />
                ))}
              </>
            )}
          </div>
        )}
      </Question>
    </>
  );
}

// ---- 3. Change number, window, people
function Details({ release: r, setRelease }) {
  const set = (changes) => setRelease({ ...r, ...changes });
  const text = (key, rest) => <input value={r[key] || ''} onChange={(e) => set({ [key]: e.target.value })} {...rest} />;
  const date = (key) => (
    <input
      type="date"
      value={r.dates[key] || ''}
      onChange={(e) => set({ dates: { ...r.dates, [key]: e.target.value } })}
    />
  );
  return (
    <>
      <Section title="When, and with which change number?">
        <div className="fields">
          <Field label="Change number" hint="You can add it later. PROD needs it.">
            {text('changeNumber', { placeholder: 'CHG0012345' })}
          </Field>
          <Field label="Change window start">{text('windowStart', { type: 'datetime-local' })}</Field>
          <Field label="Change window end">{text('windowEnd', { type: 'datetime-local' })}</Field>
          <Field label="Time zone">
            <TimeZoneSelect value={r.timeZone || myTimeZone()} onChange={(timeZone) => set({ timeZone })} />
          </Field>
          <Field label="UAT date">{date('uat')}</Field>
          <Field label="PROD date">{date('prod')}</Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={r.downtime} onChange={(e) => set({ downtime: e.target.checked })} />
          Users will notice downtime
        </label>
      </Section>
      <Section title="Who deploys?">
        <div className="fields">
          <Field label="Main deployer">
            <Speak>{text('deployer')}</Speak>
          </Field>
          <Field label="Secondary deployer">
            <Speak>{text('secondDeployer')}</Speak>
          </Field>
        </div>
      </Section>
      <Section title="About the release">
        <div className="fields">
          <Field label="Release name" wide>
            <Speak>{text('title')}</Speak>
          </Field>
          <Field label="Type">
            <select value={r.type} onChange={(e) => set({ type: e.target.value })}>
              <option value="planned">Planned release</option>
              <option value="maintenance">Maintenance (package upgrades)</option>
              <option value="hotfix">Hotfix</option>
            </select>
          </Field>
          <Field label="Release ticket">{text('jiraKey')}</Field>
          <Field label="Release branch">{text('branch')}</Field>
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
            <Speak>
              <textarea value={r.overview || ''} onChange={(e) => set({ overview: e.target.value })} />
            </Speak>
          </Field>
          <Field
            label="Checks after the deployment, one on each line"
            hint="These are added to the post-deployment steps"
            wide
          >
            <Speak>
              <textarea
                value={r.validation.join('\n')}
                onChange={(e) => set({ validation: e.target.value.split('\n') })}
              />
            </Speak>
          </Field>
        </div>
      </Section>
    </>
  );
}

// ---- 4. Check and create
/** [text, the question where it is answered] */
function stillMissing(r) {
  const flagged = r.targets.filter((t) => t.flags.secret || t.flags.config);
  return [
    !r.targets.length && ['Nothing is chosen to deploy', 'what'],
    !r.title && ['The release has no name', 'details'],
    !r.changeNumber && ['The change number is not entered', 'details'],
    !(r.windowStart && r.windowEnd) && ['The change window has no start and end', 'details'],
    !r.dates.prod && ['The PROD date is not set', 'details'],
    !r.deployer && ['Nobody is named as the main deployer', 'details'],
    !r.secondDeployer && ['Nobody is named as the secondary deployer', 'details'],
    ...flagged
      .filter((t) => !t.variables.length)
      .map((t) => [`${t.name}: a change was answered with Yes, but no names are listed`, 'changes']),
    r.database.needed && !r.database.rollback && ['It is not written how to reverse the database change', 'changes'],
  ].filter(Boolean);
}

function CheckAll({ release: r, go, procedures }) {
  const { list, ask } = procedures;
  const open = stillMissing(r);
  const forKind = (kind) => r.targets.filter((t) => changesIn(t, kind)).map((t) => t.name);
  const yesNo = (names) => (names.length ? `Yes: ${names.join(', ')}` : 'No');
  const facts = [
    ['Deployed', whatText(r.targets), 'what'],
    ['Vault secret change', yesNo(forKind('secret')), 'changes'],
    ['Configuration change', yesNo(forKind('config')), 'changes'],
    ['Database change', r.database.needed ? 'Yes' : 'No', 'changes'],
    ['Change number', r.changeNumber || 'Not entered', 'details'],
    ['Change window', fmtWindow({ ...r, timeZone: r.timeZone || myTimeZone() }) || 'Not set', 'details'],
    ['PROD date', fmtDate(r.dates.prod) || 'Not set', 'details'],
    ['Downtime', r.downtime ? 'Yes' : 'No', 'details'],
    ['Main deployer', r.deployer || 'Not named', 'details'],
    ['Secondary deployer', r.secondDeployer || 'Not named', 'details'],
  ];
  const isBad = (n) => n.state === 'missing' || (!n.sameMistakeAs && n.problems.some((p) => p.level === 'stop'));
  const holes = (list || []).filter(isBad);
  const others = (list || []).filter((n) => !holes.includes(n));
  return (
    <>
      {holes.length > 0 && (
        <Section
          className="section alarm"
          title={
            holes.length === 1
              ? 'One procedure is missing or has a mistake'
              : `${holes.length} procedures are missing or have a mistake`
          }
          about="Fix it here now. You can still create the runbook, but then it has a hole in this place."
        >
          {holes.map((n) => (
            <Procedure key={n.id} need={n} onChanged={ask} />
          ))}
        </Section>
      )}
      <Section title="What goes into the runbook">
        <dl className="review">
          {facts.map(([label, value, where]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              <button type="button" className="plain small" aria-label={`Change: ${label}`} onClick={() => go(where)}>
                Change
              </button>
            </div>
          ))}
        </dl>
      </Section>
      {open.length > 0 && (
        <Section title="Still open" about="You can create the runbook now and add these later.">
          <ul className="gaps">
            {open.map(([text, where]) => (
              <li key={text}>
                <State kind="warn">{text}</State>
                <button type="button" className="plain small" onClick={() => go(where)}>
                  Fill this in
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Your procedures" about="The steps of the runbook come from these documents.">
        {others.map((n) => (
          <Procedure key={n.id} need={n} onChanged={ask} />
        ))}
      </Section>
    </>
  );
}
