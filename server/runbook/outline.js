// The finished runbook as one list of sections, in reading order. The Word file, the HTML file and the
// PDF are all made from this, so they always say the same. It holds what a reader needs to do the
// deployment. Where a step came from, and what is still missing, stays in the app.
//
// outline  { number, title, overview, facts: [[label, cell]], groups: [{ label, sections }] }
// section  { id, number, title, about, blocks, changes, phaseId, recordAt }. recordAt: where the app takes the results.
//           changes: [[label, 'Yes' or 'No', cell]], shown in the contents
// block    { type: 'comeBack', title, text, href, label } | { type: 'text', text } | { type: 'heading', text } | { type: 'table', columns, rows }
//          | { type: 'step', key, id, number, title, parts: [[label, html]], pictures: [{ id, caption }], result, recordAt }
//          result: { kind: 'good' | 'bad' | 'warn' | 'open', text, comment }
// cell     text, or { text, href }, or a list of these. A href that starts with # is a place in the same document.
import { ENVS, STEP_STATUS } from '../helpers.js';
import { esc } from '../html.js';
import { dateText, momentText, windowText } from '../time.js';
import { VAR_TYPES } from './generate.js';

const TYPE = { planned: 'Planned release', maintenance: 'Maintenance (package upgrades)', hotfix: 'Hotfix' };
const GROUPS = [
  ['before', 'Before the change window'],
  ['during', 'During the change window'],
  ['after', 'Testing and checks after the deployment'],
  ['if-needed', 'Only if something fails'],
];
const RESULT_KIND = { done: 'good', failed: 'bad', skipped: 'warn', na: 'open', doing: 'open' };
const NOT_WRITTEN = 'The steps for this part are not written yet. Ask the main deployer before you go on.';

const text = (value) => ({ type: 'text', text: value });
const heading = (value) => ({ type: 'heading', text: value });
const table = (columns, rows) => ({ type: 'table', columns, rows });
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Commands that are typed as a normal line in the Word procedure are shown as commands. */
const COMMAND =
  /<p>((?:\$ |curl |oc |kubectl |helm |git (?:clone|checkout|pull|push|tag|add|commit|merge)\b)[\s\S]*?)<\/p>/g;
const showCommands = (html) => html.replace(COMMAND, '<pre><code>$1</code></pre>');

/**
 * appUrl: the address of the app. With it, the file tells the reader to come back, and links to the right place.
 * A closed runbook has nothing left to record.
 */
export function outlineOf(v, { jiraBase = '', appUrl = '' } = {}) {
  const r = v.release;
  const home = appUrl && !v.closure ? `${appUrl}/runbooks/${v.id}` : '';
  const tickets = ticketsOf(r, jiraBase);
  const phases = (when) => v.phases.filter((p) => p.when === when).map((p) => phaseSection(v, p, home));
  const groups = [
    { label: 'This release', sections: [deployed(v), updates(v)] },
    ...GROUPS.map(([when, label]) => ({ label, sections: phases(when) })),
    {
      label: 'Records',
      sections: [home && comeBack(home), record(v), signoffs(v), teamUpdates(v), result(v), tickets],
    },
  ]
    .map((g) => ({ ...g, sections: g.sections.filter(Boolean) }))
    .filter((g) => g.sections.length);

  numberAll(groups);
  linkSteps(groups);
  return {
    number: v.number,
    title: r.title,
    overview: r.overview,
    facts: factsOf(r, tickets),
    start: home && {
      type: 'comeBack',
      title: 'Come back when you are done',
      text: 'Follow this copy step by step. Then record the results in Orion Runbook, so the team has the record.',
      href: `${home}#record`,
      label: 'Record the results',
    },
    groups,
  };
}

const comeBack = (home) => ({
  id: 'come-back',
  title: 'Record the results in Orion Runbook',
  blocks: [
    {
      type: 'comeBack',
      title: 'The deployment is over. Please finish the record.',
      text: 'Every part and step has the same number in the app as in this copy. If all went well, one click records it.',
      href: `${home}#record`,
      label: 'Open this runbook and record the results',
    },
    table(
      ['What to enter', 'Where'],
      [
        ['The result of each step, or of a whole part', { text: 'Mark all done', href: `${home}#record` }],
        ['What went wrong: write it in the comment of the step', { text: 'Overview', href: home }],
        ['Screenshots as evidence', { text: 'Overview', href: home }],
        ['Sign-offs and the final result', { text: 'Updates, sign-off, closing', href: `${home}?part=signoff` }],
      ],
    ),
  ],
});

function factsOf(r, tickets) {
  const builds = r.targets.filter((t) => t.build).map((t) => `${t.name}: ${t.build}`);
  return [
    ['Change number', r.changeNumber || 'Not entered yet'],
    ['Type of deployment', TYPE[r.type]],
    ['Build number', builds.join('\n')],
    ['Main deployer', r.deployer || 'Not named yet'],
    ['Secondary deployer', r.secondDeployer || 'Not named yet'],
    ['Change window', windowText(r.windowStart, r.windowEnd, r.timeZone)],
    ['UAT date', dateText(r.dates?.uat)],
    ['PROD date', dateText(r.dates?.prod)],
    ['Release branch', r.branch],
    ['Downtime', r.downtime ? 'Yes' : 'No'],
    ...(r.clusters || []).map((c) => [`${c.env} cluster`, c.value]),
    ['Jira tickets', tickets && { text: `${count(tickets.ticketCount, 'ticket')}, listed at the end`, href: '#jira' }],
  ].filter(([, value]) => value);
}

function deployed(v) {
  const { targets } = v.release;
  const services = targets.filter((t) => t.kind !== 'rhdh').length;
  const rhdh = targets.length > services;
  const what = [services && count(services, 'service'), rhdh && 'RHDH'].filter(Boolean).join(' and ');
  const anyBuild = targets.some((t) => t.build);
  const lastGood = (t) => v.last[t.id]?.PROD?.build || 'Not recorded';
  const plugins = targets.flatMap((t) => t.plugins || []);
  return {
    id: 'deployed',
    title: 'What is being deployed',
    about: what ? `${what}, in this order.` : 'Nothing is chosen yet.',
    blocks: [
      targets.length &&
        table(
          ['Order', 'Name', ...(anyBuild ? ['Build'] : []), 'Roll back to build', 'Restart'],
          targets.map((t, i) => [
            String(i + 1),
            t.name,
            ...(anyBuild ? [t.build] : []),
            lastGood(t),
            t.flags.restart ? 'Yes' : 'No',
          ]),
        ),
      plugins.length && heading('Plugin versions'),
      plugins.length &&
        table(
          ['Package', 'Version', 'Integrity'],
          plugins.map((p) => [p.package, p.version, p.integrity]),
        ),
    ].filter(Boolean),
  };
}

const sectionId = (phaseId) => phaseId.replace(/[^\w-]/g, '-');

/** Is there a Vault, configuration or database update? Each yes is a link to its steps. Then the values that change. */
function updates(v) {
  const r = v.release;
  const toSteps = (phaseId, label) =>
    v.phases.some((p) => p.id === phaseId) ? { text: label, href: `#${sectionId(phaseId)}` } : label;
  const secret = r.targets.filter((t) => t.flags.secret || t.variables?.some((x) => x.sensitive));
  const config = r.targets.filter((t) => t.flags.config || t.variables?.some((x) => !x.sensitive));
  const change = (label, targets) => [
    label,
    targets.length ? 'Yes' : 'No',
    targets.map((t) => toSteps(`config.${t.id}`, t.name)),
  ];
  const changes = [
    change('Vault secrets', secret),
    change('Configuration (ConfigMap)', config),
    [
      'Database',
      r.database?.needed ? 'Yes' : 'No',
      r.database?.needed ? [toSteps('database', 'Database changes')] : [],
    ],
  ];
  return {
    id: 'updates',
    title: 'Vault, configuration and database updates',
    changes,
    blocks: [
      table(['Update', 'Needed', 'Go to the steps'], changes),
      ...r.targets
        .filter((t) => t.variables?.length)
        .flatMap((t) => [
          heading(`Variables of ${t.name}`),
          table(
            ['Variable', 'Change', ...ENVS],
            t.variables.map((x) => [
              x.name + (x.oldName ? `\nwas ${x.oldName}` : ''),
              VAR_TYPES[x.type],
              ...ENVS.map((env) => (x.sensitive ? 'In Vault' : x.values?.[env] || '')),
            ]),
          ),
        ]),
    ],
  };
}

function phaseSection(v, phase, home) {
  const r = v.release;
  const suffix = (s) => (phase.id === 'close' ? r.targets.find((t) => t.id === s.targetId)?.name : '');
  const recordAt = home && `${home}?part=${encodeURIComponent(phase.id)}`;
  const toBlock = (s) => stepBlock(s, suffix(s), r.timeZone, recordAt);
  const blocks = [];
  if (phase.showDatabase)
    blocks.push(
      text(`Change: ${r.database.notes || 'Not described yet'}`),
      text(`How to reverse it: ${r.database.rollback || 'Not described yet'}`),
    );
  const own = phase.steps.filter((s) => s.key.startsWith('post~ticket~')); // tests asked for in the release ticket
  const usual = phase.steps.filter((s) => !own.includes(s));
  if (own.length) {
    blocks.push(heading('Tests for this release'), ...own.map((s) => ({ ...toBlock(s), parts: [] })));
    blocks.push(heading('Checks for every release'));
  }
  blocks.push(...usual.map(toBlock));
  if (phase.references.length)
    blocks.push(heading('Commands for these steps'), ...phase.references.map((s) => ({ ...toBlock(s), recordAt: '' })));
  return {
    id: sectionId(phase.id),
    phaseId: phase.id,
    recordAt,
    title: phase.title,
    about: phase.manual ? 'This service is deployed by hand. Check that these steps fit it before you start.' : '',
    blocks,
  };
}

function stepBlock(s, suffix, timeZone, recordAt) {
  if (s.missing) return text(NOT_WRITTEN);
  const parts = [
    ['Before you start', s.warning],
    ['When', s.when],
    ['Where', s.where],
    ['Do', [s.action, s.body].filter(Boolean).join('')],
    ['Expected', s.expected],
    ['If not', s.ifNot],
    ['Evidence', s.evidence],
    ['Note', s.note],
  ];
  const started = s.status !== 'todo';
  return {
    type: 'step',
    key: s.key,
    recordAt: recordAt && ['todo', 'doing'].includes(s.status) ? `${recordAt}&step=${encodeURIComponent(s.key)}` : '',
    sourceId: s.id,
    title: s.title + (suffix ? `: ${suffix}` : ''),
    parts: parts.filter(([, html]) => html).map(([label, html]) => [label, showCommands(html)]),
    pictures: s.proof.map((p) => ({ id: p.id, caption: `Added by ${p.by}, ${momentText(p.at, timeZone)}` })),
    result: started
      ? {
          kind: RESULT_KIND[s.status],
          text: [
            STEP_STATUS[s.status],
            s.by && `${s.status === 'done' ? 'signed off' : 'recorded'} by ${s.by}`,
            momentText(s.at, timeZone),
          ]
            .filter(Boolean)
            .join(', '),
          comment: s.comment,
        }
      : s.comment && { kind: 'open', text: STEP_STATUS.todo, comment: s.comment },
  };
}

function record(v) {
  const rows = v.release.targets.flatMap((t) =>
    Object.entries(v.matrix[t.id] || {})
      .filter(([, d]) => d.status !== 'none')
      .map(([env, d]) => [t.name, env, d.build, d.statusLabel, d.by, momentText(d.at, v.release.timeZone), d.note]),
  );
  return (
    rows.length && {
      id: 'record',
      title: 'Deployment results',
      blocks: [table(['Name', 'Environment', 'Build', 'Result', 'By', 'Time', 'Note'], rows)],
    }
  );
}

const signoffs = (v) => ({
  id: 'signoffs',
  title: 'Sign-offs',
  blocks: [
    table(
      ['Role', 'Decision', 'Name', 'Time', 'Comment'],
      v.signoffs.map((s) => [s.role, s.statusLabel, s.name, momentText(s.at, v.release.timeZone), s.comment]),
    ),
  ],
});

const teamUpdates = (v) =>
  v.updates.length && {
    id: 'team-updates',
    title: 'Updates from the team',
    blocks: [
      table(
        ['Time', 'From', 'Update'],
        v.updates.map((u) => [momentText(u.at, v.release.timeZone), `${u.by} (${u.role})`, u.text]),
      ),
    ],
  };

const result = (v) =>
  v.closure && {
    id: 'result',
    title: `Result: ${v.closure.outcomeLabel}`,
    blocks: [
      text(v.closure.summary),
      text(`Closed by ${v.closure.by}, ${momentText(v.closure.at, v.release.timeZone)}`),
      v.closure.exceptions && text(`Open items accepted: ${v.closure.exceptions}`),
    ].filter(Boolean),
  };

/** Every Jira ticket of the release once, with a link. */
function ticketsOf(r, jiraBase) {
  const about = new Map();
  const add = (key, what, assignee = '') => {
    if (!key) return;
    const known = about.get(key);
    if (!known) about.set(key, { what, assignee });
    else if (!known.what) Object.assign(known, { what, assignee });
  };
  add(r.jiraKey, 'Release ticket');
  for (const item of r.items || []) for (const key of item.jira) add(key, item.feature, item.assignee);
  for (const t of r.targets) for (const key of t.jiras) add(key, t.name);
  for (const key of r.regression || []) add(key, 'Regression test');
  if (!about.size) return null;
  const link = (key) => (jiraBase ? { text: key, href: `${jiraBase}/browse/${key}` } : key);
  const rows = [...about].map(([key, { what, assignee }]) => [link(key), what, assignee]);
  return {
    id: 'jira',
    title: `Jira tickets (${about.size})`,
    ticketCount: about.size,
    blocks: [table(['Ticket', 'What it is', 'Assignee'], rows)],
  };
}

function numberAll(groups) {
  groups
    .flatMap((g) => g.sections)
    .forEach((section, i) => {
      section.number = i + 1;
      section.blocks
        .filter((b) => b.type === 'step')
        .forEach((step, j) => {
          step.number = `${section.number}.${j + 1}`;
          step.id = `step-${section.number}-${j + 1}`;
        });
    });
}

/** The procedures name other steps by their own ID, such as SVC-CFG-12. Here that becomes a link to step 5.3. */
function linkSteps(groups) {
  const sections = groups.flatMap((g) => g.sections);
  const stepsOf = (section) => section.blocks.filter((b) => b.type === 'step');
  const all = sections.flatMap(stepsOf);
  for (const section of sections) {
    const own = stepsOf(section);
    const find = (id) => own.find((s) => s.sourceId === id) || all.find((s) => s.sourceId === id);
    for (const step of own)
      step.parts = step.parts.map(([label, html]) => [
        label,
        html.replace(/(<[^>]*>)|(?:\bstep )?\b([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+(?:\.\d+)*)\b/gi, (all, tag, id) => {
          const other = id && find(id);
          return other ? `<a href="#${other.id}">step ${esc(other.number)}</a>` : all;
        }),
      ]);
  }
}
