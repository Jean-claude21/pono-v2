import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  backupName,
  KEEP,
  nightlyBackup,
  openSnapshot,
  restoreSnapshot,
  sealSnapshot,
  takeSnapshot,
  type BackupStore,
} from '../src/features/operations/backup.js';
import { createPool, type Pool } from '../src/platform/db.js';
import { migrate } from '../src/platform/migrate.js';
import { Sealer } from '../src/platform/secrets.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 040: Pono's own database survives its provider's 6-hour window.

let t: TestApp;
let owner: Pool;
beforeAll(() => {
  t = testApp();
  owner = createPool(inject('ownerUrl'));
});
afterAll(async () => {
  await owner.end();
  await t.pool.end();
});

const sealer = new Sealer(Buffer.alloc(32, 7).toString('base64'));

function memoryStore(): BackupStore & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    id: 'memory',
    files,
    list: async () => [...files.keys()],
    put: async (n, c) => void files.set(n, c),
    get: async (n) => files.get(n) ?? null,
    remove: async (n) => void files.delete(n),
  };
}

/** A database with the same migrations and no data, owned like production's. */
async function freshDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `pono_restore_${randomUUID().slice(0, 8)}`;
  const admin = new pg.Client({ connectionString: inject('adminUrl') });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name} OWNER pono_owner`);
  await admin.end();
  const url = new URL(inject('ownerUrl'));
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: async () => {
      const a = new pg.Client({ connectionString: inject('adminUrl') });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await a.end();
    },
  };
}

describe('nightly backup of Pono’s database (040)', () => {
  it('seals a copy nothing can read without the key, and opens it back', async () => {
    await signIn(t, `b${randomUUID().slice(0, 8)}`);
    const snapshot = await takeSnapshot(owner, new Date('2026-11-30T03:00:00Z'));
    const sealed = sealSnapshot(sealer, snapshot);
    expect(sealed).not.toContain('organizations');
    expect(openSnapshot(sealer, sealed).tables.map((x) => x.name)).toEqual(
      snapshot.tables.map((x) => x.name),
    );
    const other = new Sealer(Buffer.alloc(32, 9).toString('base64'));
    expect(() => openSnapshot(other, sealed)).toThrow(/another key/);
  });

  it('restores every row into a fresh database, parents before children', async () => {
    const cookie = await signIn(t, `r${randomUUID().slice(0, 8)}`);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const snapshot = openSnapshot(
      sealer,
      sealSnapshot(sealer, await takeSnapshot(owner, new Date())),
    );
    const fresh = await freshDatabase();
    const target = createPool(fresh.url);
    try {
      await migrate(target);
      const restored = await restoreSnapshot(target, snapshot);
      expect(restored).toBeGreaterThan(0);
      // Read back the way the backup reads (row security lifted, then rolled back).
      const back = await takeSnapshot(target, new Date());
      for (const table of snapshot.tables.filter((x) => x.name !== 'schema_migrations')) {
        const again = back.tables.find((x) => x.name === table.name)!;
        expect(again.rows.length, table.name).toBe(table.rows.length);
      }
      // Row security is in force again after the restore.
      const forced = await target.query<{ n: string }>(
        "SELECT count(*) AS n FROM pg_class WHERE relname = 'organizations' AND relforcerowsecurity",
      );
      expect(Number(forced.rows[0]!.n)).toBe(1);
      // New rows keep counting after the restored ones (identity columns).
      const journal = snapshot.tables.find((x) => x.name === 'journal')!;
      if (journal.rows.length) {
        const org = (
          snapshot.tables.find((x) => x.name === 'organizations')!.rows[0] as {
            id: string;
          }
        ).id;
        await target.query(
          "INSERT INTO journal (organization_id, action, channel) VALUES ($1, 'test.after', 'system')",
          [org],
        );
      }
    } finally {
      await target.end();
      await fresh.drop();
    }
  });

  it('takes one copy a night at 3 UTC, and keeps the last 14', async () => {
    const store = memoryStore();
    for (let d = 1; d <= KEEP + 2; d++)
      store.files.set(backupName(new Date(Date.UTC(2026, 9, d))), 'old');
    const day = new Date('2026-11-30T03:00:05Z');
    const night = await nightlyBackup({ owner, sealer, store, now: () => day });
    expect(night.taken).toBe('pono-2026-11-30.sealed');
    expect(store.files.size).toBe(KEEP);
    expect(night.removed).toHaveLength(3);
    // Again the same night, or at another hour: nothing.
    expect((await nightlyBackup({ owner, sealer, store, now: () => day })).taken).toBeNull();
    const noon = new Date('2026-11-30T12:00:00Z');
    expect((await nightlyBackup({ owner, sealer, store, now: () => noon })).taken).toBeNull();
  });
});
