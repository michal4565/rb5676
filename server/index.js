import fs from 'node:fs';
import tls from 'node:tls';
import { loadConfig } from './config.js';
import { Store } from './store/index.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { ldapProblems } from './auth/ldap.js';

const stopWith = (message) => {
  console.error(message);
  process.exit(1);
};

let config;
try {
  config = loadConfig();
} catch (e) {
  stopWith(e.message);
}
const { auth } = config;
const onlyThisComputer = ['127.0.0.1', 'localhost', '::1'].includes(config.host);

if (!onlyThisComputer && auth.mode === 'off')
  stopWith(
    'Refusing to start: HOST lets other computers connect, but sign-in is off. Set up LDAP (see docs/LDAP-LOGIN.md) or RUNBOOK_PASSCODE.',
  );
if (!onlyThisComputer && auth.ldap.mockUsers.length)
  stopWith(
    'Refusing to start: RUNBOOK_LDAP_MOCK_USERS are test sign-ins for this computer only, but HOST lets other computers connect.',
  );

if (config.caFile) {
  try {
    const certificate = fs.readFileSync(config.caFile, 'utf8');
    if (tls.setDefaultCACertificates)
      tls.setDefaultCACertificates([
        ...tls.getCACertificates('default'),
        ...tls.getCACertificates('extra'),
        certificate,
      ]);
    else console.warn('RUNBOOK_CA_FILE needs Node.js 22.19 or newer. Set NODE_EXTRA_CA_CERTS in the terminal instead.');
  } catch (e) {
    stopWith(`RUNBOOK_CA_FILE could not be used: ${e.message}`);
  }
}
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
  console.warn(
    'NODE_TLS_REJECT_UNAUTHORIZED=0: no certificate is checked, so passwords and tokens could be read by others. Set RUNBOOK_CA_FILE and remove this line.',
  );

const store = await new Store(config).open();
await seed(store, config);
const app = await createApp({ store, config });

const STORAGE = {
  local: 'local files',
  postgres: 'Postgres, with a local copy',
  'postgres-offline': 'local files (Postgres is not reachable, will retry)',
};
const SIGN_IN = {
  ldap: 'company directory (LDAP)',
  passcode: 'shared passcode',
  off: 'off. Anyone on this computer can use the app',
};
const server = app.listen(config.port, config.host, (e) => {
  if (e) stopWith(`Could not start on port ${config.port}: ${e.message}`);
  console.log(`Orion Runbook is running at http://${onlyThisComputer ? 'localhost' : config.host}:${config.port}`);
  console.log(`Storage: ${STORAGE[store.status().mode]}`);
  console.log(`Sign-in: ${SIGN_IN[auth.mode]}`);
  if (auth.mode !== 'ldap') return;
  const missing = ldapProblems(auth.ldap);
  if (missing.length) console.warn(`Nobody can sign in yet. Missing settings: ${missing.join(', ')}`);
  if (auth.ldap.mockUsers.length)
    console.warn(
      `Test sign-ins are on: ${auth.ldap.mockUsers.map((u) => u.id).join(', ')}. Never use them for real work.`,
    );
  else if (!auth.admins.length && !auth.adminGroups.length)
    console.warn('No administrator is named. Set RUNBOOK_ADMINS=<your user ID>, or nobody can change the settings.');
  if (!auth.ldap.tlsVerify)
    console.warn(
      'RUNBOOK_LDAP_TLS_VERIFY=false: the directory certificate is NOT checked. Use this only to find a certificate problem.',
    );
});

const stop = () =>
  server.close(async () => {
    await store.close();
    process.exit(0);
  });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
