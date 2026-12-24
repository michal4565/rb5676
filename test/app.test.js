import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { Store } from '../server/store/index.js';
import { createApp } from '../server/app.js';
import { seed } from '../server/seed.js';
import { PNG, issues, pageStorage, numberedDoc, postDoc, stepDoc } from './fixtures.js';

let dir, store, server, fake, base, config;
const seenAuth = [];
let jiraSignIn = true;
let goodEmail = ''; // when set, Jira accepts only this one
const listen = (h) =>
  new Promise((r) => {
    const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s));
  });
const call = async (method, url, body, headers = {}) => {
  const form = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: {
      'X-Runbook': '1',
      'X-User': 'Pat',
      ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: form ? body : body && JSON.stringify(body),
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rb-'));
  // Stand-ins for Jira and Confluence that check the same headers as the real curl commands.
  fake = await listen((req, res) => {
    seenAuth.push(req.headers.authorization);
    const send = (c, j) => {
      res.writeHead(c, { 'content-type': 'application/json' });
      res.end(JSON.stringify(j));
    };
    if (req.url.endsWith('/rest/api/3/myself')) {
      const [email] = Buffer.from(req.headers.authorization.slice(6), 'base64').toString().split(':');
      return jiraSignIn && (!goodEmail || email === goodEmail) ? send(200, { displayName: 'Pat' }) : send(401, {});
    }
    const key = req.url.match(/\/rest\/api\/3\/issue\/([\w-]+)/)?.[1];
    if (key) return issues[key] ? send(200, issues[key]) : send(404, {});
    if (/\/wiki\/rest\/api\/content\/77\?/.test(req.url))
      return send(200, {
        id: '77',
        title: 'Orion Release',
        version: { number: 5 },
        body: { storage: { value: pageStorage } },
      });
    res.writeHead(302, { location: 'https://login.example/' });
    res.end();
  });
  const f = `http://127.0.0.1:${fake.address().port}`;
  config = loadConfig({
    RUNBOOK_DATA_DIR: dir,
    RUNBOOK_DOCS_DIR: path.join(dir, 'none'),
    JIRA_BASE: f,
    JIRA_EMAIL: 'a@example.com',
    JIRA_PAT: 't1',
    CONF_BASE: `${f}/wiki`,
    CONF_PAT: 't2',
  });
  store = await new Store(config).open();
  await seed(store, config);
  config.docsEvery = 50;
  server = (await createApp({ store, config })).listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  fake.close();
  await store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

let draft, rb;
const step = (v, re) => v.phases.flatMap((p) => p.steps).find((s) => re.test(s.key));

test('reads Jira and Confluence with the right sign-in for each', async () => {
  const r = await call('POST', '/api/import', {
    jiraKey: 'DEMO-500',
    confluenceUrl: 'https://c.example/pages/viewpage.action?pageId=77',
    query: 'December 29',
  });
  assert.deepEqual(r.body.errors, []);
  assert.ok(
    seenAuth.includes(`Basic ${Buffer.from('a@example.com:t1').toString('base64')}`) && seenAuth.includes('Bearer t2'),
  );
  draft = r.body.draft;
  assert.equal(draft.targets.length, 5);
  assert.match(r.body.warnings.join(' '), /possible password or token was removed/);
  assert.doesNotMatch(JSON.stringify(r.body), /abc123DEF456ghi789/);
});

test('one source failing does not stop the other; pasted answers work', async () => {
  let r = await call('POST', '/api/import', { jiraKey: 'NOPE-1', confluenceUrl: '77', query: '12/29' });
  assert.equal(r.body.errors[0].source, 'Jira');
  assert.ok(r.body.draft);
  r = await call('POST', '/api/import', { confluenceUrl: '999' });
  assert.match(r.body.errors[0].message, /sign-in page/);
  r = await call('POST', '/api/import', {
    jiraText: `${JSON.stringify(issues['DEMO-500'])}\n${JSON.stringify(issues['DEMO-191'])}`,
    confluenceText: pageStorage,
    query: 'nothing here',
  });
  assert.match(r.body.errors[0].message, /not found/);
  assert.ok(r.body.sections.length >= 2 && r.body.draft.jiraKey === 'DEMO-500');
});

test('a missing ticket and a wrong sign-in are told apart', async () => {
  const read = async () => JSON.stringify((await call('POST', '/api/import', { jiraKey: 'DEMO-404' })).body);
  assert.match(await read(), /DEMO-404/);
  assert.doesNotMatch(await read(), /did not accept/);
  jiraSignIn = false; // Jira Cloud answers 404 for a ticket when the sign-in is wrong
  assert.match(await read(), /did not accept a@example\.com/);
  const { jira } = (await call('POST', '/api/connections')).body;
  assert.equal(jira.ok, false);
  jiraSignIn = true;
  assert.equal((await call('POST', '/api/connections')).body.jira.ok, true);
});

test('the Jira e-mail can be entered, and the one that works is kept', async () => {
  const read = async (jiraEmail) =>
    (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail }, { 'X-User': 'Ira' })).body;
  const suggested = async () => (await call('GET', '/api/recent')).body.jiraEmail;
  goodEmail = 'sam.rivera@example.com';
  const wrong = await read('jd12345@example.com');
  assert.match(wrong.errors[0].message, /did not accept jd12345@example\.com/);
  assert.equal(wrong.jiraEmail, undefined);
  assert.notEqual(await suggested(), 'jd12345@example.com', 'a wrong one is not kept');
  const right = await read(goodEmail);
  assert.deepEqual([right.errors, right.jiraEmail], [[], goodEmail]);
  assert.equal(await suggested(), goodEmail);
  assert.match((await read('a:b@example.com')).errors[0].message, /not an e-mail/);
  goodEmail = 'a@example.com';
  assert.equal((await read('sam.rivera@example.com')).jiraEmail, goodEmail, 'JIRA_EMAIL is tried as well');
  goodEmail = '';
});

test('what a person entered is remembered', async () => {
  const lee = { 'X-User': 'Lee' };
  const sent = { jiraKey: 'DEMO-500', confluenceUrl: '77', query: 'December 29', endText: 'the end' };
  await call('POST', '/api/import', sent, lee);
  await call('POST', '/api/import', sent, lee);
  const { entries } = (await call('GET', '/api/recent', null, lee)).body;
  assert.equal(entries.length, 1, 'the same entry is kept once');
  for (const [key, value] of Object.entries(sent)) assert.equal(entries[0][key], value);
  const other = (await call('GET', '/api/recent', null, { 'X-User': 'Kim' })).body;
  assert.deepEqual([other.entries, other.teamPage], [[], '77'], 'somebody new gets only the page number');
  await call('DELETE', '/api/recent', null, lee);
  assert.deepEqual((await call('GET', '/api/recent', null, lee)).body.entries, []);
});

test('creates one runbook with the right parts in the right order', async () => {
  draft.targets.find((t) => t.id === 'workspace-manager').variables = [
    { name: 'WS_MANAGER_TOKEN', type: 'B', values: { PROD: 'do-not-store-me' } },
    { name: 'CLUSTER_API_URL', type: 'C', values: { DEV: 'https://a', UAT: 'https://a', PROD: 'https://a', COB: '' } },
  ];
  const r = await call('POST', '/api/runbooks', draft);
  assert.equal(r.status, 201);
  rb = r.body;
  const ids = rb.phases.map((p) => p.id);
  assert.deepEqual(ids, [
    'pre',
    'config.workspace-manager',
    ...['workspace-manager', 'oneapproval', 'cims-services', 'orion-services', 'rhdh'].map((t) => `uat.${t}`),
    'go',
    'deploy.workspace-manager',
    'deploy.oneapproval',
    'deploy.cims-services',
    'deploy.orion-services',
    'deploy.rhdh',
    'verify.workspace-manager',
    'post',
    'rollback',
  ]);
  assert.ok(step(rb, /config\.workspace-manager.*svc-cfg-03/i) && step(rb, /config\.workspace-manager.*svc-cfg-05/i));
  assert.ok(step(rb, /verify\.workspace-manager.*svc-cfg-10/i));
  assert.match(step(rb, /deploy\.cims-services.*svc-dep-05/i).action, /ph-ok">cims</);
  const gaps = rb.gaps.map((g) => g.text).join('\n');
  for (const re of [
    /No change number/,
    /CLUSTER_API_URL has no value for COB/,
    /same value in PROD and DEV/,
    /built-in example/,
    /TBD/,
  ])
    assert.match(gaps, re);
  assert.doesNotMatch(
    await fs.readFile(path.join(dir, 'records', 'runbooks', `${rb.id}.json`), 'utf8'),
    /do-not-store-me/,
  );
});

test('changes, rules and simultaneous edits', async () => {
  const u = `/api/runbooks/${rb.id}`;
  assert.equal(
    (await call('PATCH', `${u}/deployments/cims-services/PROD`, { status: 'success', build: '320' })).status,
    409,
  );
  assert.equal((await call('PATCH', u, { changeNumber: 'hello' })).status, 400);
  let v = (await call('PATCH', u, { changeNumber: 'chg0012345' })).body;
  assert.match(step(v, /pre~.*pre-02/i).where, /CHG0012345/);
  assert.equal(
    (await call('PATCH', `${u}/deployments/cims-services/PROD`, { status: 'failed', build: '320' })).status,
    400,
  );
  assert.equal(
    (await call('PATCH', `${u}/deployments/cims-services/PROD`, { status: 'success', build: '320' })).body.status,
    'deploying',
  );
  const steps = rb.phases[0].steps;
  const rs = await Promise.all(
    steps.map((s) => call('PATCH', `${u}/steps/${encodeURIComponent(s.key)}`, { status: 'done' })),
  );
  assert.ok(rs.every((r) => r.status === 200));
  v = (await call('GET', u)).body;
  assert.ok(v.phases[0].steps.every((s) => s.status === 'done' && s.by === 'Pat'));
  assert.equal(
    (await call('PATCH', `${u}/steps/${encodeURIComponent(steps[0].key)}`, { status: 'failed', comment: '' })).status,
    400,
  );
  await call('POST', `${u}/updates`, { role: 'Developer', text: 'Tested. password: hunter2Secret9' });
  v = (await call('GET', u)).body;
  assert.match(v.updates[0].text, /REMOVED/);
  assert.equal((await call('PATCH', u, { changeNumber: '' }, { 'X-User': '' })).status, 400);
});

test('an uploaded document replaces the starter and progress is kept', async () => {
  assert.ok(
    (await call('GET', '/api/documents')).body.documents.every((d) => !/\.md$/.test(d.name)),
    'examples do not look like files to upload',
  );
  const send = async (name, buf) => {
    const f = new FormData();
    f.append('files', new Blob([buf]), name);
    return call('POST', '/api/documents', f);
  };
  let r = await send('Service-Config-Changes.docx', await stepDoc());
  assert.deepEqual([r.body[0].role, r.body[0].stepCount, r.body[0].version], ['service-config', 4, 2]);
  assert.equal((await send('Service-Config-Changes.docx', await stepDoc())).body[0].version >= 2, true);
  r = await send('Config-Update.docx', await numberedDoc());
  assert.equal(r.body[0].role, 'config-update');
  assert.deepEqual([r.body[0].pictures, r.body[0].lostPictures], [1, 0]);
  assert.match((await send('Old.doc', Buffer.from('x'))).body[0].error, /Save As/);
  assert.equal((await send('bad.docx', Buffer.from('nope'))).body[0].ok, false);
  const list = (await call('GET', '/api/documents')).body;
  assert.ok(list.problems.some((p) => /namespace/.test(p.text)));
  // A new file with another name can replace the old one, so its steps are not there twice.
  const swap = new FormData();
  swap.append('replaces', 'service-config-changes');
  swap.append('files', new Blob([await stepDoc()]), 'Service-Config-Changes-NEW.docx');
  assert.equal((await call('POST', '/api/documents', swap)).body[0].role, 'service-config');
  const names = (await call('GET', '/api/documents')).body.documents
    .filter((d) => d.role === 'service-config')
    .map((d) => d.name);
  assert.deepEqual(names, ['Service-Config-Changes-NEW.docx']);
  let v = (await call('GET', `/api/runbooks/${rb.id}`)).body;
  assert.ok(v.newerDocs.length);
  v = (await call('PUT', `/api/runbooks/${rb.id}/release`, v.release)).body;
  assert.equal(v.newerDocs.length, 0);
  assert.ok(v.phases[0].steps.every((s) => s.status === 'done'));
  const cfg = v.phases.find((p) => p.id === 'config.workspace-manager');
  assert.deepEqual(
    cfg.steps.map((s) => s.id),
    ['SVC-CFG-03', 'SVC-CFG-05'],
  );
  assert.deepEqual(
    cfg.references.map((s) => s.id).filter((i) => i.startsWith('CU')),
    ['CU-1.1', 'CU-1.2', 'CU-3.2', 'CU-3.4'],
  );
  const img = cfg.references
    .map((s) => s.body)
    .join('')
    .match(/\/api\/assets\/\w+/)[0];
  assert.equal((await call('GET', img)).body.subarray(1, 4).toString(), 'PNG');
  assert.equal(
    (
      await call('PUT', `/api/runbooks/${rb.id}/release`, {
        ...v.release,
        targets: v.release.targets.filter((t) => t.id !== 'cims-services'),
      })
    ).status,
    409,
  );
});

test('a problem disappears when the fixed document is uploaded', async () => {
  const list = async () => (await call('GET', '/api/documents')).body;
  const before = (await list()).problems.find((p) => p.level === 'stop' && /one object/.test(p.text));
  assert.ok(before.fix);
  const form = new FormData();
  form.append('replaces', before.docs[0].id);
  form.append(
    'files',
    new Blob([await numberedDoc(undefined, '{"WS_MANAGER_TOKEN": "******"}')]),
    'Config-Update.docx',
  );
  assert.equal((await call('POST', '/api/documents', form)).body[0].ok, true);
  assert.ok(!(await list()).problems.some((p) => p.text === before.text));
  const again = await call('POST', '/api/documents/check');
  assert.equal(again.status, 200);
  assert.ok(again.body.checkedAt);
});

test('closing needs reasons, then feeds the next runbook', async () => {
  const u = `/api/runbooks/${rb.id}`;
  const form = new FormData();
  form.append('file', new Blob([PNG]), 'x.png');
  assert.equal(
    (await call('POST', `${u}/steps/${encodeURIComponent(rb.phases[0].steps[0].key)}/proof`, form)).status,
    200,
  );
  assert.match((await call('POST', `${u}/close`, { outcome: 'success', summary: 'ok' })).body.error, /still open/);
  const v = (await call('POST', `${u}/close`, { outcome: 'success', summary: 'All good', reason: 'Test' })).body;
  assert.equal(v.status, 'closed');
  assert.equal((await call('PATCH', u, { deployer: 'x' })).status, 409);
  const next = (await call('POST', '/api/runbooks', draft)).body;
  assert.equal(next.number.endsWith('-002'), true);
  assert.deepEqual([next.last['cims-services'].PROD.build, next.last.oneapproval.PROD], ['320', null]);
  const d = await call('GET', `${u}/export.docx`);
  assert.equal(d.body.subarray(0, 2).toString(), 'PK');
  // The screenshot from the Word procedure and the one added as evidence are both in the exported file.
  assert.ok(d.body.toString('latin1').includes('word/media/'), 'pictures are exported');
  const dashboard = (await call('GET', '/api/dashboard?months=24')).body;
  assert.ok(dashboard.months.length >= 6 && dashboard.open >= 1);
  assert.equal(dashboard.good + dashboard.bad, dashboard.deployments);
  const page = await call('GET', `${u}/export.html`);
  const html = page.body.toString();
  assert.match(html, /src="data:image\/png;base64,/, 'the pictures are inside the HTML file');
  assert.doesNotMatch(html, /\/api\/assets|<script/, 'the file works without the app');
  assert.match(html, /\/browse\/DEMO-500"/);
  assert.doesNotMatch(html, /\.docx|Procedures page|built-in example/, 'the documents behind the steps are not named');
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  const links = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    links.filter((id) => !ids.has(id)),
    [],
    'every link inside the file has a place to go to',
  );
  assert.equal(html.split('Back to top').length, html.split('<section').length, 'one at the end of each section');
  assert.match((await call('GET', `${u}/export.html?print`)).body.toString(), /src="\/print\.js"/);
  assert.equal((await call('POST', `${u}/reopen`, { reason: 'late fix' })).body.status, 'waiting');
});

test('many steps and deployments are finished with one click, and it can be undone', async () => {
  const { draft } = (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail: 'a.b@example.com' })).body;
  const rb = (await call('POST', '/api/runbooks', { ...draft, title: 'One click', changeNumber: '' })).body;
  const u = `/api/runbooks/${rb.id}`;
  const uat = rb.phases.filter((p) => p.id.startsWith('uat.'));
  const results = rb.release.targets.map((t) => ({ targetId: t.id, env: 'UAT' }));
  const failed = uat[0].steps[0];
  await call('PATCH', `${u}/steps/${encodeURIComponent(failed.key)}`, { status: 'failed', comment: 'Broken' });

  let v = (await call('POST', `${u}/finish`, { phases: uat.map((p) => p.id), results })).body;
  const uatSteps = v.phases.filter((p) => p.id.startsWith('uat.')).flatMap((p) => p.steps);
  assert.deepEqual(
    uatSteps.filter((s) => s.status !== 'done').map((s) => s.key),
    [failed.key],
    'a failed step stays failed',
  );
  assert.ok(rb.release.targets.every((t) => v.matrix[t.id].UAT.status === 'success' && v.matrix[t.id].UAT.at));
  assert.equal((await call('POST', `${u}/finish`, { phases: ['nothing'] })).status, 409);

  const prod = results.map((r) => ({ ...r, env: 'PROD' }));
  assert.equal((await call('POST', `${u}/finish`, { results: prod })).status, 409, 'PROD needs a change number');
  const early = { phases: ['pre'], comment: 'All checks passed' };
  v = (await call('POST', `${u}/finish`, early)).body;
  const pre = () => v.phases.find((p) => p.id === 'pre').steps.map((s) => s.comment || '');
  assert.deepEqual([pre()[0], pre()[1]], ['All checks passed', ''], 'the comment is kept once for each part');
  v = (await call('POST', `${u}/finish/undo`)).body;
  assert.equal(pre()[0], '', 'undo also takes the comment back');
  v = (await call('POST', `${u}/finish`, { results: prod, changeNumber: 'CHG0012345', comment: 'Smooth' })).body;
  assert.equal(v.matrix[prod[0].targetId].PROD.note, 'Smooth');
  assert.deepEqual([v.status, v.matrix[prod[0].targetId].PROD.status], ['deploying', 'success']);

  // Changed by a person after the click, so undo leaves it alone.
  await call('PATCH', `${u}/deployments/${prod[0].targetId}/PROD`, { status: 'failed', note: 'Pods restart' });
  v = (await call('POST', `${u}/finish/undo`)).body;
  assert.deepEqual(
    prod.map((r) => v.matrix[r.targetId].PROD.status),
    prod.map((_, i) => (i ? 'none' : 'failed')),
  );
  assert.equal(v.matrix[prod[0].targetId].UAT.status, 'success', 'only the last click is undone');
  assert.equal((await call('POST', `${u}/finish/undo`)).status, 409);
  await call('PATCH', `${u}/deployments/${prod[0].targetId}/PROD`, { status: 'none' });
});

test('says which procedures are missing, and steps can be written in the app', async () => {
  const { draft } = (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail: 'a.b@example.com' })).body;
  const release = { ...draft, title: 'Missing steps', database: { needed: true, notes: 'x', rollback: 'y' } };
  const check = async () => {
    const { body } = await call('POST', '/api/runbooks/check', release);
    return Object.fromEntries(body.map((n) => [n.id, n]));
  };
  let needs = await check();
  assert.equal(needs.database.state, 'missing');
  assert.equal(needs.rollback.state, 'example');
  assert.notEqual(needs.vault.state, 'missing');

  let rb = (await call('POST', '/api/runbooks', release)).body;
  const u = `/api/runbooks/${rb.id}`;
  assert.ok(rb.gaps.some((g) => g.level === 'stop' && g.role === 'database' && g.area === 'documents'));

  const write = (steps) => call('POST', '/api/documents/written', { role: 'database', steps });
  assert.equal((await write([{ title: 'Only a title' }])).status, 400);
  const password = 'password: Zx81Qw9!kLm2';
  const written = await write([
    { title: 'Run the script', where: 'PROD database', action: `Run V1.sql\n${password}`, expected: 'It says OK' },
    { title: 'Check the table', action: 'Look for <RFP_ID>' },
  ]);
  assert.deepEqual([written.status, written.body.stepCount], [200, 2]);
  const file = await fs.readFile(path.join(config.docsDir, 'Database changes - written in the app.docx'));
  assert.ok(file.length > 1000, 'kept as a Word file');
  assert.doesNotMatch(JSON.stringify(store.list('documents')), /Zx81Qw9/);
  needs = await check();
  assert.deepEqual([needs.database.state, needs.database.docs[0].written], ['ready', true]);

  rb = (await call('GET', u)).body;
  const database = rb.phases.find((p) => p.id === 'database');
  assert.deepEqual(
    database.steps.map((s) => s.title),
    ['Run the script', 'Check the table'],
    'a runbook that is being prepared takes the steps by itself',
  );
  assert.match(database.steps[0].where, /PROD database/);
  assert.match(database.steps[1].action, /DEMO-500/);
  assert.match(database.steps[0].number, /^\d+\.1$/);
  await call('PATCH', `/api/documents/${written.body.id}`, { archived: true });
  await fs.rm(config.docsDir, { recursive: true });
});

test('a step can be added to one runbook, and it stays when the runbook is rebuilt', async () => {
  const { draft } = (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail: 'a.b@example.com' })).body;
  const rb = (await call('POST', '/api/runbooks', { ...draft, title: 'Own step' })).body;
  const u = `/api/runbooks/${rb.id}`;
  const after = rb.phases[0].steps[0].key;
  const body = { phaseId: 'pre', after, title: 'Call the team', action: 'Line 1\n2 < 3' };
  await call('POST', `${u}/own-steps`, body);
  let v = (await call('PUT', `${u}/release`, rb.release)).body;
  const own = v.phases[0].steps[1];
  assert.deepEqual([own.title, own.action], ['Call the team', 'Line 1<br>2 &lt; 3']);
  assert.equal((await call('DELETE', `${u}/own-steps/${encodeURIComponent(after)}`)).status, 400);
  v = (await call('DELETE', `${u}/own-steps/${encodeURIComponent(own.key)}`)).body;
  assert.ok(!v.phases[0].steps.some((s) => s.own));
});

test('a downloaded runbook leads back to the app, and the app asks for the results', async () => {
  const { draft } = (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail: 'a.b@example.com' })).body;
  const rb = (await call('POST', '/api/runbooks', { ...draft, title: 'Taken along' })).body;
  const u = `/api/runbooks/${rb.id}`;
  assert.equal(rb.needsRecord, false);
  const html = (await call('GET', `${u}/export.html`)).body.toString();
  const home = `${base}/runbooks/${rb.id}`;
  assert.ok(html.includes(`${home}#record`), 'the box at the top');
  const { key, number } = rb.phases[0].steps[0];
  assert.ok(html.includes(`${home}?part=pre&amp;step=${encodeURIComponent(key)}`), 'a link at every open step');
  assert.ok(html.includes(`<h4>${number} `), 'the same number as in the app');
  const v = (await call('GET', u)).body;
  assert.deepEqual([v.needsRecord, v.downloaded.format, v.downloaded.by], [true, 'HTML', 'Pat']);
});

test('blocks requests from other websites', async () => {
  assert.equal((await fetch(`${base}/api/runbooks`, { method: 'POST' })).status, 403);
  assert.equal((await call('GET', '/api/assets/..%2f..%2fx')).status, 404);
});

test('passcode', async () => {
  const auth = loadConfig({ RUNBOOK_PASSCODE: 'open sesame' }).auth;
  const s = (await createApp({ store, config: { ...config, auth } })).listen(0, '127.0.0.1');
  await new Promise((r) => s.on('listening', r));
  const b = `http://127.0.0.1:${s.address().port}/api/`;
  const post = (passcode) =>
    fetch(`${b}auth/login`, {
      method: 'POST',
      headers: { 'X-Runbook': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
  assert.equal((await fetch(`${b}runbooks`)).status, 401);
  assert.equal((await post('wrong')).status, 401);
  const ok = await post('open sesame');
  assert.equal(
    (await fetch(`${b}runbooks`, { headers: { cookie: ok.headers.get('set-cookie').split(';')[0] } })).status,
    200,
  );
  s.close();
});

test('a Word file saved in the documents folder reaches the runbook by itself', async () => {
  const file = path.join(config.docsDir, 'Post-Deployment.docx');
  const { draft } = (await call('POST', '/api/import', { jiraKey: 'DEMO-500', jiraEmail: 'a.b@example.com' })).body;
  const { id } = (await call('POST', '/api/runbooks', { ...draft, title: 'Follows Word' })).body;
  const post = async () => (await call('GET', `/api/runbooks/${id}`)).body.phases.find((p) => p.id === 'post').steps;
  const save = async (text, pictures) => {
    await fs.mkdir(config.docsDir, { recursive: true });
    await fs.writeFile(file, await postDoc(text, pictures));
    for (let i = 0; i < 100; i++) {
      const steps = await post();
      if (steps[0].action.includes(text)) return steps;
      await new Promise((r) => setTimeout(r, 50));
    }
    return assert.fail(`"${text}" did not reach the runbook`);
  };
  const pictures = (steps) => (JSON.stringify(steps).match(/<img /g) || []).length;

  let steps = await save('Open the portal', 1);
  assert.equal(pictures(steps), 1);
  await call('PATCH', `/api/runbooks/${id}/steps/${encodeURIComponent(steps[0].key)}`, { status: 'done' });
  steps = await save('Open the new portal', 2);
  assert.deepEqual([pictures(steps), steps[0].status], [2, 'done'], 'pictures are added, progress is kept');
  steps = await save('Open the portal again', 0);
  assert.equal(pictures(steps), 0, 'removed pictures are gone');

  // A newer upload is not replaced by the older file that still lies in the folder.
  const form = new FormData();
  form.append('files', new Blob([await postDoc('Uploaded text', 0)]), 'Post-Deployment.docx');
  await call('POST', '/api/documents', form);
  await call('POST', '/api/documents/check');
  assert.match((await post())[0].action, /Uploaded text/);

  // After the deployment has started, new text waits for a click.
  await call('PATCH', `/api/runbooks/${id}`, { status: 'deploying' });
  const again = new FormData();
  again.append('files', new Blob([await postDoc('Later text', 0)]), 'Post-Deployment.docx');
  await call('POST', '/api/documents', again);
  const rb = (await call('GET', `/api/runbooks/${id}`)).body;
  assert.equal(rb.newerDocs.length, 1);
  assert.match(rb.phases.find((p) => p.id === 'post').steps[0].action, /Uploaded text/);
});

test('a document for one service: added, given to another service, and removed from the folder', async () => {
  const { draft } = (
    await call('POST', '/api/import', {
      jiraKey: 'DEMO-500',
      jiraEmail: 'a.b@example.com',
      confluenceUrl: 'https://c.example/pages/viewpage.action?pageId=77',
      query: 'December 29',
    })
  ).body;
  const { id } = (await call('POST', '/api/runbooks', { ...draft, title: 'Own documents' })).body;
  const stepsOf = async (target) => {
    const { phases } = (await call('GET', `/api/runbooks/${id}`)).body;
    return phases.find((p) => p.id === `deploy.${target}`).steps.map((s) => s.title);
  };
  const until = async (isDone, what) => {
    for (let i = 0; i < 100; i++) {
      if (await isDone()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail(what);
  };
  const general = await stepsOf('cims-services');
  const steps = [{ title: 'Deploy PROD the CIMS way', action: 'Run it' }];
  const body = { role: 'service-deployment', steps, services: ['cims-services'] };
  const doc = (await call('POST', '/api/documents/written', body)).body;
  assert.deepEqual(
    [doc.name, doc.serviceNames],
    ['CIMS Service - Service deployment - written in the app.docx', ['CIMS Service']],
  );
  assert.deepEqual(await stepsOf('cims-services'), ['Deploy PROD the CIMS way']);
  assert.deepEqual(await stepsOf('oneapproval'), general, 'the other services keep the general steps');

  await call('PATCH', `/api/documents/${doc.id}`, { services: ['oneapproval'] });
  assert.deepEqual(await stepsOf('cims-services'), general);
  await call('PATCH', `/api/documents/${doc.id}`, { adds: true });
  assert.deepEqual(await stepsOf('oneapproval'), [...general, 'Deploy PROD the CIMS way']);
  assert.equal((await call('PATCH', `/api/documents/${doc.id}`, { services: ['nobody'] })).status, 400);

  // Out of the folder: no longer used. Back again: used again, still for the service that was chosen.
  const file = path.join(config.docsDir, doc.name);
  const saved = await fs.readFile(file);
  await new Promise((r) => setTimeout(r, 200)); // the folder has been read once with this file
  await fs.rm(file);
  await until(async () => (await stepsOf('oneapproval')).length === general.length, 'the removed file is still used');
  await fs.writeFile(file, saved);
  await until(async () => (await stepsOf('oneapproval')).length === general.length + 1, 'the file did not come back');
});

test('a document for an unknown service waits until that service is added', async () => {
  const form = new FormData();
  form.append('files', new Blob(['# Billing\n\n[1] Deploy PROD\n\nDo it']), 'Billing-Service-Deployment.md');
  await call('POST', '/api/documents', form);
  const find = async () => {
    const { documents, problems } = (await call('GET', '/api/documents')).body;
    const doc = documents.find((d) => d.name.startsWith('Billing'));
    return [doc.unknown, doc.serviceNames, problems.some((p) => /"billing"/.test(p.text))];
  };
  assert.deepEqual(await find(), ['billing', [], true]);
  const services = (await call('GET', '/api/catalog')).body;
  await call('PUT', '/api/catalog', [...services, { name: 'Billing Service', kind: 'service' }]);
  assert.deepEqual(await find(), ['', ['Billing Service'], false]);
  await call('PUT', '/api/catalog', services);
  assert.deepEqual(await find(), ['billing', [], true], 'the service was removed again');
});
