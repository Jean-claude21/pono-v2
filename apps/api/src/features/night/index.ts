import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * The night and the morning (057, D-067).
 *   - « Cette nuit »: what the routine did since a moment (tasks done, tried, handed back), what
 *     waits for the person's validation, what came back from their services.
 *   - The morning summary: the same, by email, at the hour the person chose in their time zone,
 *     only when there is something to say.
 *   - Quiet hours: from 22 h to the summary, only urgent alerts leave at once; the others join it.
 * Read by the hourly cycle only: nothing here keeps the database awake.
 */

export interface NightTask {
  projectId: string;
  project: string;
  number: number;
  title: string | null;
  outcome: 'done' | 'failed' | 'blocked';
  note: string | null;
  handedBack: boolean;
  at: string;
}

export interface NightReport {
  since: string;
  done: NightTask[];
  tried: NightTask[];
  handedBack: NightTask[];
  waiting: { projectId: string; project: string; number: number; title: string }[];
  signals: {
    projectId: string | null;
    title: string;
    level: string;
    occurrences: number;
    /** 140 (T2): the project's name and the signal's words in both languages, when it has them. */
    project?: string | null;
    said?: { fr: string; en: string } | null;
  }[];
}

export interface SummarySettings {
  summary: boolean;
  summaryHour: number;
  timezone: string | null;
  lastSummaryAt: Date | null;
}

export const QUIET_FROM = 22;

/** The hour (0 to 23) in a time zone; UTC when the zone is unknown or not given. */
export function localHour(now: Date, timezone: string | null): number {
  try {
    return Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone ?? 'UTC',
        hour: 'numeric',
        hourCycle: 'h23',
      }).format(now),
    );
  } catch {
    return now.getUTCHours();
  }
}

/** From 22 h to the summary's hour, when the person wants a summary: only the urgent goes out. */
export function isQuiet(s: SummarySettings, now: Date): boolean {
  if (!s.summary) return false;
  const h = localHour(now, s.timezone);
  return s.summaryHour > QUIET_FROM
    ? h >= QUIET_FROM && h < s.summaryHour
    : h >= QUIET_FROM || h < s.summaryHour;
}

export async function summarySettings(client: Client): Promise<SummarySettings> {
  const row = (
    await client.query<{
      summary: boolean;
      summary_hour: number;
      timezone: string | null;
      last_summary_at: Date | null;
    }>('SELECT summary, summary_hour, timezone, last_summary_at FROM org_settings')
  ).rows[0];
  return {
    summary: row?.summary ?? true,
    summaryHour: row?.summary_hour ?? 8,
    timezone: row?.timezone ?? null,
    lastSummaryAt: row?.last_summary_at ?? null,
  };
}

/** What happened since `since`, for the organization of this client connection. */
/** The states a task the agent called done can be in while that still holds. */
const DONE_STATES = new Set(['verifying', 'to_decide', 'accepted']);

export async function nightReport(client: Client, since: Date): Promise<NightReport> {
  const runs = (
    await client.query<{
      project_id: string;
      name: string;
      number: number;
      title: string | null;
      last_outcome: NightTask['outcome'];
      last_note: string | null;
      handed_back: boolean;
      last_attempt_at: Date;
      state: string;
    }>(
      `SELECT r.project_id, p.name, r.number, r.title, r.last_outcome, r.last_note, r.handed_back, r.last_attempt_at, r.state
       FROM task_runs r JOIN projects p ON p.id = r.project_id
       WHERE r.last_attempt_at >= $1 ORDER BY r.last_attempt_at`,
      [since],
    )
  ).rows.map((r): NightTask => ({
    projectId: r.project_id,
    project: r.name,
    number: r.number,
    title: r.title,
    // 139 (T4): « done » only while the task's state agrees; checks that sent it back make it a try.
    outcome: r.last_outcome === 'done' && !DONE_STATES.has(r.state) ? 'failed' : r.last_outcome,
    note: r.last_note,
    handedBack: r.handed_back,
    at: r.last_attempt_at.toISOString(),
  }));
  const waiting = (
    await client.query<{ project_id: string; name: string; number: number; title: string }>(
      `SELECT r.project_id, p.name, r.number, r.title FROM releases r JOIN projects p ON p.id = r.project_id
       WHERE r.status = 'waiting' ORDER BY r.created_at`,
    )
  ).rows.map((r) => ({
    projectId: r.project_id,
    project: r.name,
    number: r.number,
    title: r.title,
  }));
  const signals = (
    await client.query<{
      project_id: string | null;
      title: string;
      level: string;
      occurrences: number;
      detail: Record<string, unknown> | null;
      name: string | null;
    }>(
      `SELECT s.project_id, s.title, s.level, s.occurrences, s.detail, p.name FROM signals s
       LEFT JOIN projects p ON p.id = s.project_id
       WHERE s.resolved_at IS NULL AND s.first_seen >= $1 ORDER BY s.level = 'bad' DESC, s.last_seen DESC LIMIT 10`,
      [since],
    )
  ).rows.map((s) => {
    const said = s.detail?.said as { fr?: unknown; en?: unknown } | undefined;
    return {
      projectId: s.project_id,
      title: s.title,
      level: s.level,
      occurrences: s.occurrences,
      project: s.name,
      said:
        said && typeof said.fr === 'string' && typeof said.en === 'string'
          ? { fr: said.fr, en: said.en }
          : null,
    };
  });
  return {
    since: since.toISOString(),
    done: runs.filter((t) => t.outcome === 'done'),
    tried: runs.filter((t) => t.outcome === 'failed' && !t.handedBack),
    handedBack: runs.filter((t) => t.handedBack),
    waiting,
    signals,
  };
}

export const isEmpty = (r: NightReport, pendingAlerts = 0): boolean =>
  !r.done.length &&
  !r.tried.length &&
  !r.handedBack.length &&
  !r.waiting.length &&
  !r.signals.length &&
  !pendingAlerts;

const task = (t: NightTask) =>
  `${t.project} #${t.number}${t.title ? ` ${t.title}` : ''}${t.note ? ` : ${t.note}` : ''}`;

/**
 * The summary, in French then in English (the person's language is not stored, D-061). Never a
 * secret, never a figure that is not in the console.
 */
export function summaryText(
  r: NightReport,
  alerts: number,
  publicUrl: string,
  options: { away?: boolean } = {},
): { subject: string; text: string } {
  // 071: at the end of a window the same summary says « while you were away », not « tonight ».
  const away = options.away ?? false;
  const part = (lang: 'fr' | 'en') => {
    const fr = lang === 'fr';
    const lines: string[] = [];
    const block = (title: string, items: string[]) => {
      if (!items.length) return;
      lines.push(title, ...items.map((i) => `• ${i}`), '');
    };
    block(
      fr ? 'À valider (rien ne part sans toi)' : 'To validate (nothing ships without you)',
      r.waiting.map((w) => `${w.project} : ${w.title}`),
    );
    block(
      away
        ? fr
          ? 'Fait pendant ton absence'
          : 'Done while you were away'
        : fr
          ? 'Fait cette nuit'
          : 'Done tonight',
      r.done.map(task),
    );
    block(fr ? 'Rendu, il te faut décider' : 'Handed back, your call', r.handedBack.map(task));
    block(fr ? 'Essayé, ton IA réessaiera' : 'Tried, your AI will try again', r.tried.map(task));
    block(
      fr ? 'Revenu de tes services' : 'Back from your services',
      r.signals.map((s) => {
        // 140 (T2): the signal's own words in this part's language, with its project.
        const words = s.said ? `${s.project ? `${s.project} : ` : ''}${s.said[lang]}` : s.title;
        return s.occurrences > 1 ? `${words} (×${s.occurrences})` : words;
      }),
    );
    if (alerts)
      lines.push(
        fr
          ? `${alerts} alerte(s) gardée(s) pendant la nuit : voir la console.`
          : `${alerts} alert(s) held during the night: see the console.`,
        '',
      );
    lines.push(`${fr ? 'Ouvrir la console' : 'Open the console'} : ${publicUrl}/`);
    return lines;
  };
  const count = r.waiting.length;
  return {
    subject:
      count > 0
        ? away
          ? `Pono : ${count} à valider · ${count} to validate`
          : `Pono : ${count} à valider ce matin · ${count} to validate this morning`
        : away
          ? 'Pono : pendant ton absence · while you were away'
          : 'Pono : ta nuit · your night',
    text: [...part('fr'), '', 'In English', '', ...part('en')].join('\n'),
  };
}

/**
 * Sends the organization's morning summary when its hour has come in its time zone, once a day, and
 * only with something to say. The alerts held by quiet hours go into it. Answers whether it sent.
 */
export async function morningSummary(
  deps: {
    pool: Pool;
    now: () => Date;
    publicUrl: string;
    notifier?: { send(input: { to: string[]; subject: string; text: string }): Promise<void> };
  },
  organizationId: string,
): Promise<boolean> {
  if (!deps.notifier) return false;
  const now = deps.now();
  const plan = await withOrganization(deps.pool, organizationId, async (client) => {
    const s = await summarySettings(client);
    if (!s.summary || localHour(now, s.timezone) !== s.summaryHour) return null;
    if (s.lastSummaryAt && now.getTime() - s.lastSummaryAt.getTime() < 20 * 3_600_000) return null;
    const since = s.lastSummaryAt ?? new Date(now.getTime() - 24 * 3_600_000);
    const report = await nightReport(client, since);
    const alerts = (
      await client.query<{ id: string }>(
        'SELECT id FROM alerts WHERE resolved_at IS NULL AND notified_at IS NULL',
      )
    ).rows.map((a) => a.id);
    const to = (
      await client.query<{ email: string }>('SELECT email FROM organization_recipients($1)', [
        organizationId,
      ])
    ).rows.map((r) => r.email);
    // The day is counted even when there is nothing to say: one look per morning.
    await client.query(
      `INSERT INTO org_settings (organization_id, last_summary_at) VALUES ($1, $2)
       ON CONFLICT (organization_id) DO UPDATE SET last_summary_at = EXCLUDED.last_summary_at`,
      [organizationId, now],
    );
    return { report, alerts, to };
  });
  if (!plan || !plan.to.length || isEmpty(plan.report, plan.alerts.length)) return false;
  const { subject, text } = summaryText(plan.report, plan.alerts.length, deps.publicUrl);
  await deps.notifier.send({ to: plan.to, subject, text });
  await withOrganization(deps.pool, organizationId, async (client) => {
    if (plan.alerts.length)
      await client.query('UPDATE alerts SET notified_at = now() WHERE id = ANY($1::uuid[])', [
        plan.alerts,
      ]);
  });
  return true;
}

/** `/v1/night` (« Cette nuit ») and `/v1/summary` (when the person hears from Pono). */
export function nightRoutes(deps: { pool: Pool; now: () => Date }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/night', async (c) =>
      c.json(
        await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
          nightReport(client, new Date(deps.now().getTime() - 24 * 3_600_000)),
        ),
      ),
    )
    .get('/summary', async (c) => {
      const s = await withOrganization(deps.pool, c.var.actor.organizationId, summarySettings);
      return c.json({
        summary: s.summary,
        summaryHour: s.summaryHour,
        timezone: s.timezone,
        quietFrom: QUIET_FROM,
      });
    })
    .put('/summary', async (c) => {
      const actor = c.var.actor;
      if (actor.channel !== 'console')
        throw new AppError('policy.console_only', 403, 'The person sets this, in the console.');
      const body = z
        .object({
          summary: z.boolean().optional(),
          summaryHour: z.number().int().min(0).max(23).optional(),
          timezone: z.string().min(1).max(64).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected summary settings.');
      const { summary, summaryHour, timezone } = body.data;
      if (timezone)
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: timezone });
        } catch {
          throw new AppError('request.invalid', 400, 'Unknown time zone.');
        }
      await withOrganization(deps.pool, actor.organizationId, async (client) => {
        await client.query(
          `INSERT INTO org_settings (organization_id, summary, summary_hour, timezone)
           VALUES ($1, COALESCE($2, true), COALESCE($3, 8), $4)
           ON CONFLICT (organization_id) DO UPDATE SET
             summary = COALESCE($2, org_settings.summary),
             summary_hour = COALESCE($3, org_settings.summary_hour),
             timezone = COALESCE($4, org_settings.timezone),
             updated_at = now()`,
          [actor.organizationId, summary ?? null, summaryHour ?? null, timezone ?? null],
        );
        await record(client, {
          organizationId: actor.organizationId,
          action: 'summary.set',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { summary, summaryHour, timezone },
        });
      });
      return c.body(null, 204);
    });
}
