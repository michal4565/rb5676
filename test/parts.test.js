import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { checkDocs } from '../server/documents/checks.js';
import { guessRole } from '../server/documents/roles.js';
import { parseSteps } from '../server/documents/steps.js';
import { toHtml } from '../server/documents/to-html.js';
import { textOf } from '../server/html.js';
import { redact } from '../server/redact.js';
import { pageFromText, pageRef, readPage, normDates, sliceByText } from '../server/sources/confluence.js';
import { emailFromName } from '../server/sources/jira-email.js';
import { normaliseIssue } from '../server/sources/jira.js';
import { dashboardOf, lastMonths } from '../server/routes/dashboard.js';
import { neededProcedures } from '../server/runbook/needs.js';
import { outlineOf } from '../server/runbook/outline.js';
import { linker } from '../server/runbook/links.js';
import { dateText, dayIn, momentText, timeZoneOrEmpty, windowText } from '../server/time.js';
import { buildDraft, extractPlugins, readFlags } from '../server/runbook/analyse.js';
import { DEFAULT_CATALOG as catalog, DEFAULT_SETTINGS as settings, matchName } from '../server/catalog.js';
import { stepDoc, numberedDoc, pageStorage, issues, rfp, SHA } from './fixtures.js';

const saved = [];
const save = async (b, t) => {
  saved.push(t);
  return 'a'.repeat(40);
};

test('reads STEP documents from Word', async () => {
  const { steps, notes } = parseSteps(await toHtml('x.docx', await stepDoc(), save), 'S');
  assert.deepEqual(
    steps.map((s) => s.id),
    ['SVC-CFG-03', 'SVC-CFG-05', 'SVC-CFG-10', 'SVC-CFG-12'],
  );
  assert.equal(textOf(steps[0].do), 'Create each secret. Get the value in the approved way (TBD, OI-63).');
  assert.deepEqual(
    [steps[0].topic, steps[1].topic, steps[2].chgTag, steps[0].tbd],
    ['secret', 'config', 'post-check', true],
  );
  assert.deepEqual(steps[0].openItems, ['OI-63']);
  assert.match(steps[2].do, /<code>oc get configmap -n [\w-]+ \| grep &lt;SERVICE_NAME&gt;<\/code>/);
  assert.equal(notes[0].heading, 'Rules');
});

test('reads [n] documents from Word, with scope, topic and pictures', async () => {
  const { steps } = parseSteps(await toHtml('Config-Update.docx', await numberedDoc(), save), 'CU');
  assert.deepEqual(
    steps.map((s) => [s.id, s.scope, s.topic]),
    [
      ['CU-1.1', 'service', 'config'],
      ['CU-1.2', 'service', 'config'],
      ['CU-2.1', 'rhdh', 'config'],
      ['CU-2.4', 'rhdh', 'config'],
      ['CU-2.7', 'rhdh', 'config'],
      ['CU-3.2', 'both', 'secret'],
      ['CU-3.4', 'both', 'secret'],
    ],
  );
  assert.match(steps[1].body, /<img src="\/api\/assets\/a{40}"/);
  assert.deepEqual(saved, ['image/png']);
});

test('finds problems in the documents', async () => {
  const docs = [
    { name: 'a', html: await toHtml('a.docx', await stepDoc(), save) },
    { name: 'b', html: await toHtml('b.docx', await numberedDoc(), save) },
  ];
  const t = checkDocs(docs)
    .map((p) => p.text)
    .join('\n');
  for (const re of [
    /different spellings of the namespace/,
    /one object/,
    /replaces the whole secret/,
    /TAB/,
    /output\.json/,
  ])
    assert.match(t, re);
  assert.equal(checkDocs([docs[0]]).length, 0);
});

test('guesses the type from the real file names', () => {
  assert.deepEqual(
    [
      'deploy-rhdh-uat-prod-cob.docx',
      'Post-Deployment.docx',
      'Service-Deployment.docx',
      'Service-Config-Changes.docx',
      'Update-hcv-secrets.docx',
      'Pre-Deployment.docx',
      'Config-Update.docx',
    ].map(guessRole),
    [
      'rhdh-deployment',
      'post-deployment',
      'service-deployment',
      'service-config',
      'vault-secrets',
      'pre-deployment',
      'config-update',
    ],
  );
});

test('unsafe HTML is removed', async () => {
  const h = await toHtml(
    'x.html',
    Buffer.from(
      '<p onclick="x()">Hi<script>alert(1)</script><img src="https://evil.example/x.png"><a href="javascript:alert(1)">a</a></p>',
    ),
    save,
  );
  assert.doesNotMatch(h, /script|onclick|evil|javascript/);
});

test('secrets are removed, names are kept', () => {
  for (const s of [
    'password: hunter2Secret9',
    'api_token=abc123DEF456',
    '"token": "s3cr3tValue99"',
    'Authorization: Bearer abcdef0123456789abcdef',
    'ghp_abcdefghijklmnopqrstuv0123456789',
  ])
    assert.equal(redact(s).count, 1, s);
  for (const s of [
    'workspaceManagerToken: ${WS_MANAGER_TOKEN}',
    'X-Vault-Token: $VAULT_TOKEN',
    '"WS_MANAGER_TOKEN": "******"',
    `integrity: ${SHA}`,
    'token: WORKSPACES_MANAGER_AUTH_TOKEN',
    'export JIRA_PAT=*********',
  ])
    assert.equal(redact(s).count, 0, s);
});

test('Confluence: finds a panel by date in any format', () => {
  const page = pageFromText(JSON.stringify({ id: '1', title: 'T', body: { storage: { value: pageStorage } } }));
  for (const q of ['December 29', '12/29', 'Orion Release - CVE Remediation', '29-Dec-2026', '2026-12-29'])
    assert.match(readPage(page, { query: q }).section?.title || '', /CVE/, q);
  assert.match(readPage(page, { query: 'release December 4' }).section.title, /12\/04/);
  assert.equal(readPage(page, { query: 'January 9' }).section, null);
  const r = readPage(page, { query: '12/29' }).release;
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0].services, ['OneApproval Service', 'CIMS Service', 'Orion Service']);
  assert.deepEqual([r.items[0].jira, r.items[0].prs.length, r.items[1].jira], [['DEMO-759'], 3, ['DEMO-191']]);
  assert.deepEqual(
    r.services.map((s) => s.branch),
    ['main', 'main', 'main', ''],
  );
});

test('Confluence: rendered pages and plain text ranges', () => {
  const view =
    '<div class="expand-container"><div class="expand-control"><span class="expand-control-text">Release 12/29</span></div><div class="expand-content"><table><tr><th>PROD Release</th><td>12/29/2026</td></tr></table></div></div>';
  assert.equal(readPage({ storage: '', view }, { query: 'Dec 29' }).release.facts[0].value, '12/29/2026');
  const s = sliceByText('<p>a</p><p>Start here</p><p>b</p><p>Stop</p><p>c</p>', 'start here', 'stop');
  assert.equal(textOf(s.html), 'Start here\nb');
  assert.equal(normDates('Release 12/04/2026'), normDates('release Dec 4'));
});

test('addresses in .env may be longer than needed', () => {
  const { jira, confluence } = loadConfig({
    JIRA_BASE: 'https://site.example/rest/api/3/issue/',
    CONF_BASE: 'https://c.example/confluence/pages/viewpage.action',
  });
  assert.deepEqual([jira.base, confluence.base], ['https://site.example', 'https://c.example/confluence']);
});

test('the Jira e-mail is made from the name', () => {
  const make = (name, email, domain) => emailFromName({ name, email }, domain);
  assert.equal(make('Sam Rivera', 'jd12345@corp.test', 'example.com'), 'sam.rivera@example.com');
  assert.equal(make('Rivera, Sam (Contractor)', '', 'example.com'), 'sam.rivera@example.com');
  assert.equal(make('Zoë Q. Rivera', 'jd12345@corp.test'), 'zoe.rivera@corp.test');
  assert.equal(make('Sam Rivera', 'sam1.rivera@example.com', ''), 'sam1.rivera@example.com');
  assert.equal(make('Sam', '', 'example.com'), '');
  assert.equal(make('Sam Rivera', '', ''), '');
});

test('a Jira Cloud address needs an e-mail', () => {
  assert.equal(loadConfig({ JIRA_BASE: 'https://site.atlassian.net' }).jira.auth, 'basic');
  assert.equal(loadConfig({ JIRA_BASE: 'https://jira.example' }).jira.auth, 'bearer');
});

test('the finished runbook has numbered sections, and steps link to each other', () => {
  const step = (id, action, rest) => ({ id, key: id, title: id, action, status: 'todo', proof: [], ...rest });
  const phase = (id, when, steps) => ({ id, when, title: id, steps, references: [] });
  const outline = outlineOf(
    {
      number: 'RB-1',
      release: {
        title: 'R',
        type: 'hotfix',
        jiraKey: 'ABC-1',
        dates: {},
        windowStart: '2026-12-29T18:00',
        targets: [{ id: 'a', name: 'A', kind: 'service', jiras: ['ABC-1', 'ABC-2'], flags: { secret: true } }],
        items: [{ feature: 'Faster', jira: ['ABC-2'], assignee: 'Sam' }],
      },
      phases: [
        phase('pre', 'before', [step('PRE-01', '<p>$ oc get pods</p>'), step('PRE-02', 'Go to step RB-01.')]),
        phase('rollback', 'if-needed', [
          step('RB-01', '', { missing: true }),
          step('RB-02', 'See PRE-01, not PRE-010'),
        ]),
      ],
      matrix: {},
      last: {},
      signoffs: [],
      updates: [],
    },
    { jiraBase: 'https://site.example' },
  );
  const sections = outline.groups.flatMap((g) => g.sections);
  assert.deepEqual(
    sections.map((s) => s.id),
    ['deployed', 'updates', 'pre', 'rollback', 'signoffs', 'jira'],
  );
  const [first, second] = sections[2].blocks;
  assert.equal(first.parts[0][1], '<pre><code>$ oc get pods</code></pre>');
  assert.equal(second.parts[0][1], 'Go to step RB-01.', 'a step that is not written has no place to link to');
  assert.equal(sections[3].blocks[1].parts[0][1], 'See <a href="#step-3-1">step 3.1</a>, not PRE-010');
  assert.deepEqual(sections[1].changes[0], ['Vault secrets', 'Yes', ['A']], 'no link when there are no steps to go to');
  assert.deepEqual(sections[1].changes[2], ['Database', 'No', []]);
  assert.deepEqual(
    sections[5].blocks[0].rows.map((r) => [r[0].href, r[1]]),
    [
      ['https://site.example/browse/ABC-1', 'Release ticket'],
      ['https://site.example/browse/ABC-2', 'Faster'],
    ],
  );
  assert.equal(dateText('2026-12-29T18:00').replace(/\s/g, ' '), 'Dec 29, 2026, 6:00 PM');
});

test('the dashboard counts releases and services by month', () => {
  assert.deepEqual(lastMonths(3, '2026-01-31'), ['2025-11', '2025-12', '2026-01']);
  const done = (targetId, at, status, changeNumber, env = 'PROD') => ({
    targetId,
    name: targetId,
    at: `${at}T10:00:00Z`,
    status,
    changeNumber,
    env,
  });
  const d = dashboardOf(
    [
      done('a', '2025-12-30', 'success', 'CHG1'),
      done('b', '2026-01-02', 'rolled-back', 'CHG1'),
      done('a', '2026-01-20', 'issues', 'CHG2'),
      done('a', '2026-01-20', 'success', 'CHG2', 'UAT'),
      done('a', '2025-01-01', 'success', 'CHG0'),
    ],
    ['2025-12', '2026-01'],
  );
  assert.deepEqual([d.releases, d.deployments, d.good, d.bad], [2, 3, 2, 1]);
  assert.deepEqual(d.perMonth, [
    { good: 0, bad: 1 },
    { good: 1, bad: 0 },
  ]);
  assert.deepEqual(
    d.services.map((s) => [s.id, s.good, s.bad]),
    [
      ['a', 2, 0],
      ['b', 0, 1],
    ],
  );
});

test('times are shown in the time zone of the runbook', () => {
  const plain = (text) => text.replace(/\s/g, ' ');
  const zone = 'America/Chicago';
  assert.equal(plain(momentText('2026-12-30T01:10:00Z', zone)), 'Dec 29, 2026, 7:10 PM CST');
  assert.equal(plain(momentText('2026-07-01T01:10:00Z', zone)), 'Jun 30, 2026, 8:10 PM CDT');
  assert.equal(
    plain(windowText('2026-12-29T18:00', '2026-12-29T22:00', zone)),
    'Dec 29, 2026, 6:00 PM to 10:00 PM CST',
  );
  assert.equal(dayIn('2027-01-01T02:00:00Z', zone), '2026-12-31');
  assert.deepEqual([timeZoneOrEmpty('Dallas'), timeZoneOrEmpty(zone)], ['', zone]);
});

test('tickets and tools in a step become links', () => {
  const release = { jiraKey: 'ABC-1', targets: [], items: [{ jira: ['XY-2'] }] };
  const add = linker(release, {
    jiraBase: 'https://site.example',
    tools: [{ pattern: '\\blight ?speed\\b', url: 'https://ls.example/a?b=1&c=2' }],
  });
  const a = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  assert.equal(add('See <code>ABC-1</code>'), `See <code>${a('https://site.example/browse/ABC-1', 'ABC-1')}</code>`);
  assert.equal(
    add('Lightspeed, XY-77'),
    `${a('https://ls.example/a?b=1&amp;c=2', 'Lightspeed')}, ${a('https://site.example/browse/XY-77', 'XY-77')}`,
  );
  for (const same of ['Step SVC-CFG-12, UTF-8', '<a href="/x">ABC-1</a>', '<pre>echo ABC-1</pre>', '<img alt="ABC-1">'])
    assert.equal(add(same), same);
  assert.equal(linker(release)('ABC-1 in Lightspeed'), 'ABC-1 in Lightspeed', 'no address, no link');
});

test('Confluence links', () => {
  assert.deepEqual(pageRef('https://c.example/confluence/pages/viewpage.action?pageId=319&spaceKey=C1#x'), {
    id: '319',
  });
  assert.deepEqual(pageRef('https://c.example/display/AB/My+Page'), { space: 'AB', title: 'My Page' });
  assert.deepEqual(pageRef('https://c.example/confluence/spaces/AB/pages/319/My+Page'), { id: '319' });
  assert.deepEqual(pageRef(' 1234567890 '), { id: '1234567890' });
  assert.deepEqual(pageRef('PAGE_ID="1234567890"'), { id: '1234567890' });
  assert.deepEqual(pageRef('https://c.example/confluence/x/PwE'), { id: '319' }, 'a short link holds the number');
  assert.throws(() => pageRef('hello'), /Page Information/);
});

test('service names match the way they are written', () => {
  const id = (s) => matchName(catalog, s)?.id;
  assert.deepEqual(
    [
      'OpenShift Service',
      'Message Producer Service',
      'CIMS Service',
      '177.orion',
      '000001.orion.cims-services',
      '000001.orion.messages-producer',
      '000001.orion.topsdb',
      'Tops DB Service',
      'Orion Service',
      'CMDB Service',
      '000001.orion.netutils-service',
      'Netutils Service',
    ].map(id),
    [
      'openshift-service',
      'messages-producer',
      'cims-services',
      undefined,
      'cims-services',
      'messages-producer',
      'topsdb',
      'topsdb',
      'orion-services',
      'cmdb-service',
      'netutils-service',
      'netutils-service',
    ],
  );
});

test('change flags: yes, no and unclear', () => {
  const v = (t) => Object.fromEntries(Object.entries(readFlags(t, 'x')).map(([k, f]) => [k, f.value]));
  assert.deepEqual(v('Secret/Config Update: Yes'), { config: 'yes', secret: 'yes' });
  assert.deepEqual(v('Database update: N/A'), { database: 'no' });
  assert.deepEqual(v('vault update is required'), { secret: 'yes' });
  assert.deepEqual(v('No config change.'), { config: 'no' });
  assert.deepEqual(v('Tops DB Service\nhttps://x.example/config/new-url'), {});
});

test('plugin versions pair with the right integrity value', () => {
  const B = SHA.replace('Ab3', 'Zz9');
  assert.deepEqual(
    extractPlugins(
      `- integrity: ${SHA}\n  package: '@orion/plugin-a@1.0.0'\n- integrity: ${B}\n  package: '@orion/plugin-b@2.0.1'`,
    ),
    [
      { package: '@orion/plugin-a', version: '1.0.0', integrity: SHA },
      { package: '@orion/plugin-b', version: '2.0.1', integrity: B },
    ],
  );
  // Package first, value second.
  assert.deepEqual(
    extractPlugins(`@orion/plugin-a@1.0.0\n${SHA}\n@orion/plugin-b@2.0.1\n${B}`).map((p) => p.integrity),
    [SHA, B],
  );
  // A stray mention does not shift the pairs, and an unclear order is left empty.
  assert.deepEqual(
    extractPlugins(`Upgrade @orion/plugin-b 2.0.1\n- integrity: ${SHA}\n  package: '@orion/plugin-a@1.0.0'`).map(
      (p) => p.integrity,
    ),
    ['', SHA],
  );
  assert.deepEqual(
    extractPlugins(`${SHA} ${B} @orion/plugin-a@1.0.0 @orion/plugin-b@2.0.1`).map((p) => p.integrity),
    ['', ''],
  );
});

test('builds a draft from both sources', () => {
  const all = Object.values(issues).map(normaliseIssue);
  const page = readPage(pageFromText(pageStorage), { query: '12/29' });
  const d = buildDraft({
    jira: { root: all[0], issues: all.slice(1) },
    conf: { page: {}, ...page },
    catalog,
    settings,
  });
  const t = Object.fromEntries(d.targets.map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(t).sort(), [
    'cims-services',
    'oneapproval',
    'orion-services',
    'rhdh',
    'workspace-manager',
  ]);
  assert.equal(d.targets.at(-1).id, 'rhdh');
  assert.deepEqual(
    [t['workspace-manager'].flags.secret, t['workspace-manager'].flags.config, t['cims-services'].flags.config],
    [true, true, false],
  );
  assert.deepEqual(t.rhdh.plugins, [{ package: '@orion/plugin-devspaces', version: '1.4.2', integrity: SHA }]);
  assert.deepEqual(
    [d.dates.prod, d.dates.uat, d.deployer, d.database.needed, d.type, d.changeNumber],
    ['2026-12-29', '2026-12-22', 'Pat', false, 'maintenance', ''],
  );
  assert.match(d.warnings.join('\n'), /PR call .* is after the UAT release/);
  assert.match(d.warnings.join('\n'), /branch is empty/);
  assert.equal(t['cims-services'].prs.length, 1);
});

test('reads every line of the release ticket (RFP)', () => {
  const root = normaliseIssue(rfp);
  const other = (key, summary) =>
    normaliseIssue({ key, fields: { summary, components: [], comment: { comments: [] } } });
  // C12345B-503 could not be read, so only its title in the list is known.
  const related = [
    other('C12345B-501', 'Network policy – Validation implementation'),
    other('C12345B-590', 'Prepare the notes'),
  ];
  const d = buildDraft({ jira: { root, issues: related }, conf: null, catalog, settings });
  assert.deepEqual(
    d.targets.map((t) => t.id),
    ['rhdh'],
    'a title that mentions OneApproval does not add it',
  );
  assert.deepEqual(d.targets[0].flags, { config: false, secret: false, restart: true });
  assert.deepEqual([d.dates.uat, d.dates.prod], ['2026-11-25', '2026-12-03']);
  assert.deepEqual(
    [d.branch, d.targets[0].branch, d.downtime, d.overview],
    ['release/2026_Q4_DEC03', 'release/2026_Q4_DEC03', true, 'Fixes for the self service pages.'],
  );
  assert.deepEqual(d.clusters, [
    { env: 'UAT', value: 'uat-one' },
    { env: 'PROD & COB', value: 'prod-one, cob-one' },
  ]);
  assert.deepEqual(
    d.items.map((i) => i.jira[0]),
    ['C12345B-501', 'C12345B-502', 'C12345B-503'],
  );
  assert.equal(d.items[2].feature, 'Field Order in OneApproval');
  assert.deepEqual(d.validation, ['Validate the health of the service and validate the terminal log']);
  assert.equal(d.database.needed, false);
  const warnings = d.warnings.join('\n');
  for (const re of [
    /release branch is release\/2026_Q4_DEC03, not main/,
    /C12345B-502 talks about database/,
    /C12345B-503 mentions OneApproval/,
    /C12345B-590 \(Prepare the notes\)/,
  ])
    assert.match(warnings, re);
  assert.doesNotMatch(JSON.stringify(d), /C12345B-400/, 'the parent epic is not a change');
});

test('tells a mistake in a shared document once, and never calls that document ready', () => {
  const step = (topic) => ({ title: topic, topic, scope: 'service' });
  const doc = {
    id: 'd1',
    name: 'Config-Update.docx',
    role: 'config-update',
    html: '<p>X-Vault-Token v1/kv "data": [ ]</p>',
    steps: [step('secret'), step('config')],
  };
  const target = { name: 'Orion Services', kind: 'service', flags: { secret: true, config: true } };
  const needs = neededProcedures({ targets: [target] }, [doc]);
  const [vault, config] = ['vault', 'config.service'].map((id) => needs.find((n) => n.id === id));
  assert.equal(vault.sameMistakeAs, undefined);
  assert.equal(config.sameMistakeAs, 'Vault secrets');
  assert.ok(config.problems.some((p) => p.level === 'stop'));
});
