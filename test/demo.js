// Starts the app with made-up Jira and Confluence data, in a temporary folder.
// Nothing here touches your real data. Run: node test/demo.js
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { Store } from '../server/store/index.js';
import { createApp } from '../server/app.js';
import { DEFAULT_CATALOG } from '../server/catalog.js';
import { seed } from '../server/seed.js';
import { issues, rfp, pageStorage, numberedDoc } from './fixtures.js';

/** About a year of made-up PROD deployments, so the Dashboard has something to show. */
async function addPastReleases(store) {
  const services = DEFAULT_CATALOG.map((c) => c.id);
  let seed = 7;
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n; // the same numbers every time
  for (let release = 0; release < 30; release++) {
    const at = new Date(Date.now() - (360 - release * 12) * 86400000).toISOString();
    const chosen = new Set(Array.from({ length: 1 + random(6) }, () => services[Math.min(random(19), random(19))]));
    for (const targetId of chosen) {
      const id = `demo-${release}-${targetId}`;
      const status = random(12) === 0 ? 'rolled-back' : 'success';
      const changeNumber = `CHG00${10000 + release}`;
      await store.put('history', id, {
        id,
        targetId,
        env: 'PROD',
        build: String(100 + release),
        status,
        changeNumber,
        note: '',
        by: 'Demo',
        at,
      });
    }
  }
}

const fake = http
  .createServer((req, res) => {
    // The made-up Jira accepts only demo.admin@example.com.
    if (req.url.endsWith('/myself')) {
      const [email] = Buffer.from(req.headers.authorization.slice(6), 'base64').toString().split(':');
      return res
        .writeHead(email === 'demo.admin@example.com' ? 200 : 401)
        .end(JSON.stringify({ displayName: 'Demo Admin' }));
    }
    const key = req.url.match(/issue\/([\w-]+)/)?.[1];
    const j =
      key === rfp.key
        ? rfp
        : key
          ? issues[key]
          : { id: '77', title: 'Orion Release', version: { number: 5 }, body: { storage: { value: pageStorage } } };
    res.writeHead(j ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(j || {}));
  })
  .listen(0, '127.0.0.1', async () => {
    const f = `http://127.0.0.1:${fake.address().port}`;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'runbook-demo-'));
    await fs.mkdir(path.join(dir, 'docs'));
    await fs.writeFile(path.join(dir, 'docs', 'Config-Update.docx'), await numberedDoc());
    const config = loadConfig({
      RUNBOOK_LDAP_MOCK_USERS: process.env.RUNBOOK_LDAP_MOCK_USERS,
      RUNBOOK_DATA_DIR: dir,
      RUNBOOK_DOCS_DIR: path.join(dir, 'docs'),
      JIRA_BASE: f,
      JIRA_EMAIL: 'demo@example.com',
      RUNBOOK_EMAIL_DOMAIN: 'example.com',
      JIRA_PAT: 'x',
      CONF_BASE: f,
      CONF_PAT: 'x',
      RUNBOOK_LIGHTSPEED_URL: 'https://lightspeed.example.com',
    });
    const store = await new Store(config).open();
    await seed(store, config);
    await addPastReleases(store);
    const port = Number(process.env.PORT || 4610);
    (await createApp({ store, config })).listen(port, '127.0.0.1', () =>
      console.log(
        `Demo: http://localhost:${port}  Try Jira DEMO-500, Confluence 77, text "December 29". Or Jira C12345B-500 alone.`,
      ),
    );
  });
