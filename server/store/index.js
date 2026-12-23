// Records live in memory, are always written to local files, and are copied to
// Postgres whenever it can be reached. If Postgres is down, work continues on
// the local files and the waiting changes are sent when it returns.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';

const SAFE = /^[A-Za-z0-9_.-]{1,120}$/;
const check = (s) => {
  if (!SAFE.test(s) || s.startsWith('.')) throw new Error(`Invalid record name: ${s}`);
  return s;
};

async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data);
  for (let i = 0; ; i++) {
    try {
      return await fs.rename(tmp, file);
    } catch (e) {
      // Windows virus scanners can hold a file for a moment.
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}

const newer = (a, b) => !b || a.rev > b.rev || (a.rev === b.rev && a.updatedAt > b.updatedAt);

export class Store {
  constructor({ dataDir, databaseUrl, retryMs = 15000 }) {
    this.unfinished = [];
    this.dir = path.join(dataDir, 'records');
    this.assetDir = path.join(dataDir, 'assets');
    this.databaseUrl = databaseUrl;
    this.retryMs = retryMs;
    this.mem = new Map();
    this.dirty = new Set();
    this.dirtyAssets = new Set();
    this.locks = new Map();
    this.online = false;
    this.lastError = '';
  }

  async open() {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.mkdir(this.assetDir, { recursive: true });
    for (const coll of await fs.readdir(this.dir)) {
      for (const f of await fs.readdir(path.join(this.dir, coll))) {
        if (!f.endsWith('.json')) continue;
        const file = path.join(this.dir, coll, f);
        try {
          const rec = JSON.parse(await fs.readFile(file, 'utf8'));
          this.mem.set(`${coll}/${rec.id}`, rec);
        } catch (e) {
          console.error(`Skipped an unreadable record: ${file} (${e.message})`);
        }
      }
    }
    if (this.databaseUrl) {
      this.pool = new pg.Pool({ connectionString: this.databaseUrl, max: 4, connectionTimeoutMillis: 4000 });
      this.pool.on('error', (e) => this.#offline(e));
      await this.sync();
      this.timer = setInterval(() => this.sync(), this.retryMs);
      this.timer.unref();
    }
    return this;
  }

  /** Work that must be finished before the app stops. */
  beforeClose(finish) {
    this.unfinished.push(finish);
  }

  async close() {
    clearInterval(this.timer);
    for (const finish of this.unfinished) await finish();
    await this.syncing;
    await this.pool?.end();
  }

  status() {
    return {
      mode: !this.databaseUrl ? 'local' : this.online ? 'postgres' : 'postgres-offline',
      waiting: this.dirty.size + this.dirtyAssets.size,
      error: this.online ? '' : this.lastError,
    };
  }

  #offline(e) {
    if (this.online || !this.lastError)
      console.error(`Postgres is not reachable, using local files: ${e.message || e.code}`);
    this.online = false;
    this.lastError = e.message || e.code || 'unreachable';
  }

  get(coll, id) {
    const r = this.mem.get(`${coll}/${id}`);
    return r && !r.deleted ? structuredClone(r.data) : null;
  }

  list(coll) {
    const out = [];
    for (const [k, r] of this.mem) if (k.startsWith(`${coll}/`) && !r.deleted) out.push(structuredClone(r.data));
    return out;
  }

  async #save(coll, id, data, deleted = false) {
    check(coll);
    check(id);
    const key = `${coll}/${id}`;
    const rec = {
      id,
      coll,
      rev: (this.mem.get(key)?.rev || 0) + 1,
      updatedAt: new Date().toISOString(),
      deleted,
      data: structuredClone(data),
    };
    await writeAtomic(path.join(this.dir, coll, `${id}.json`), JSON.stringify(rec));
    this.mem.set(key, rec);
    if (this.pool) {
      this.dirty.add(key);
      if (this.online) await this.sync();
    }
    return data;
  }

  put(coll, id, data) {
    return this.#save(coll, id, data);
  }
  remove(coll, id) {
    return this.#save(coll, id, this.get(coll, id), true);
  }

  /** Read, change and save one record with no other change in between. */
  async update(coll, id, fn) {
    const key = `${coll}/${id}`;
    const prev = this.locks.get(key) || Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(async () => {
        const cur = this.get(coll, id);
        if (!cur) throw Object.assign(new Error('Not found'), { status: 404 });
        return this.put(coll, id, (await fn(cur)) || cur);
      });
    this.locks.set(key, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === run) this.locks.delete(key);
    }
  }

  async putAsset(buffer, type) {
    const id = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 40);
    await writeAtomic(path.join(this.assetDir, id), buffer);
    await writeAtomic(path.join(this.assetDir, `${id}.type`), type);
    if (this.pool) {
      this.dirtyAssets.add(id);
      if (this.online) await this.sync();
    }
    return id;
  }

  async getAsset(id) {
    check(id);
    try {
      return {
        data: await fs.readFile(path.join(this.assetDir, id)),
        type: await fs.readFile(path.join(this.assetDir, `${id}.type`), 'utf8'),
      };
    } catch {
      if (!this.online) return null;
      try {
        const { rows } = await this.pool.query('SELECT type, data FROM runbook_assets WHERE id=$1', [id]);
        return rows[0] || null;
      } catch (e) {
        this.#offline(e);
        return null;
      }
    }
  }

  /** Runs one at a time; a call made during a run waits for a fresh pass. */
  sync() {
    if (!this.pool) return Promise.resolve();
    if (this.next) return this.next;
    if (this.syncing) {
      this.next = this.syncing.then(() => {
        this.next = null;
        return this.sync();
      });
      return this.next;
    }
    this.syncing = this.#sync()
      .catch((e) => this.#offline(e))
      .finally(() => {
        this.syncing = null;
      });
    return this.syncing;
  }

  async #sync() {
    if (!this.online) {
      await this.pool.query(`CREATE TABLE IF NOT EXISTS runbook_records (
        coll text NOT NULL, id text NOT NULL, rev integer NOT NULL, updated_at text NOT NULL,
        deleted boolean NOT NULL DEFAULT false, data jsonb, PRIMARY KEY (coll, id))`);
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS runbook_assets (id text PRIMARY KEY, type text NOT NULL, data bytea NOT NULL)`,
      );
      const { rows } = await this.pool.query('SELECT coll, id, rev, updated_at, deleted, data FROM runbook_records');
      const inDb = new Set();
      for (const r of rows) {
        const key = `${r.coll}/${r.id}`;
        const rec = { id: r.id, coll: r.coll, rev: r.rev, updatedAt: r.updated_at, deleted: r.deleted, data: r.data };
        const local = this.mem.get(key);
        inDb.add(key);
        if (newer(rec, local)) {
          this.mem.set(key, rec);
          await writeAtomic(path.join(this.dir, check(r.coll), `${check(r.id)}.json`), JSON.stringify(rec));
        } else if (newer(local, rec)) this.dirty.add(key);
      }
      for (const key of this.mem.keys()) if (!inDb.has(key)) this.dirty.add(key);
      const have = new Set((await this.pool.query('SELECT id FROM runbook_assets')).rows.map((r) => r.id));
      for (const f of await fs.readdir(this.assetDir))
        if (/^[0-9a-f]{40}$/.test(f) && !have.has(f)) this.dirtyAssets.add(f);
    }
    for (const key of [...this.dirty]) {
      const r = this.mem.get(key);
      await this.pool.query(
        `INSERT INTO runbook_records (coll,id,rev,updated_at,deleted,data) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (coll,id) DO UPDATE SET rev=EXCLUDED.rev, updated_at=EXCLUDED.updated_at, deleted=EXCLUDED.deleted, data=EXCLUDED.data
        WHERE runbook_records.rev <= EXCLUDED.rev`,
        [r.coll, r.id, r.rev, r.updatedAt, r.deleted, JSON.stringify(r.data ?? null)],
      );
      if (this.mem.get(key) === r) this.dirty.delete(key);
    }
    for (const id of [...this.dirtyAssets]) {
      const type = await fs.readFile(path.join(this.assetDir, `${id}.type`), 'utf8');
      await this.pool.query('INSERT INTO runbook_assets (id,type,data) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [
        id,
        type,
        await fs.readFile(path.join(this.assetDir, id)),
      ]);
      this.dirtyAssets.delete(id);
    }
    if (!this.online) await this.pool.query('SELECT 1');
    if (!this.online && this.lastError) console.log('Postgres is back. Local changes were copied to it.');
    this.online = true;
    this.lastError = '';
  }
}
