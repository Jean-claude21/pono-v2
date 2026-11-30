import { systemActor } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import type { ProjectsDeps } from '../projects/application.js';
import { refreshProject } from '../projects/application.js';
import { autoRollback, evaluateReleases, verifyLive } from '../releases/index.js';
import { syncServers, type ServersDeps } from '../servers/index.js';
import { readUsage, type UsageDeps } from '../usage/index.js';
import { reportError } from '../../platform/monitor.js';
import { nightlyBackup, type BackupStore } from './backup.js';

/** Sends a short message to people (D-018). The provider id is an opaque adapter id. */
export interface Notifier {
  readonly id: string;
  send(input: { to: string[]; subject: string; text: string }): Promise<void>;
}

export interface OperationsDeps extends ProjectsDeps, ServersDeps, UsageDeps {
  /** Pono's own database kept outside its provider (040): the owner role and where copies go. */
  backup?: { owner: Pool; store: BackupStore };
  notifier?: Notifier;
  publicUrl: string;
}

export interface CycleReport {
  organizations: number;
  projects: number;
  rolledBack: number;
  notified: number;
  failures: number;
}

const ALERT_SUBJECT: Record<string, string> = {
  quota: 'A subscription is near its limit',
  renewal: 'A subscription renews soon',
  spend: 'A spend crossed its threshold',
  server: 'A project server needs you',
  release: 'A release needs you',
  plan: 'Your paid plan ends soon',
};

/** Tells the members of an organization about the alerts that opened since the last cycle. */
async function notifyAlerts(deps: OperationsDeps, organizationId: string): Promise<number> {
  if (!deps.notifier) return 0;
  const { alerts, to } = await withOrganization(deps.pool, organizationId, async (client) => {
    const alerts = (
      await client.query<{ id: string; kind: string; level: string; key: string }>(
        'SELECT id, kind, level, key FROM alerts WHERE resolved_at IS NULL AND notified_at IS NULL ORDER BY created_at',
      )
    ).rows;
    const to = (
      await client.query<{ email: string }>('SELECT email FROM organization_recipients($1)', [
        organizationId,
      ])
    ).rows.map((r) => r.email);
    return { alerts, to };
  });
  if (!alerts.length || !to.length) return 0;
  const lines = alerts.map((a) => `- ${ALERT_SUBJECT[a.kind] ?? a.kind} (${a.level})`);
  // A period does not renew itself (D-023): the message says where to pay it again (D-044).
  const renew = alerts.some((a) => a.kind === 'plan')
    ? [`Pay the next period: ${deps.publicUrl}/settings`]
    : [];
  await deps.notifier.send({
    to,
    subject:
      alerts.length === 1
        ? `Pono — ${ALERT_SUBJECT[alerts[0]!.kind] ?? 'An alert'}`
        : `Pono — ${alerts.length} alerts`,
    // Never a secret, never a figure that is not already in the console.
    text: [...lines, '', ...renew, `Open the console: ${deps.publicUrl}/usage`].join('\n'),
  });
  await withOrganization(deps.pool, organizationId, (client) =>
    client.query('UPDATE alerts SET notified_at = now() WHERE id = ANY($1::uuid[])', [
      alerts.map((a) => a.id),
    ]),
  );
  return alerts.length;
}

/**
 * One cycle of Pono's periodic task (D-018), for every organization: servers and projects read
 * again at their providers, usage read, an automatic merge that broke production rolled back, new
 * alerts sent. One organization failing never stops the others.
 */
export async function runCycle(deps: OperationsDeps, only?: string[]): Promise<CycleReport> {
  const report: CycleReport = {
    organizations: 0,
    projects: 0,
    rolledBack: 0,
    notified: 0,
    failures: 0,
  };
  // Paid periods that ended go back to the free plan first (D-023).
  await deps.pool.query('SELECT expire_paid_plans()').catch(() => undefined);
  // Then a period about to end opens its reminder, sent below with the other alerts (D-044).
  await deps.pool.query('SELECT remind_paid_plans()').catch(() => undefined);
  const orgs = (
    await deps.pool.query<{ id: string }>('SELECT id FROM system_organizations()')
  ).rows.filter((o) => !only || only.includes(o.id));
  for (const { id } of orgs) {
    report.organizations++;
    const actor = systemActor(id);
    try {
      await syncServers(deps, id).catch(() => undefined);
      const projects = await withOrganization(
        deps.pool,
        id,
        async (client) =>
          (
            await client.query<{ id: string }>(
              'SELECT id FROM projects ORDER BY refreshed_at NULLS FIRST',
            )
          ).rows,
      );
      for (const p of projects) {
        await refreshProject(deps, actor, p.id).then(
          () => report.projects++,
          () => report.failures++,
        );
      }
      await readUsage(deps, actor).catch(() => report.failures++);
      // Releases still in flight (034): a proposal that waited for its preview is read again, and a
      // merged release is checked against what production serves. Only the projects that have one.
      const inFlight = await withOrganization(deps.pool, id, (client) =>
        client
          .query<{ project_id: string; preview: boolean }>(
            `SELECT DISTINCT r.project_id,
               (r.status = 'refused' AND r.guards @> '[{"guard":"preview","passed":false}]'::jsonb) AS preview
             FROM releases r
             WHERE (r.live = 'checking' OR (r.status = 'refused' AND r.created_at >= now() - interval '2 days'))`,
          )
          .then((r) => r.rows),
      );
      for (const r of inFlight) {
        if (r.preview)
          await evaluateReleases(deps, actor, r.project_id).catch(() => report.failures++);
        await verifyLive(deps, actor, r.project_id).catch(() => report.failures++);
      }
      report.rolledBack += (await autoRollback(deps, actor)).length;
      report.notified += await notifyAlerts(deps, id);
    } catch (error) {
      report.failures++;
      reportError(error, { where: 'job:cycle', organizationId: id });
    }
  }
  return report;
}

/** Minutes between two cycles: hourly, so a Neon database sleeps between them (D-047). */
export const CYCLE_MINUTES = 60;

/** Milliseconds until the next whole multiple of `minutes` after `now` (cycles fall on :00). */
export function untilNextTick(now: Date, minutes = CYCLE_MINUTES): number {
  const period = minutes * 60_000;
  return period - (now.getTime() % period) || period;
}

/**
 * Pono's periodic task (D-047, replaces pg-boss of D-018): one cycle every hour, on the hour, in
 * this process. Nothing reads the database between two cycles, so it can sleep; an advisory lock
 * keeps a second instance from running the same cycle.
 */
export async function startJobs(
  deps: OperationsDeps,
  minutes = CYCLE_MINUTES,
): Promise<() => Promise<void>> {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let stopped = false;
  const tick = async () => {
    const client = await deps.pool.connect();
    try {
      const { rows } = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
        ['pono:cycle'],
      );
      if (!rows[0]?.locked) return;
      try {
        const report = await runCycle(deps);
        console.log(`cycle: ${JSON.stringify(report)}`);
        if (deps.backup) {
          const night = await nightlyBackup({
            owner: deps.backup.owner,
            sealer: deps.sealer,
            store: deps.backup.store,
            now: deps.now,
          }).catch((error: unknown) => {
            reportError(error, { where: 'job:backup' });
            return null;
          });
          if (night?.taken) console.log(`backup: ${night.taken}, removed ${night.removed.length}`);
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['pono:cycle']);
      }
    } catch (error) {
      reportError(error, { where: 'job:cycle' });
    } finally {
      client.release();
    }
  };
  const plan = () => {
    if (stopped) return;
    timer = setTimeout(
      () => {
        running = tick().finally(plan);
      },
      untilNextTick(new Date(), minutes),
    );
    timer.unref?.();
  };
  plan();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

export type { Pool };
