// Uses PGlite: the real Postgres engine, inside this process.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Store } from '../server/store/index.js';

test('works through a Postgres outage and copies changes when it returns', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rbs-'));
  const db = await PGlite.create();
  const port = 20000 + Math.floor(Math.random() * 30000);
  const up = async () => {
    const s = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 10 });
    await s.start();
    return s;
  };
  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
  const open = (d) => new Store({ dataDir: path.join(tmp, d), databaseUrl, retryMs: 1e6 }).open();
  const count = async () => (await db.query('SELECT id, rev, data FROM runbook_records ORDER BY id')).rows;

  // Starts with Postgres down.
  const a = await open('a');
  assert.equal(a.status().mode, 'postgres-offline');
  await a.put('runbooks', 'r1', { n: 1 });
  const asset = await a.putAsset(Buffer.from('picture'), 'image/png');
  assert.equal(a.status().waiting, 2); // one record, one picture

  let s = await up();
  await a.sync();
  assert.deepEqual([a.status().mode, a.status().waiting], ['postgres', 0]);
  assert.deepEqual(
    (await count()).map((r) => r.data),
    [{ n: 1 }],
  );
  await a.put('runbooks', 'r2', { n: 2 });
  assert.equal((await count()).length, 2);

  await s.stop();
  await a.put('runbooks', 'r1', { n: 10 });
  await a.sync();
  assert.equal(a.status().mode, 'postgres-offline');
  assert.deepEqual(a.get('runbooks', 'r1'), { n: 10 });
  s = await up();
  await a.sync();
  assert.deepEqual((await count())[0].data, { n: 10 });
  await a.close();

  // A new, empty computer gets everything from Postgres.
  const b = await open('b');
  assert.deepEqual([b.get('runbooks', 'r1'), b.get('runbooks', 'r2')], [{ n: 10 }, { n: 2 }]);
  assert.equal((await b.getAsset(asset)).data.toString(), 'picture');
  await b.close();
  // Local files alone are enough after a restart.
  const c = await new Store({ dataDir: path.join(tmp, 'a'), databaseUrl: '' }).open();
  assert.deepEqual(c.get('runbooks', 'r1'), { n: 10 });
  await s.stop();
  await db.close();
  await fs.rm(tmp, { recursive: true, force: true });
});
