/**
 * The full tour's week in figures (090), for one organization:
 *   pnpm --filter @pono/api exec tsx --env-file=.env scripts/week-report.ts <organization id> [days]
 * Needs PONO_DATABASE_URL. Prints counts and times, never a secret. The database's own
 * consumption is read apart, with `node bases.mjs status` (Neon).
 */
import { weekReport } from '../src/features/report/week.js';
import { createPool, withOrganization } from '../src/platform/db.js';

const url = process.env.PONO_DATABASE_URL;
const organization = process.argv[2];
const days = Number(process.argv[3] ?? 7);
if (!url || !organization || !/^[0-9a-f-]{36}$/i.test(organization)) {
  console.error('Usage: week-report.ts <organization id> [days], with PONO_DATABASE_URL set.');
  process.exit(1);
}
const pool = createPool(url);
const to = new Date();
const from = new Date(to.getTime() - days * 86_400_000);
const report = await withOrganization(pool, organization, (client) => weekReport(client, from, to));
console.log(JSON.stringify(report, null, 2));
await pool.end();
