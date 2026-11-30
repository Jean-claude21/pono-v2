import { gunzipSync, gzipSync } from 'node:zlib';
import type pg from 'pg';
import type { Pool } from '../../platform/db.js';
import type { Sealer } from '../../platform/secrets.js';

/**
 * Pono's own database, kept outside its database provider (040): the provider keeps 6 hours of
 * history on its free plan, which is not enough for accounts, paid licences and projects. Each
 * night, every table is exported as rows, compressed, sealed under the instance key (so the copy
 * reveals nothing where it is stored), and handed to a store; the last 14 are kept. A restore
 * replays the rows, parents before children, into a migrated database.
 */

/** Where the sealed copies go: an opaque adapter (a private repository, an object store). */
export interface BackupStore {
  readonly id: string;
  list(): Promise<string[]>;
  put(name: string, content: string): Promise<void>;
  get(name: string): Promise<string | null>;
  remove(name: string): Promise<void>;
}

export interface Snapshot {
  version: 1;
  takenAt: string;
  /** The migrations applied when it was taken: a restore needs the same ones. */
  migrations: string[];
  tables: { name: string; rows: Record<string, unknown>[] }[];
}

export const KEEP = 14;
export const BACKUP_HOUR_UTC = 3;
const NAME = /^pono-(\d{4}-\d{2}-\d{2})\.sealed$/u;

export const backupName = (at: Date) => `pono-${at.toISOString().slice(0, 10)}.sealed`;

/** Every table of the schema, parents before children (foreign keys), for export and restore. */
export async function tablesInOrder(pool: Pool): Promise<string[]> {
  const tables = (
    await pool.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname`,
    )
  ).rows.map((r) => r.name);
  const edges = (
    await pool.query<{ child: string; parent: string }>(
      `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE k.contype = 'f' AND n.nspname = 'public' AND c.relname <> p.relname`,
    )
  ).rows;
  const ordered: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => edges.every((e) => e.child !== t || !left.has(e.parent)));
    // A cycle (none today): take the rest as they are rather than loop.
    const next = ready.length ? ready : [...left];
    for (const t of next) {
      ordered.push(t);
      left.delete(t);
    }
  }
  return ordered;
}

/** The tables whose row security applies to their owner too (FORCE ROW LEVEL SECURITY). */
async function forcedTables(client: pg.PoolClient): Promise<string[]> {
  return (
    await client.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relforcerowsecurity`,
    )
  ).rows.map((r) => r.name);
}

/**
 * Reads every row of every table, as the owner role. Row security applies to the owner too
 * (forced): it is lifted inside a transaction that is rolled back, so nothing changes in the
 * database and no row is hidden from the copy.
 */
export async function takeSnapshot(owner: Pool, at: Date): Promise<Snapshot> {
  const names = await tablesInOrder(owner);
  const tables: Snapshot['tables'] = [];
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    for (const name of await forcedTables(client))
      await client.query(`ALTER TABLE "${name}" NO FORCE ROW LEVEL SECURITY`);
    for (const name of names) {
      const { rows } = await client.query<Record<string, unknown>>(`SELECT * FROM "${name}"`);
      tables.push({ name, rows });
    }
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
  const migrations =
    tables
      .find((t) => t.name === 'schema_migrations')
      ?.rows.map((r) => String(r.version ?? r.name ?? Object.values(r)[0]))
      .sort() ?? [];
  return { version: 1, takenAt: at.toISOString(), migrations, tables };
}

export function sealSnapshot(sealer: Sealer, snapshot: Snapshot): string {
  return sealer.seal(gzipSync(JSON.stringify(snapshot)).toString('base64'));
}

export function openSnapshot(sealer: Sealer, sealed: string): Snapshot {
  const opened = sealer.open(sealed);
  if (!opened) throw new Error('This backup was sealed under another key, or altered.');
  return JSON.parse(gunzipSync(Buffer.from(opened, 'base64')).toString('utf8')) as Snapshot;
}

/**
 * The night's backup, once a day at BACKUP_HOUR_UTC (the hourly cycle calls it): nothing when the
 * day's copy exists. Keeps the last KEEP copies.
 */
export async function nightlyBackup(
  deps: { owner: Pool; sealer: Sealer; store: BackupStore; now: () => Date },
  options: { force?: boolean } = {},
): Promise<{ taken: string | null; removed: string[] }> {
  const at = deps.now();
  if (!options.force && at.getUTCHours() !== BACKUP_HOUR_UTC) return { taken: null, removed: [] };
  const name = backupName(at);
  const existing = (await deps.store.list()).filter((n) => NAME.test(n)).sort();
  if (existing.includes(name) && !options.force) return { taken: null, removed: [] };
  const snapshot = await takeSnapshot(deps.owner, at);
  await deps.store.put(name, sealSnapshot(deps.sealer, snapshot));
  const all = [...new Set([...existing, name])].sort();
  const removed = all.slice(0, Math.max(0, all.length - KEEP));
  for (const old of removed) await deps.store.remove(old);
  return { taken: name, removed };
}

/**
 * Replays a snapshot into a database where the same migrations ran (its rows are replaced):
 * parents first, identity values kept, sequences moved past the restored rows.
 */
export async function restoreSnapshot(owner: Pool, snapshot: Snapshot): Promise<number> {
  const order = await tablesInOrder(owner);
  const byName = new Map(snapshot.tables.map((t) => [t.name, t.rows]));
  let count = 0;
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    // Row security applies to the owner too: lifted for the restore, put back before committing.
    const forced = await forcedTables(client);
    for (const name of forced)
      await client.query(`ALTER TABLE "${name}" NO FORCE ROW LEVEL SECURITY`);
    // The rows migrations seed (the offers) give way to the copy's own.
    const data = order.filter((n) => n !== 'schema_migrations');
    if (data.length) await client.query(`TRUNCATE ${data.map((n) => `"${n}"`).join(', ')} CASCADE`);
    for (const name of data) {
      const rows = byName.get(name) ?? [];
      const columns = (
        await client.query<{ column_name: string; data_type: string }>(
          `SELECT column_name, data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER'`,
          [name],
        )
      ).rows;
      for (const row of rows) {
        const present = columns.filter((c) => c.column_name in row);
        const values = present.map((c) =>
          (c.data_type === 'jsonb' || c.data_type === 'json') && row[c.column_name] !== null
            ? JSON.stringify(row[c.column_name])
            : row[c.column_name],
        );
        await client.query(
          `INSERT INTO "${name}" (${present.map((c) => `"${c.column_name}"`).join(', ')})
           OVERRIDING SYSTEM VALUE VALUES (${present.map((_, i) => `$${i + 1}`).join(', ')})`,
          values,
        );
        count++;
      }
    }
    // Identity columns and serials continue after the restored rows.
    const sequences = (
      await client.query<{ table: string; column: string; seq: string }>(
        `SELECT c.relname AS table, a.attname AS column,
           pg_get_serial_sequence(format('%I', c.relname), a.attname) AS seq
         FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND a.attnum > 0 AND NOT a.attisdropped
           AND pg_get_serial_sequence(format('%I', c.relname), a.attname) IS NOT NULL`,
      )
    ).rows;
    for (const s of sequences)
      await client.query(
        `SELECT setval($1, GREATEST((SELECT COALESCE(max("${s.column}"), 0) FROM "${s.table}"), 1))`,
        [s.seq],
      );
    for (const name of forced) await client.query(`ALTER TABLE "${name}" FORCE ROW LEVEL SECURITY`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return count;
}

export function readableName(name: string): string | null {
  return NAME.exec(name)?.[1] ?? null;
}
