import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadConfig } from '../server/config.js';
import { checkDocs } from '../server/documents/checks.js';
import { ROLES, guessRole } from '../server/documents/roles.js';
import { parseSteps } from '../server/documents/steps.js';
import { toHtml } from '../server/documents/to-html.js';
import { textOf } from '../server/html.js';
import { redact } from '../server/redact.js';
import { pageFromText, pageRef, readPage, normDates, sliceByText } from '../server/sources/confluence.js';
import { emailFromName } from '../server/sources/jira-email.js';
import { normaliseIssue } from '../server/sources/jira.js';
import { dashboardOf, lastMonths } from '../server/routes/dashboard.js';
import { docsInUse, readName, resolveDoc } from '../server/documents/scope.js';
import { generate } from '../server/runbook/generate.js';
import { neededProcedures } from '../server/runbook/needs.js';
import { outlineOf } from '../server/runbook/outline.js';
import { linker } from '../server/runbook/links.js';
import { dateText, dayIn, momentText, timeZoneOrEmpty, windowText } from '../server/time.js';
import { buildDraft } from '../server/runbook/draft.js';
import { extractPlugins, readFlags } from '../server/runbook/analyse.js';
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
  assert.deepEqual(v('api_token: [REMOVED: secret]'), {}, 'a removed token is not a change');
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

test('the file name says what a document is for, and for which service', () => {
  const read = (name) => {
    const { role, services, unknown, adds } = readName(name, catalog);
    return [role, services.join(), unknown, adds].join(' | ');
  };
  const cases = {
    // For everybody
    'Service-Deployment.docx': 'service-deployment |  |  | false',
    'Service-Deployment-v2 final.docx': 'service-deployment |  |  | false',
    'Pre-Deployment.docx': 'pre-deployment |  |  | false',
    'Orion-Post-Deployment.docx': 'post-deployment |  |  | false',
    'Config-Update.docx': 'config-update |  |  | false',
    'RHDH-and-Services-Config.docx': 'service-config |  |  | false',
    // For one service
    'CIMS-Service-Deployment.docx': 'service-deployment | cims-services |  | false',
    'OneApproval-Deployment.docx': 'service-deployment | oneapproval |  | false',
    'one approval deploy.docx': 'service-deployment | oneapproval |  | false',
    'OneApprovalDeployment_v2.docx': 'service-deployment | oneapproval |  | false',
    'Workspace-Manager.docx': 'service-deployment | workspace-manager |  | false',
    'ETL special steps.docx': 'service-deployment | etl |  | true',
    'Tops-DB-Deployment.docx': 'service-deployment | topsdb |  | false',
    'Tops-DB-Database.docx': 'database | topsdb |  | false',
    'CMDB-Service-Config.docx': 'service-config | cmdb-service |  | false',
    'Netutils-ConfigMap-and-Secrets.docx': 'service-config | netutils-service |  | false',
    'Grafana-Vault-Secrets.docx': 'vault-secrets | grafana |  | false',
    'CIMS-Rollback.docx': 'rollback | cims-services |  | false',
    'RHDH-Rollback.docx': 'rollback | rhdh |  | false',
    'CIMS-and-ETL-Deployment.docx': 'service-deployment | cims-services,etl |  | false',
    // A service that is not in the list is never used for the others
    'Billing-Service-Deployment.docx': 'service-deployment |  | billing | false',
    'Billing-Deployment.docx': 'service-deployment |  | billing | false',
    // Not a procedure
    'CIMS-Architecture.docx': 'reference | cims-services |  | false',
  };
  for (const [name, wanted] of Object.entries(cases)) assert.equal(read(name), wanted, name);
});

test('each service gets its own steps, and services and documents can come and go', () => {
  const doc = (name, titles) => {
    const steps = titles.map((title, i) => ({ id: `S${i}`, title, topic: 'both', scope: 'both' }));
    return { id: name, name, autoRole: true, version: 1, steps, notes: [], html: '' };
  };
  const target = (id, name) => ({ id, name, kind: 'service', flags: {}, variables: [], plugins: [] });
  const cims = target('cims-services', 'CIMS Service');
  const etl = target('etl', 'ETL');
  const all = [
    doc('Service-Deployment.docx', ['Build UAT', 'Deploy PROD']),
    doc('CIMS-Deployment.docx', ['CIMS in UAT', 'CIMS in PROD']),
    doc('ETL-special-steps.docx', ['Stop the scheduler']),
    doc('Rollback.docx', ['Go back']),
    doc('CIMS-Rollback.docx', ['Go back with CIMS']),
    doc('Billing-Service-Deployment.docx', ['Billing in PROD']),
  ];
  const steps = (docs, targets, services = catalog) => {
    const { phases } = generate({ draft: { targets }, docs: docsInUse(docs, services), catalog: services });
    return Object.fromEntries(phases.map((p) => [p.id, p.steps.map((s) => (s.missing ? 'MISSING' : s.title))]));
  };
  let found = steps(all, [cims, etl]);
  assert.deepEqual(found['uat.cims-services'], ['CIMS in UAT']);
  assert.deepEqual(found['deploy.cims-services'], ['CIMS in PROD'], 'in place of the general steps');
  assert.deepEqual(found['deploy.etl'], ['Deploy PROD', 'Stop the scheduler'], 'after the general steps');
  assert.deepEqual(found.rollback, ['Go back', 'Go back with CIMS']);
  assert.deepEqual(steps(all, [etl]).rollback, ['Go back'], 'CIMS is not deployed');

  // The document of a service is taken away: the general one is used again.
  const without = (...names) => all.filter((d) => !names.includes(d.name));
  assert.deepEqual(steps(without('CIMS-Deployment.docx'), [cims])['deploy.cims-services'], ['Deploy PROD']);
  // No general document: only the service without its own document has a gap.
  found = steps(without('Service-Deployment.docx', 'ETL-special-steps.docx'), [cims, etl]);
  assert.deepEqual([found['deploy.cims-services'], found['deploy.etl']], [['CIMS in PROD'], ['MISSING']]);

  // The unknown service is added to the list, and its document is used at once.
  const more = [...catalog, { id: 'billing', name: 'Billing Service', kind: 'service' }];
  assert.deepEqual(steps(all, [target('billing', 'Billing Service')], more)['deploy.billing'], ['Billing in PROD']);
  // A service is removed: its document is not used for the others.
  const fewer = catalog.filter((s) => s.id !== 'cims-services');
  assert.equal(resolveDoc(all[1], fewer).unknown, 'cims');
  const chosen = { ...all[0], services: ['cims-services'] };
  assert.equal(resolveDoc(chosen, fewer).unknown, 'cims-services', 'also when a person chose it');
  assert.deepEqual(steps(all, [etl], fewer)['deploy.etl'], ['Deploy PROD', 'Stop the scheduler']);

  const needs = neededProcedures({ targets: [cims, etl] }, docsInUse(without('Service-Deployment.docx'), catalog));
  const { state, docs } = needs.find((n) => n.id === 'services');
  assert.equal(state, 'ready');
  assert.deepEqual(docs[0].only, ['CIMS Service']);
});

test('the table of file names in the guide is true', async () => {
  const guide = await fs.readFile(new URL('../docs/HOW-TO-UPDATE.md', import.meta.url), 'utf8');
  const rows = [...guide.matchAll(/^\| `(.+?)` \| (.+?) \| (.+?) \|/gm)];
  assert.ok(rows.length > 10);
  for (const [, name, usedFor, who] of rows) {
    const { role, services } = resolveDoc({ name, autoRole: true }, catalog);
    const names = services.map((id) => catalog.find((s) => s.id === id).name).join(' and ');
    const all = role.startsWith('rhdh-') ? 'RHDH' : 'All services';
    assert.deepEqual([ROLES[role], names || all], [usedFor, who], name);
  }
});

// ---- The release ticket (RFP) is the source of truth
const ticket = (key, summary, lines = [], extra = {}) => ({
  ...normaliseIssue({ key, fields: { summary, components: [], comment: { comments: [] }, ...extra } }),
  description: lines.join('\n'),
});
const read = (lines, issues = [], conf = null) =>
  buildDraft({ jira: { root: ticket('REL-1', 'Release', lines), issues }, conf, catalog, settings });
const idsOf = (d) => d.targets.map((t) => t.id);
const answersOf = (d) =>
  Object.fromEntries(
    Object.entries(d.findings.answers).map(([k, a]) => [k, [a.value, a.services.join()].join(' ').trim()]),
  );

test('the RFP names no service: its Jira IDs are opened to find them', () => {
  const d = read(
    [
      'Release Branch : main',
      'Jira(PR) List :',
      '1. APP-1 - Faster approval list',
      'APP-2 (https://jira.example.com/browse/APP-2) : Sync of devices',
      'https://jira.example.com/browse/APP-3 : New page',
      'Secret/Config Update : Yes',
      'Restart Required : Yes',
    ],
    [
      ticket('APP-1', 'Faster list', ['PR https://git.example.com/org/000001.orion.oneapproval/pull/7']),
      ticket('APP-2', 'Sync of devices', ['The CIMS sync is slow.', 'Rotate the vault secret CIMS_API_TOKEN']),
      ticket('APP-3', 'New page', ['Uses @orion/plugin-pages@2.0.0']),
      { ...ticket('APP-9', 'Prepare settings', ['Add the config variable PAGE_LIMIT']), parent: 'APP-1' },
    ],
  );
  assert.deepEqual(idsOf(d), ['oneapproval', 'cims-services', 'rhdh']);
  assert.deepEqual(
    d.items.map((i) => [i.jira[0], i.feature, i.targets.join()]),
    [
      ['APP-1', 'Faster approval list', 'oneapproval'],
      ['APP-2', 'Sync of devices', 'cims-services'],
      ['APP-3', 'New page', 'rhdh'],
    ],
  );
  assert.deepEqual(answersOf(d), {
    config: 'yes OneApproval Service', // from the subtask
    secret: 'yes CIMS Service',
    database: 'unknown',
    restart: 'yes RHDH (Orion portal),OneApproval Service,CIMS Service',
  });
  const variables = Object.fromEntries(
    d.targets.map((t) => [t.id, t.variables.map((v) => [v.name, v.type, v.sensitive])]),
  );
  assert.deepEqual(variables, {
    oneapproval: [['PAGE_LIMIT', 'A', false]],
    'cims-services': [['CIMS_API_TOKEN', 'C', true]],
    rhdh: [],
  });
  assert.match(d.findings.services[0].why + d.findings.services[1].why, /APP-/);
});

test('details below "Secret/Config Update" go to the right service, up to the next label', () => {
  const d = read([
    'Deployable Service : OneApproval, CIMS and Workspace Manager',
    'Secret/Config Update : Yes, details below',
    '- CIMS Service: CIMS_URL and CIMS_PASSWORD',
    'Workspace Manager:',
    '- WS_TIMEOUT',
    'Validation after successful deployment :',
    '1. Check OneApproval with TEST_USER',
  ]);
  assert.deepEqual(idsOf(d), ['workspace-manager', 'oneapproval', 'cims-services']);
  assert.deepEqual(answersOf(d).config, 'yes Workspace Manager,CIMS Service');
  assert.deepEqual(answersOf(d).secret, 'yes CIMS Service');
  assert.deepEqual(
    d.targets.map((t) => t.variables.map((v) => v.name)),
    [['WS_TIMEOUT'], [], ['CIMS_URL', 'CIMS_PASSWORD']],
  );
});

test('a No in the RFP is followed, and a Jira ID that says otherwise is reported', () => {
  const lines = ['Deployable Service : CIMS Service', 'Jira(PR) List : APP-1', 'Database update : No'];
  const issues = [ticket('APP-1', 'New report', ['Create a new vault secret', 'Run the SQL script to add a table'])];
  let d = read([...lines, 'Secret/Config Update : No'], issues);
  assert.deepEqual(d.targets[0].flags, { config: false, secret: false, restart: false });
  assert.equal(d.database.needed, false);
  assert.match(d.warnings.join('\n'), /REL-1 says no secret change, but APP-1 says: "Create a new vault secret"/);
  assert.match(d.warnings.join('\n'), /REL-1 says no database change, but APP-1/);
  d = read(lines, issues);
  assert.equal(d.targets[0].flags.secret, true, 'when the RFP says nothing, the Jira ID decides');
});

test('what stays open is asked, never guessed', () => {
  const lines = ['Deployable Service : CIMS and OneApproval', 'Secret/Config Update : Yes'];
  let d = read([...lines, 'Jira list :', 'APP-1 : Small fixes'], [ticket('APP-1', 'Small fixes')]);
  assert.deepEqual([answersOf(d).config, answersOf(d).secret], ['yes', 'yes']);
  assert.ok(d.targets.every((t) => !t.flags.config && !t.flags.secret));
  assert.match(d.warnings.join('\n'), /not for which service/);
  assert.match(d.warnings.join('\n'), /APP-1 \(Small fixes\) does not say which service/);
  d = read(['Deployable Service : CIMS', 'Secret/Config Update : Yes']);
  assert.deepEqual(
    [d.targets[0].flags.config, d.targets[0].flags.secret],
    [true, true],
    'one service: both are ticked',
  );
});

test('the Confluence page adds details, and never a service or a change', () => {
  const page = readPage(pageFromText(pageStorage), { query: '12/29' });
  const conf = { page: {}, ...page };
  const lines = [
    'Deployable Service : CIMS Service',
    'PROD Release Date : 30 Dec 2026',
    'Jira(PR) List :',
    'DEMO-759 : Java updates',
  ];
  const d = read(lines, [ticket('DEMO-759', 'Java updates')], conf);
  assert.deepEqual(idsOf(d), ['cims-services']);
  assert.deepEqual(
    d.items.map((i) => i.jira[0]),
    ['DEMO-759'],
  );
  assert.deepEqual([d.items[0].assignee, d.targets[0].branch, d.targets[0].prs.length], ['Alex', 'main', 1]);
  assert.deepEqual([d.dates.prod, d.dates.uat], ['2026-12-30', '2026-12-22']);
  assert.deepEqual(
    d.findings.suggestions.map((s) => s.id).sort(),
    ['oneapproval', 'orion-services'],
    'offered, not added',
  );
  const warnings = d.warnings.join('\n');
  assert.match(warnings, /PROD release 2026-12-30, the Confluence page says 2026-12-29/);
  assert.match(warnings, /also lists DEMO-191/);
});
