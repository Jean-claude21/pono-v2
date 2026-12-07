import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { systemActor } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import { isEmpty, nightReport, summaryText } from '../night/index.js';
import {
  nowStretch,
  openAt,
  pausedOn,
  PRESETS,
  localParts,
  type Pause,
  type Reach,
  type WindowKind,
  type WindowSpec,
} from './domain.js';

/**
 * Windows and pauses (071, D-077): when the agent may work alone. A person without any window keeps
 * the routine of D-066 (any time); once they set one, the routine works only inside an open window,
 * within its projects, task count and budget, and never on a paused day. The hourly cycle opens and
 * closes windows on the hour and, at the close, sends « Pendant ton absence ». Nothing polls.
 */
export interface WindowView {
  id: string;
  name: string;
  kind: WindowKind;
  days: number[];
  startHour: number | null;
  endHour: number | null;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
  projects: string[] | null;
  maxTasks: number;
  budgetMinutes: number | null;
  budgetMicros: number | null;
  reach: Reach;
  open: boolean;
  openedAt: string | null;
}

export interface PauseView extends Pause {
  id: string;
  note: string | null;
}

interface WindowRow {
  id: string;
  name: string;
  kind: WindowKind;
  days: number[];
  start_hour: number | null;
  end_hour: number | null;
  starts_at: Date | null;
  ends_at: Date | null;
  enabled: boolean;
  projects: string[] | null;
  max_tasks: number;
  budget_minutes: number | null;
  budget_micros: string | null;
  reach: Reach;
  opened_at: Date | null;
  closed_at: Date | null;
}

const spec = (w: WindowRow): WindowSpec => ({
  kind: w.kind,
  days: w.days,
  startHour: w.start_hour,
  endHour: w.end_hour,
  startsAt: w.starts_at,
  endsAt: w.ends_at,
});

export async function timezoneOf(client: Client): Promise<string | null> {
  return (
    (await client.query<{ timezone: string | null }>('SELECT timezone FROM org_settings')).rows[0]
      ?.timezone ?? null
  );
}

async function pausesOf(client: Client): Promise<PauseView[]> {
  return (
    await client.query<{
      id: string;
      project_id: string | null;
      starts_on: string;
      ends_on: string;
      note: string | null;
    }>(
      `SELECT id, project_id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
              to_char(ends_on, 'YYYY-MM-DD') AS ends_on, note
       FROM pauses ORDER BY starts_on`,
    )
  ).rows.map((p) => ({
    id: p.id,
    projectId: p.project_id,
    startsOn: p.starts_on,
    endsOn: p.ends_on,
    note: p.note,
  }));
}

function view(w: WindowRow, now: Date, timezone: string | null): WindowView {
  return {
    id: w.id,
    name: w.name,
    kind: w.kind,
    days: w.days,
    startHour: w.start_hour,
    endHour: w.end_hour,
    startsAt: w.starts_at?.toISOString() ?? null,
    endsAt: w.ends_at?.toISOString() ?? null,
    enabled: w.enabled,
    projects: w.projects,
    maxTasks: w.max_tasks,
    budgetMinutes: w.budget_minutes,
    budgetMicros: w.budget_micros === null ? null : Number(w.budget_micros),
    reach: w.reach,
    open: w.enabled && openAt(spec(w), now, timezone).open,
    openedAt: w.opened_at && !w.closed_at ? w.opened_at.toISOString() : null,
  };
}

export async function listWindows(
  pool: Pool,
  actor: Actor,
  now: Date,
): Promise<{ windows: WindowView[]; pauses: PauseView[]; timezone: string | null }> {
  return withOrganization(pool, actor.organizationId, async (client) => {
    const timezone = await timezoneOf(client);
    const rows = (await client.query<WindowRow>('SELECT * FROM windows ORDER BY created_at')).rows;
    // A one-off stretch that ended more than a day ago is gone from the list.
    const kept = rows.filter(
      (w) => w.kind !== 'now' || !w.ends_at || now.getTime() - w.ends_at.getTime() < 86_400_000,
    );
    return {
      windows: kept.map((w) => view(w, now, timezone)),
      pauses: await pausesOf(client),
      timezone,
    };
  });
}

export const windowInput = z.object({
  preset: z.enum(['night', 'weekend', 'now', 'custom']).default('custom'),
  name: z.string().trim().min(1).max(60).optional(),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  startHour: z.number().int().min(0).max(23).optional(),
  endHour: z.number().int().min(0).max(23).optional(),
  hours: z.number().int().min(1).max(12).optional(),
  enabled: z.boolean().optional(),
  projects: z.array(z.uuid()).max(100).nullable().optional(),
  maxTasks: z.number().int().min(1).max(50).optional(),
  budgetMinutes: z.number().int().min(1).max(100_000).nullable().optional(),
  budgetMicros: z.number().int().min(1).nullable().optional(),
  reach: z.enum(['pr', 'preview']).optional(),
});
export type WindowInput = z.infer<typeof windowInput>;

/** Adds a window from a preset (night, weekend, now) or custom hours; « now » opens at once. */
export async function addWindow(
  pool: Pool,
  actor: Actor,
  now: Date,
  input: WindowInput,
): Promise<WindowView> {
  const preset = input.preset;
  const base =
    preset === 'night' || preset === 'weekend'
      ? PRESETS[preset]
      : preset === 'now'
        ? { name: 'Maintenant', days: [0, 1, 2, 3, 4, 5, 6], startHour: null, endHour: null }
        : {
            name: 'Créneau',
            days: input.days ?? [0, 1, 2, 3, 4, 5, 6],
            startHour: input.startHour ?? null,
            endHour: input.endHour ?? null,
          };
  const startHour = preset === 'now' ? null : (input.startHour ?? base.startHour);
  const endHour = preset === 'now' ? null : (input.endHour ?? base.endHour);
  if (preset !== 'now' && (startHour === null || endHour === null))
    throw new AppError('window.hours_missing', 400, 'Give the start and end hours.');
  const stretch = preset === 'now' ? nowStretch(now, input.hours) : null;
  return withOrganization(pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<WindowRow>(
      `INSERT INTO windows (organization_id, name, kind, days, start_hour, end_hour, starts_at, ends_at,
         enabled, projects, max_tasks, budget_minutes, budget_micros, reach, opened_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [
        actor.organizationId,
        input.name ?? base.name,
        preset,
        input.days ?? base.days,
        startHour,
        endHour,
        stretch?.startsAt ?? null,
        stretch?.endsAt ?? null,
        input.enabled ?? true,
        input.projects ?? null,
        input.maxTasks ?? 3,
        input.budgetMinutes ?? null,
        input.budgetMicros ?? null,
        input.reach ?? 'pr',
        stretch ? now : null,
      ],
    );
    await record(client, {
      organizationId: actor.organizationId,
      action: stretch ? 'window.opened' : 'window.added',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { window: rows[0]!.id, kind: preset },
    });
    return view(rows[0]!, now, await timezoneOf(client));
  });
}

export async function updateWindow(
  pool: Pool,
  actor: Actor,
  now: Date,
  id: string,
  input: Omit<WindowInput, 'preset' | 'hours'>,
): Promise<WindowView> {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('window.not_found', 404, 'No such window.');
  return withOrganization(pool, actor.organizationId, async (client) => {
    const sets: string[] = [];
    const values: unknown[] = [id];
    const set = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (input.name !== undefined) set('name', input.name);
    if (input.days !== undefined) set('days', input.days);
    if (input.startHour !== undefined) set('start_hour', input.startHour);
    if (input.endHour !== undefined) set('end_hour', input.endHour);
    if (input.enabled !== undefined) set('enabled', input.enabled);
    if (input.projects !== undefined) set('projects', input.projects);
    if (input.maxTasks !== undefined) set('max_tasks', input.maxTasks);
    if (input.budgetMinutes !== undefined) set('budget_minutes', input.budgetMinutes);
    if (input.budgetMicros !== undefined) set('budget_micros', input.budgetMicros);
    if (input.reach !== undefined) set('reach', input.reach);
    const { rows } = sets.length
      ? await client.query<WindowRow>(
          `UPDATE windows SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
          values,
        )
      : await client.query<WindowRow>('SELECT * FROM windows WHERE id = $1', [id]);
    if (!rows[0]) throw new AppError('window.not_found', 404, 'No such window.');
    return view(rows[0], now, await timezoneOf(client));
  });
}

export async function removeWindow(pool: Pool, actor: Actor, id: string): Promise<void> {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('window.not_found', 404, 'No such window.');
  await withOrganization(pool, actor.organizationId, async (client) => {
    const { rowCount } = await client.query('DELETE FROM windows WHERE id = $1', [id]);
    if (!rowCount) throw new AppError('window.not_found', 404, 'No such window.');
  });
}

export const pauseInput = z.object({
  startsOn: z.iso.date(),
  endsOn: z.iso.date().optional(),
  projectId: z.uuid().nullable().optional(),
  note: z.string().trim().max(300).optional(),
});

export async function addPause(
  pool: Pool,
  actor: Actor,
  input: z.infer<typeof pauseInput>,
): Promise<PauseView> {
  const endsOn = input.endsOn ?? input.startsOn;
  if (endsOn < input.startsOn)
    throw new AppError('pause.bad_dates', 400, 'The pause ends before it starts.');
  return withOrganization(pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO pauses (organization_id, project_id, starts_on, ends_on, note)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [actor.organizationId, input.projectId ?? null, input.startsOn, endsOn, input.note || null],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: input.projectId ?? null,
      action: 'window.paused',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { from: input.startsOn, to: endsOn },
    });
    return {
      id: rows[0]!.id,
      projectId: input.projectId ?? null,
      startsOn: input.startsOn,
      endsOn,
      note: input.note || null,
    };
  });
}

export async function removePause(pool: Pool, actor: Actor, id: string): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError('pause.not_found', 404, 'No such pause.');
  await withOrganization(pool, actor.organizationId, async (client) => {
    const { rowCount } = await client.query('DELETE FROM pauses WHERE id = $1', [id]);
    if (!rowCount) throw new AppError('pause.not_found', 404, 'No such pause.');
  });
}

/** The open window the routine works in: its projects, how far it goes, when it ends. */
export interface OpenWindow {
  id: string;
  name: string;
  reach: Reach;
  projects: string[] | null;
  endsAt: string | null;
}

/** What the routine may do now (071): free (no window set), or inside one open window. */
export type Gate =
  | { free: true }
  | {
      free: false;
      window: OpenWindow | null;
      reason: 'closed' | 'paused' | 'max_tasks' | 'budget' | null;
    };

/**
 * The routine's gate, read when it asks for a task (never polled). The first open window that is
 * not paused and still has room wins; its projects, reach and end come with it.
 */
export async function windowGate(client: Client, now: Date): Promise<Gate> {
  const rows = (await client.query<WindowRow>('SELECT * FROM windows WHERE enabled')).rows;
  if (!rows.length) return { free: true };
  const timezone = await timezoneOf(client);
  const pauses = await pausesOf(client);
  let reason: 'closed' | 'paused' | 'max_tasks' | 'budget' = 'closed';
  for (const w of rows) {
    const at = openAt(spec(w), now, timezone);
    if (!at.open) continue;
    if (pausedOn(pauses, at.startedOn!)) {
      reason = 'paused';
      continue;
    }
    // What this stretch already used: tasks taken, minutes and money the attempts reported.
    const since = w.opened_at && !w.closed_at ? w.opened_at : new Date(now.getTime() - 86_400_000);
    const used = (
      await client.query<{ taken: number; seconds: number; micros: string }>(
        `SELECT count(*) FILTER (WHERE claimed_at >= $1)::int AS taken,
                coalesce(sum(duration_seconds) FILTER (WHERE last_attempt_at >= $1), 0)::int AS seconds,
                coalesce(sum(cost_micros) FILTER (WHERE last_attempt_at >= $1), 0) AS micros
         FROM task_runs WHERE ($2::uuid[] IS NULL OR project_id = ANY($2))`,
        [since, w.projects],
      )
    ).rows[0]!;
    if (used.taken >= w.max_tasks) {
      reason = 'max_tasks';
      continue;
    }
    if (
      (w.budget_minutes && used.seconds / 60 >= w.budget_minutes) ||
      (w.budget_micros && Number(used.micros) >= Number(w.budget_micros))
    ) {
      reason = 'budget';
      continue;
    }
    const endsAt =
      w.kind === 'now'
        ? (w.ends_at?.toISOString() ?? null)
        : new Date(
            now.getTime() +
              (((w.end_hour! - localParts(now, timezone).hour + 24) % 24 || 24) * 3_600_000 -
                (now.getTime() % 3_600_000)),
          ).toISOString();
    return {
      free: false,
      window: { id: w.id, name: w.name, reach: w.reach, projects: w.projects, endsAt },
      reason: null,
    };
  }
  return { free: false, window: null, reason };
}

/** The projects paused on today's local date (a pause for one project, 071). */
export async function pausedProjects(client: Client, now: Date): Promise<Set<string>> {
  const pauses = (await pausesOf(client)).filter((p) => p.projectId);
  if (!pauses.length) return new Set();
  const today = localParts(now, await timezoneOf(client)).date;
  return new Set(pauses.filter((p) => pausedOn([p], today, p.projectId!)).map((p) => p.projectId!));
}

/**
 * The hourly cycle's part (071): windows whose stretch began are marked open, those whose stretch
 * ended are closed, and each close sends « Pendant ton absence » when there is something to say.
 */
export async function windowCycle(
  deps: {
    pool: Pool;
    now: () => Date;
    publicUrl: string;
    notifier?: { send(input: { to: string[]; subject: string; text: string }): Promise<void> };
  },
  organizationId: string,
): Promise<{ opened: number; closed: number; sent: number }> {
  const now = deps.now();
  const actor = systemActor(organizationId);
  const plan = await withOrganization(deps.pool, organizationId, async (client) => {
    const rows = (await client.query<WindowRow>('SELECT * FROM windows')).rows;
    if (!rows.length) return { opened: 0, reports: [] as { since: Date }[] };
    const timezone = await timezoneOf(client);
    const pauses = await pausesOf(client);
    let opened = 0;
    const reports: { since: Date }[] = [];
    for (const w of rows) {
      const at = openAt(spec(w), now, timezone);
      const open = w.enabled && at.open && !pausedOn(pauses, at.startedOn!);
      const running = !!w.opened_at && !w.closed_at;
      if (open && !running) {
        await client.query('UPDATE windows SET opened_at = $2, closed_at = NULL WHERE id = $1', [
          w.id,
          now,
        ]);
        await record(client, {
          organizationId,
          action: 'window.opened',
          actorPerson: actor.personId,
          channel: 'system',
          detail: { window: w.id, name: w.name },
        });
        opened++;
      } else if (!open && running) {
        await client.query('UPDATE windows SET closed_at = $2 WHERE id = $1', [w.id, now]);
        await record(client, {
          organizationId,
          action: 'window.closed',
          actorPerson: actor.personId,
          channel: 'system',
          detail: { window: w.id, name: w.name },
        });
        reports.push({ since: w.opened_at! });
      }
    }
    return { opened, reports };
  });
  let sent = 0;
  for (const { since } of plan.reports) {
    if (!deps.notifier) break;
    const mail = await withOrganization(deps.pool, organizationId, async (client) => {
      const report = await nightReport(client, since);
      const to = (
        await client.query<{ email: string }>('SELECT email FROM organization_recipients($1)', [
          organizationId,
        ])
      ).rows.map((r) => r.email);
      // The close replaces the morning summary of the day (D-067 becomes this report).
      await client.query(
        `INSERT INTO org_settings (organization_id, last_summary_at) VALUES ($1, $2)
         ON CONFLICT (organization_id) DO UPDATE SET last_summary_at = EXCLUDED.last_summary_at`,
        [organizationId, now],
      );
      return { report, to };
    });
    if (!mail.to.length || isEmpty(mail.report)) continue;
    const { subject, text } = summaryText(mail.report, 0, deps.publicUrl, { away: true });
    await deps.notifier.send({ to: mail.to, subject, text });
    sent++;
  }
  return { opened: plan.opened, closed: plan.reports.length, sent };
}

export function windowRoutes(deps: { pool: Pool; now: () => Date }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/windows', async (c) => c.json(await listWindows(deps.pool, c.var.actor, deps.now())))
    .post('/windows', async (c) => {
      const body = windowInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a window.');
      return c.json(await addWindow(deps.pool, c.var.actor, deps.now(), body.data), 201);
    })
    .patch('/windows/:id', async (c) => {
      const body = windowInput
        .omit({ preset: true, hours: true })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected window fields.');
      return c.json(
        await updateWindow(deps.pool, c.var.actor, deps.now(), c.req.param('id'), body.data),
      );
    })
    .delete('/windows/:id', async (c) => {
      await removeWindow(deps.pool, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    })
    .post('/pauses', async (c) => {
      const body = pauseInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a pause.');
      return c.json(await addPause(deps.pool, c.var.actor, body.data), 201);
    })
    .delete('/pauses/:id', async (c) => {
      await removePause(deps.pool, c.var.actor, c.req.param('id'));
      return c.body(null, 204);
    });
}
