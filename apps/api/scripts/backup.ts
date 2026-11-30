/**
 * Pono's own backups by hand (040): take one now, list them, or restore one into a database.
 *
 *   node --env-file=<pono production env> --import tsx scripts/backup.ts now
 *   node --env-file=<…> --import tsx scripts/backup.ts list
 *   PONO_RESTORE_URL=<owner url of an EMPTY database> node --env-file=<…> --import tsx \
 *     scripts/backup.ts restore [pono-YYYY-MM-DD.sealed]
 *
 * Reads PONO_SECRETS_KEY (the copies are sealed under it), PONO_BACKUP_GITHUB_TOKEN,
 * PONO_BACKUP_REPO and PONO_DATABASE_OWNER_URL. Prints names and counts, never a value.
 */
import { nightlyBackup, openSnapshot, restoreSnapshot } from '../src/features/operations/backup.js';
import { githubBackupStore } from '../src/infrastructure/providers/github-backup.js';
import { createPool } from '../src/platform/db.js';
import { migrate } from '../src/platform/migrate.js';
import { Sealer } from '../src/platform/secrets.js';

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required.`);
  return v;
};
const sealer = new Sealer(need('PONO_SECRETS_KEY'));
const store = githubBackupStore(fetch, need('PONO_BACKUP_GITHUB_TOKEN'), need('PONO_BACKUP_REPO'));
const [command, name] = process.argv.slice(2);

if (command === 'list') {
  console.log((await store.list()).sort().join('\n') || '(none)');
} else if (command === 'now') {
  const owner = createPool(need('PONO_DATABASE_OWNER_URL'));
  const done = await nightlyBackup(
    { owner, sealer, store, now: () => new Date() },
    { force: true },
  );
  console.log(`taken: ${done.taken}; removed: ${done.removed.join(', ') || 'none'}`);
  await owner.end();
} else if (command === 'restore') {
  const pick = name ?? (await store.list()).sort().at(-1);
  if (!pick) throw new Error('No backup to restore.');
  const sealed = await store.get(pick);
  if (!sealed) throw new Error(`No backup named ${pick}.`);
  const snapshot = openSnapshot(sealer, sealed);
  const target = createPool(need('PONO_RESTORE_URL'));
  await migrate(target);
  const rows = await restoreSnapshot(target, snapshot);
  console.log(`restored ${pick} (taken ${snapshot.takenAt}): ${rows} rows`);
  await target.end();
} else {
  console.log('Usage: backup.ts now | list | restore [name]');
}
