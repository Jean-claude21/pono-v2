import { systemActor } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import type { ProjectsDeps } from '../projects/application.js';
import { refreshProject } from '../projects/application.js';
import { businessWeek, type SalesReader } from '../business/index.js';
import { autoRollback, evaluateReleases, verifyLive } from '../releases/index.js';
import { sleepSpent, syncServers, type ServersDeps } from '../servers/index.js';
import { readUsage, type UsageDeps } from '../usage/index.js';
import { reportError } from '../../platform/monitor.js';
import { nightlyBackup, type BackupStore } from './backup.js';
import { loopCycle } from '../loops/index.js';
import { runLoops } from '../measures/index.js';
import { readGoals } from '../goals/index.js';
import { windowCycle } from '../windows/index.js';
import { launchCycle } from '../jobs/index.js';
import { dependencySignals } from '../tasks/index.js';
import { isQuiet, morningSummary, summarySettings } from '../night/index.js';
import type { SiteAnalytics } from '../analytics/ports.js';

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
  /** Where visits are counted, to read a drop once a day (052). */
  analytics?: SiteAnalytics[];
  /** Where the person's sales are read, once a week (084). */
  sales?: SalesReader[];
}

export interface CycleReport {
  organizations: number;
  projects: number;
  rolledBack: number;
  notified: number;
  failures: number;
}

/** What each alert says, in French then in English (the person's language is not stored, 050). */
const ALERT_SUBJECT: Record<string, { fr: string; en: string }> = {
  quota: { fr: 'Un service approche de sa limite', en: 'A service is near its limit' },
  spend: { fr: 'Une dépense a passé son seuil', en: 'A spend crossed its threshold' },
  server: { fr: 'Un sandbox a besoin de toi', en: 'A sandbox needs you' },
  release: { fr: 'Une mise en ligne a besoin de toi', en: 'A release needs you' },
  plan: { fr: 'Ton forfait payé se termine bientôt', en: 'Your paid plan ends soon' },
};
const OTHER = { fr: 'Une alerte', en: 'An alert' };

interface Alert {
  id: string;
  kind: string;
  level: string;
  key: string;
  detail: Record<string, unknown> | null;
  project: string | null;
}

/**
 * What an alert is about, in a few words (140): the service and its meter with how full it is, or
 * the project and the variable it asks for. Null when the alert says nothing more.
 */
export function alertWhich(
  a: Pick<Alert, 'kind' | 'detail' | 'project'>,
  lang: 'fr' | 'en',
): string | null {
  const d = a.detail ?? {};
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const service = text(d.provider);
  const named = service ? service.charAt(0).toUpperCase() + service.slice(1) : null;
  if (a.kind === 'quota' && named) {
    const subject = text(d.subject);
    const ratio = typeof d.ratio === 'number' ? ` ${Math.round(d.ratio * 100)} %` : '';
    return `${named}${subject ? ` · ${subject}` : ''}${ratio}`;
  }
  const name = text(d.name);
  if (a.project && name)
    return lang === 'fr' ? `${a.project} demande ${name}` : `${a.project} asks for ${name}`;
  return a.project ?? named;
}

/** Tells the members of an organization about the alerts that opened since the last cycle. */
async function notifyAlerts(deps: OperationsDeps, organizationId: string): Promise<number> {
  if (!deps.notifier) return 0;
  const { alerts, to } = await withOrganization(deps.pool, organizationId, async (client) => {
    const quiet = isQuiet(await summarySettings(client), deps.now());
    const alerts = (
      await client.query<Alert>(
        `SELECT a.id, a.kind, a.level, a.key, a.detail, p.name AS project FROM alerts a
         LEFT JOIN projects p ON p.id::text = a.detail->>'projectId'
         WHERE a.resolved_at IS NULL AND a.notified_at IS NULL ORDER BY a.created_at`,
      )
    ).rows.filter((a) => !quiet || a.level === 'bad');
    const to = (
      await client.query<{ email: string }>('SELECT email FROM organization_recipients($1)', [
        organizationId,
      ])
    ).rows.map((r) => r.email);
    return { alerts, to };
  });
  if (!alerts.length || !to.length) return 0;
  const say = (a: { kind: string }) => ALERT_SUBJECT[a.kind] ?? OTHER;
  const level = {
    warn: { fr: 'à surveiller', en: 'warning' },
    bad: { fr: 'urgent', en: 'urgent' },
  };
  // 140 (T2): each line says which service or project, so the person knows what to look at.
  const lines = (lang: 'fr' | 'en') =>
    alerts.map((a) => {
      const which = alertWhich(a, lang);
      return `• ${say(a)[lang]}${which ? ` : ${which}` : ''} (${level[a.level as 'warn' | 'bad']?.[lang] ?? a.level})`;
    });
  // A period does not renew itself (D-023): the message says where to pay it again (D-044).
  const plan = alerts.some((a) => a.kind === 'plan');
  const first = say(alerts[0]!);
  await deps.notifier.send({
    to,
    subject:
      alerts.length === 1
        ? `Pono : ${first.fr} · ${first.en}`
        : `Pono : ${alerts.length} alertes · ${alerts.length} alerts`,
    // Never a secret, never a figure that is not already in the console.
    text: [
      ...lines('fr'),
      '',
      ...(plan ? [`Payer la période suivante : ${deps.publicUrl}/settings`] : []),
      `Ouvrir la console : ${deps.publicUrl}/`,
      '',
      'In English',
      ...lines('en'),
      '',
      ...(plan ? [`Pay the next period: ${deps.publicUrl}/settings`] : []),
      `Open the console: ${deps.publicUrl}/`,
    ].join('\n'),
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
      // 074: minutes counted above; a spent month sleeps its sandboxes.
      await sleepSpent(deps, id).catch(() => undefined);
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
      // Once a day, at 6 UTC too (056): the code host's security alerts on the dependencies.
      if (deps.now().getUTCHours() === 6)
        await dependencySignals(deps, actor).catch(() => report.failures++);
      report.rolledBack += (await autoRollback(deps, actor)).length;
      report.notified += await notifyAlerts(deps, id);
      // Windows (071): opened and closed on the hour; a close sends « Pendant ton absence ».
      const windows = await windowCycle(deps, id).catch(() => {
        report.failures++;
        return { sent: 0 };
      });
      report.notified += windows.sent;
      // 123: every loop that reads (visits, the week's sales, the person's own) reads its measures
      // at its rhythm, and raises or closes its signal.
      await runLoops(deps, id).catch(() => report.failures++);
      // 126: each goal is read once a day, with the same readers as the loops.
      await readGoals(deps, id).catch(() => report.failures++);
      // The loop engine (081): signals past their threshold become tasks, before the launch.
      await loopCycle(deps, id).catch(() => report.failures++);
      // Pono launches the work (072), inside an open window only.
      await launchCycle(deps, id).catch(() => report.failures++);
      // The week's business summary (084): Monday at 6 UTC, once per project and week.
      if (deps.now().getUTCDay() === 1 && deps.now().getUTCHours() === 6)
        await businessWeek(deps, id).catch(() => report.failures++);
      // The morning summary (057), at the hour the person chose, in their time zone.
      if (await morningSummary(deps, id).catch(() => false)) report.notified++;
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
