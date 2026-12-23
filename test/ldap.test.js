// Signs in against a small real LDAP server that runs inside the test.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ldap from 'ldapjs';
import { loadConfig } from '../server/config.js';
import { Store } from '../server/store/index.js';
import { createApp } from '../server/app.js';
import { seed } from '../server/seed.js';
import { authenticate, bindName, escapeFilter, ldapProblems, validUsername } from '../server/auth/ldap.js';

const GROUP = 'CN=Orion-Editors,OU=Groups,DC=corp,DC=test';
const PEOPLE = {
  jd12345: { password: 'Right-Horse-1', givenName: 'Sam', sn: 'Rivera', mail: 'sam@corp.test', memberOf: [GROUP] },
  ab99999: { password: 'Other-Pass-2', givenName: 'Alex', sn: 'Lee', mail: 'alex@corp.test', memberOf: [] },
  zz00001: { password: 'Admin-Pass-3', givenName: 'Pat', sn: 'Boss', mail: 'pat@corp.test', memberOf: [] },
  dd00001: {
    password: 'Off-Pass-4',
    givenName: 'Dee',
    sn: 'Gone',
    mail: 'dee@corp.test',
    memberOf: [],
    userAccountControl: '514',
  },
  tw00001: { password: 'Twin-Pass-5', givenName: 'Dan', sn: 'Twin', mail: 'dan@corp.test', memberOf: [], twin: true },
};
const SERVICE = { dn: 'cn=svc-search,ou=svc,dc=corp,dc=test', password: 'Svc-Pass-9' };
const binds = [];
let directory, dir, store, server, base, env;

before(async () => {
  directory = ldap.createServer();
  directory.bind('', (req, res, next) => {
    const name = String(req.dn).toLowerCase();
    binds.push(name);
    const id = /^cn=([^,]+),ou=users,dc=corp,dc=test$/.exec(name)?.[1];
    const right = name === SERVICE.dn ? SERVICE.password : PEOPLE[id]?.password;
    if (!right || req.credentials !== right) return next(new ldap.InvalidCredentialsError());
    res.end();
    return next();
  });
  directory.search('dc=corp,dc=test', (req, res, next) => {
    const id = /samaccountname=([^)]+)/i.exec(req.filter.toString())?.[1].toLowerCase();
    const { password, twin, ...attributes } = PEOPLE[id] || {};
    if (password)
      res.send({ dn: `cn=${id},ou=users,dc=corp,dc=test`, attributes: { sAMAccountName: id, ...attributes } });
    if (twin) res.send({ dn: `cn=${id},ou=other,dc=corp,dc=test`, attributes: { sAMAccountName: id, ...attributes } });
    res.end();
    return next();
  });
  await new Promise((r) => directory.listen(0, '127.0.0.1', r));
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rb-ldap-'));
  env = {
    RUNBOOK_DATA_DIR: dir,
    RUNBOOK_DOCS_DIR: path.join(dir, 'none'),
    RUNBOOK_LDAP_URL: `ldap://127.0.0.1:${directory.address().port}`,
    RUNBOOK_LDAP_BASE_DN: 'dc=corp,dc=test',
    RUNBOOK_LDAP_SERVICE_DN: SERVICE.dn,
    RUNBOOK_LDAP_SERVICE_PASSWORD: SERVICE.password,
    RUNBOOK_SSO_EDITOR_GROUPS: 'orion-editors',
    RUNBOOK_ADMINS: 'zz00001',
  };
  const config = loadConfig(env);
  store = await new Store(config).open();
  await seed(store, config);
  server = (await createApp({ store, config })).listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.close();
  directory.close();
  await store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

function browser() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'X-Runbook': '1', 'X-User': 'Somebody%20Else', 'Content-Type': 'application/json', cookie },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.getSetCookie()[0];
    if (set) {
      cookie = set.split(';')[0];
      call.cookieRules = set;
    }
    return { status: res.status, body: await res.json() };
  };
  call.cookie = () => cookie;
  call.signIn = (username, password = PEOPLE[username]?.password) =>
    call('POST', '/auth/login', { username, password });
  return call;
}

test('user IDs are checked and made safe', () => {
  for (const good of ['jd12345', 'CORP\\jd12345', 'jd12345@corp.test']) assert.ok(validUsername(good), good);
  for (const bad of ['', 'a*', 'a)(uid=*', 'a b', '\\x', 'x@', 1, null])
    assert.equal(validUsername(bad), false, String(bad));
  assert.equal(escapeFilter('a*)(b\\'), 'a\\2a\\29\\28b\\5c');
  assert.equal(bindName({ domainSuffix: '@corp.test' }, 'jd12345'), 'jd12345@corp.test');
  assert.equal(
    bindName({ domainSuffix: '@corp.test' }, 'jd12345@other.test'),
    'jd12345@corp.test',
    'a typed domain is never used',
  );
  assert.equal(bindName({ bindTemplate: 'CORP\\{username}' }, 'jd12345'), 'CORP\\jd12345');
  assert.deepEqual(ldapProblems(loadConfig({ RUNBOOK_LDAP_URL: 'ldaps://x' }).auth.ldap).length, 2);
});

test('nothing works before signing in', async () => {
  const b = browser();
  for (const url of ['/runbooks', '/documents', '/settings', '/status', '/people'])
    assert.equal((await b('GET', url)).status, 401, url);
  const me = (await b('GET', '/auth/me')).body;
  assert.deepEqual([me.mode, me.signedIn, me.missing], ['ldap', false, []]);
});

test('an editor signs in, and the activity record has the verified name', async () => {
  const sam = browser();
  assert.equal((await sam.signIn('jd12345')).status, 200);
  assert.match(sam.cookieRules, /HttpOnly/i);
  const me = (await sam('GET', '/auth/me')).body.user;
  assert.deepEqual([me.name, me.role, me.email], ['Sam Rivera', 'editor', 'sam@corp.test']);
  const made = await sam('POST', '/runbooks', { title: 'Release', targets: [{ id: 'rhdh' }] });
  assert.equal(made.status, 201);
  assert.equal(made.body.createdBy, 'Sam Rivera (jd12345)', 'a name sent by the browser is ignored');
  assert.equal((await sam('PUT', '/settings', { namespace: 'x' })).status, 403);
  assert.equal((await sam('GET', '/people')).status, 403);
  assert.equal((await sam('POST', '/auth/logout')).status, 200);
  assert.equal((await sam('GET', '/runbooks')).status, 401);
  // A .tmp file exists only while a record is being written.
  const files = (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(
    (f) => !f.name.endsWith('.tmp'),
  );
  for (const f of files.filter((x) => x.isFile()))
    assert.ok(
      !(await fs.readFile(path.join(f.parentPath, f.name), 'latin1')).includes(PEOPLE.jd12345.password),
      f.name,
    );
});

test('a reader may look and write an update, and nothing else', async () => {
  const alex = browser();
  await alex.signIn('CORP\\ab99999', PEOPLE.ab99999.password);
  const [rb] = (await alex('GET', '/runbooks')).body;
  assert.equal((await alex('POST', `/runbooks/${rb.id}/updates`, { text: 'Checked in UAT' })).status, 200);
  assert.equal((await alex('PATCH', `/runbooks/${rb.id}`, { deployer: 'x' })).status, 403);
  assert.equal((await alex('PATCH', `/runbooks/${rb.id}/signoffs/QA`, { status: 'approved' })).status, 403);
});

test('an administrator sets a level by hand; it applies at once and is kept', async () => {
  const alex = browser();
  const pat = browser();
  await alex.signIn('ab99999');
  await pat.signIn('zz00001');
  assert.equal((await pat('PATCH', '/people/zz00001', { role: 'reader' })).status, 400);
  assert.equal((await pat('PATCH', '/people/ab99999', { role: 'editor' })).status, 200);
  assert.equal((await pat('PATCH', '/people/toString', { role: 'admin' })).status, 404);
  assert.equal((await alex('GET', '/runbooks')).status, 401, 'signed out, so the new level applies');
  await alex.signIn('ab99999');
  assert.equal((await alex('GET', '/auth/me')).body.user.role, 'editor');
  await pat('PATCH', '/people/ab99999', { role: '' });
  await alex.signIn('ab99999');
  assert.equal((await alex('GET', '/auth/me')).body.user.role, 'reader');
});

test('administrators see who used the app and what they did', async () => {
  const pat = browser();
  const alex = browser();
  await alex.signIn('ab99999', 'wrong');
  await alex.signIn('ab99999');
  await pat.signIn('zz00001');
  assert.equal((await alex('GET', '/usage')).status, 403);
  assert.equal((await alex('GET', '/usage.csv')).status, 403);
  const usage = (await pat('GET', '/usage?days=7')).body;
  assert.ok(usage.now >= 2 && usage.today >= 3);
  const sam = usage.people.find((p) => p.username === 'jd12345');
  assert.deepEqual([sam.name, sam.days], ['Sam Rivera', 1]);
  assert.ok(sam.changes >= 1);
  const refused = usage.events.find((e) => e.area === 'refused');
  assert.ok(refused);
  const saved = JSON.stringify(usage);
  assert.doesNotMatch(saved, /Right-Horse|"wrong"/, 'a password is never in the record');
  const csv = await fetch(`${base}/usage.csv`, { headers: { cookie: pat.cookie() } });
  assert.match(csv.headers.get('content-type'), /csv/);
  assert.match(await csv.text(), /"Sam Rivera"/);
});

test('refused: wrong password, unknown ID, disabled account, two people with one ID', async () => {
  const b = browser();
  const answers = [
    await b.signIn('ab99999', 'nope'),
    await b.signIn('nobody1', 'nope'),
    await b.signIn('dd00001'),
    await b.signIn('tw00001'),
  ];
  assert.deepEqual(
    new Set(answers.map((r) => `${r.status} ${r.body.error}`)),
    new Set(['401 Invalid user ID or password.']),
  );
  const before = binds.length;
  for (const [id, password] of [
    ['ab99999', ''],
    ['*', 'x'],
    ['jd12345)(sAMAccountName=*', 'x'],
  ])
    assert.equal((await b.signIn(id, password)).status, 400);
  assert.equal(binds.length, before, 'none of these reach the directory');
});

test('five wrong passwords pause the ID, even when sent at the same moment', async () => {
  const b = browser();
  const answers = await Promise.all(Array.from({ length: 9 }, () => b.signIn('zz00001', 'nope')));
  assert.deepEqual(answers.map((r) => r.status).sort(), [401, 401, 401, 401, 401, 429, 429, 429, 429]);
  assert.equal((await b.signIn('zz00001')).status, 429);
});

test('people in no group are refused when there is no default level', async () => {
  const config = loadConfig({ ...env, RUNBOOK_SSO_DEFAULT_ROLE: 'none' });
  const s = (await createApp({ store, config })).listen(0, '127.0.0.1');
  await new Promise((r) => s.on('listening', r));
  const send = (username) =>
    fetch(`http://127.0.0.1:${s.address().port}/api/auth/login`, {
      method: 'POST',
      headers: { 'X-Runbook': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: PEOPLE[username].password }),
    });
  assert.equal((await send('ab99999')).status, 403);
  assert.equal((await send('jd12345')).status, 200);
  s.close();
});

test('signing in directly, without a service account', async () => {
  const c = loadConfig({
    ...env,
    RUNBOOK_LDAP_SERVICE_DN: '',
    RUNBOOK_LDAP_SERVICE_PASSWORD: '',
    RUNBOOK_LDAP_BIND_TEMPLATE: 'cn={username},ou=users,dc=corp,dc=test',
  }).auth.ldap;
  const person = await authenticate(c, 'JD12345', PEOPLE.jd12345.password);
  assert.deepEqual([person.username, person.name, person.groups], ['jd12345', 'Sam Rivera', [GROUP]]);
  await assert.rejects(authenticate(c, 'jd12345', 'nope'), { status: 401 });
});

test('a directory that cannot be reached, or a wrong service account, says so', async () => {
  const unreachable = loadConfig({ ...env, RUNBOOK_LDAP_URL: 'ldap://127.0.0.1:1', RUNBOOK_LDAP_TIMEOUT_MS: '2000' })
    .auth.ldap;
  await assert.rejects(authenticate(unreachable, 'jd12345', 'x'), { status: 503, message: /could not be reached/ });
  const wrong = loadConfig({ ...env, RUNBOOK_LDAP_SERVICE_PASSWORD: 'nope' }).auth.ldap;
  await assert.rejects(authenticate(wrong, 'jd12345', 'x'), { status: 503, message: /service account/ });
});

test('test sign-ins work on a laptop and are ignored in production', async () => {
  const text = 'demo:demo-pass:admin:Demo Admin,view:view-pass';
  const c = loadConfig({ RUNBOOK_LDAP_MOCK_USERS: text }).auth;
  assert.equal(c.mode, 'ldap');
  assert.deepEqual(
    [(await authenticate(c.ldap, 'demo', 'demo-pass')).name, c.ldap.mockUsers[1].role],
    ['Demo Admin', 'reader'],
  );
  await assert.rejects(authenticate(c.ldap, 'demo', 'nope'), { status: 401 });
  assert.equal(loadConfig({ RUNBOOK_LDAP_MOCK_USERS: text, NODE_ENV: 'production' }).auth.mode, 'off');
});
