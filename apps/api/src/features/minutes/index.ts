import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * Minutes, budget and tokens (074, D-080). A minute is a minute a sandbox is awake, whatever woke it.
 * Pono counts them itself when a sandbox changes state and at each hourly reading: nothing polls.
 * The month is the UTC month, the provider's. The ceiling is the plan's minutes or the person's own
 * budget, the lower; at 80 % a decision warns, at 100 % launches stop and sandboxes sleep.
 */

export type Origin = 'window' | 'chat' | 'console';

/** What woke a sandbox, from who asked: the chat, the console, or Pono's own launch. */
export function originOf(channel: string): Origin {
  if (channel === 'mcp') return 'chat';
  if (channel === 'system') return 'window';
  return 'console';
}

const DAY_MS = 86_400_000;
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** A stretch of awake time cut at each UTC midnight, so each day holds its own minutes. */
export function splitByDay(from: Date, to: Date): { day: string; minutes: number }[] {
  const parts: { day: string; minutes: number }[] = [];
  let at = from.getTime();
  const end = to.getTime();
  while (at < end) {
    const midnight = Math.floor(at / DAY_MS) * DAY_MS + DAY_MS;
    const stop = Math.min(end, midnight);
    parts.push({ day: dayOf(new Date(at)), minutes: (stop - at) / 60_000 });
    at = stop;
  }
  return parts;
}

async function addUsage(
  client: Client,
  row: {
    organizationId: string;
    projectId: string;
    day: string;
    origin: Origin;
    number: number;
    minutes?: number;
    tokensIn?: number;
    tokensOut?: number;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO usage_minutes (organization_id, project_id, day, origin, number, minutes, tokens_in, tokens_out)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (project_id, day, origin, number) DO UPDATE SET
       minutes = usage_minutes.minutes + EXCLUDED.minutes,
       tokens_in = usage_minutes.tokens_in + EXCLUDED.tokens_in,
       tokens_out = usage_minutes.tokens_out + EXCLUDED.tokens_out`,
    [
      row.organizationId,
      row.projectId,
      row.day,
      row.origin,
      row.number,
      Math.round((row.minutes ?? 0) * 100) / 100,
      Math.max(0, Math.round(row.tokensIn ?? 0)),
      Math.max(0, Math.round(row.tokensOut ?? 0)),
    ],
  );
}

export interface MeteredServer {
  organization_id: string;
  project_id: string;
  status: string;
  status_at: Date;
  metered_at: Date | null;
  awake_origin: Origin | null;
}

const ACTIVE = new Set(['provisioning', 'running', 'waking']);

/**
 * Counts an awake sandbox's minutes up to `until`. While Pono's launch runs on the project, the
 * minutes go to that task and to the window; otherwise to what woke the sandbox.
 */
export async function meterServer(client: Client, s: MeteredServer, until: Date): Promise<void> {
  if (!ACTIVE.has(s.status)) return;
  const from = s.metered_at ?? s.status_at;
  if (until.getTime() <= from.getTime()) return;
  const job = (
    await client.query<{ number: number }>(
      "SELECT number FROM jobs WHERE project_id = $1 AND status = 'running' ORDER BY started_at DESC LIMIT 1",
      [s.project_id],
    )
  ).rows[0];
  for (const part of splitByDay(from, until))
    await addUsage(client, {
      organizationId: s.organization_id,
      projectId: s.project_id,
      day: part.day,
      origin: job ? 'window' : (s.awake_origin ?? 'console'),
      number: job?.number ?? 0,
      minutes: part.minutes,
    });
}

/** The agent's tokens at the end of a job: on its task, and on the day's row of the window. */
export async function addTokens(
  client: Client,
  input: { organizationId: string; projectId: string; number: number; at: Date },
  tokens: { input: number; output: number },
): Promise<void> {
  if (!tokens.input && !tokens.output) return;
  await addUsage(client, {
    organizationId: input.organizationId,
    projectId: input.projectId,
    day: dayOf(input.at),
    origin: 'window',
    number: input.number,
    tokensIn: tokens.input,
    tokensOut: tokens.output,
  });
  await client.query(
    `UPDATE task_runs SET tokens_in = tokens_in + $3, tokens_out = tokens_out + $4
     WHERE project_id = $1 AND number = $2`,
    [input.projectId, input.number, Math.round(tokens.input), Math.round(tokens.output)],
  );
}

/**
 * What the agent spent, read from the end of its output (073's log): Claude Code's `result` event
 * gives input (with the cache) and output tokens; Codex gives one total, kept as input.
 */
export function readTokens(tail: string): { input: number; output: number } {
  let input = 0;
  let output = 0;
  for (const line of tail.split('\n').reverse()) {
    const text = line.trim();
    if (text.startsWith('{') && text.includes('"result"')) {
      try {
        const event = JSON.parse(text) as {
          type?: string;
          usage?: Record<string, number | undefined>;
        };
        if (event.type === 'result' && event.usage) {
          const u = event.usage;
          input =
            (u.input_tokens ?? 0) +
            (u.cache_creation_input_tokens ?? 0) +
            (u.cache_read_input_tokens ?? 0);
          output = u.output_tokens ?? 0;
          return { input, output };
        }
      } catch {
        // A line cut by tail: the next one up may be whole.
      }
    }
    const codex = /tokens used[:\s]*([\d,. ]+)/i.exec(text);
    if (codex) {
      input = Number(codex[1]!.replace(/[^\d]/g, '')) || 0;
      return { input, output: 0 };
    }
  }
  return { input, output };
}

export type Level = 'ok' | 'warning' | 'reached';

export interface Ceiling {
  used: number;
  /** The lower of the plan's minutes and the person's budget; null when neither is set. */
  limit: number | null;
  level: Level;
}

export function levelOf(used: number, limit: number | null): Level {
  if (!limit) return 'ok';
  if (used >= limit) return 'reached';
  if (used >= limit * 0.8) return 'warning';
  return 'ok';
}

const lower = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.min(a, b);

export interface MinutesView {
  month: string;
  minutes: Ceiling & { plan: number | null; budget: number | null; left: number | null };
  tokens: Ceiling & { input: number; output: number; budget: number | null };
  /** Launches stop and sandboxes sleep for the whole account. */
  stopped: boolean;
  projects: {
    id: string;
    name: string;
    minutes: number;
    tokens: number;
    budget: number | null;
    level: Level;
  }[];
  byOrigin: Record<Origin, number>;
  byDay: { day: string; minutes: number }[];
}

/** This month's minutes and tokens, against the plan and the person's budgets. */
export async function minutesView(client: Client, now: Date): Promise<MinutesView> {
  const start = dayOf(monthStart(now));
  const plan = (
    await client.query<{ monthly_minutes: number | null }>(
      'SELECT o.monthly_minutes FROM organizations g JOIN plan_offers o ON o.plan = g.plan',
    )
  ).rows[0];
  const budgets = (
    await client.query<{
      project_id: string | null;
      minutes: number | null;
      tokens: string | null;
    }>('SELECT project_id, minutes, tokens FROM budgets')
  ).rows;
  const account = budgets.find((b) => b.project_id === null);
  const rows = (
    await client.query<{
      project_id: string;
      name: string;
      day: string;
      origin: Origin;
      minutes: string;
      tokens_in: string;
      tokens_out: string;
    }>(
      `SELECT u.project_id, p.name, to_char(u.day, 'YYYY-MM-DD') AS day, u.origin,
              u.minutes, u.tokens_in, u.tokens_out
       FROM usage_minutes u JOIN projects p ON p.id = u.project_id WHERE u.day >= $1`,
      [start],
    )
  ).rows;
  const all = (await client.query<{ id: string; name: string }>('SELECT id, name FROM projects'))
    .rows;
  const round = (n: number) => Math.round(n);
  const used = rows.reduce((s, r) => s + Number(r.minutes), 0);
  const input = rows.reduce((s, r) => s + Number(r.tokens_in), 0);
  const output = rows.reduce((s, r) => s + Number(r.tokens_out), 0);
  const planMinutes = plan?.monthly_minutes ?? null;
  const budgetMinutes = account?.minutes ?? null;
  const limit = lower(planMinutes, budgetMinutes);
  const tokenBudget = account?.tokens ? Number(account.tokens) : null;
  const minutes = {
    used: round(used),
    plan: planMinutes,
    budget: budgetMinutes,
    limit,
    left: limit === null ? null : Math.max(0, limit - round(used)),
    level: levelOf(used, limit),
  };
  const tokens = {
    used: input + output,
    input,
    output,
    budget: tokenBudget,
    limit: tokenBudget,
    level: levelOf(input + output, tokenBudget),
  };
  const byOrigin: Record<Origin, number> = { window: 0, chat: 0, console: 0 };
  const days = new Map<string, number>();
  for (const r of rows) {
    byOrigin[r.origin] += Number(r.minutes);
    days.set(r.day, (days.get(r.day) ?? 0) + Number(r.minutes));
  }
  return {
    month: start.slice(0, 7),
    minutes,
    tokens,
    stopped: minutes.level === 'reached' || tokens.level === 'reached',
    projects: all
      .map((p) => {
        const mine = rows.filter((r) => r.project_id === p.id);
        const spent = mine.reduce((s, r) => s + Number(r.minutes), 0);
        const budget = budgets.find((b) => b.project_id === p.id)?.minutes ?? null;
        return {
          id: p.id,
          name: p.name,
          minutes: round(spent),
          tokens: mine.reduce((s, r) => s + Number(r.tokens_in) + Number(r.tokens_out), 0),
          budget,
          level: levelOf(spent, budget),
        };
      })
      .sort((a, b) => b.minutes - a.minutes),
    byOrigin: {
      window: round(byOrigin.window),
      chat: round(byOrigin.chat),
      console: round(byOrigin.console),
    },
    byDay: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, m]) => ({ day, minutes: round(m) })),
  };
}

/** Projects where nothing may launch or stay awake now: the account's ceiling, or their own. */
export async function stoppedProjects(client: Client, now: Date): Promise<Set<string> | 'all'> {
  const view = await minutesView(client, now);
  if (view.stopped) return 'all';
  return new Set(view.projects.filter((p) => p.level === 'reached').map((p) => p.id));
}

export function isStopped(stopped: Set<string> | 'all', projectId: string): boolean {
  return stopped === 'all' || stopped.has(projectId);
}

/** Refuses a sandbox waking while its month is spent (074): the person raises the budget first. */
export async function ensureMinutes(client: Client, now: Date, projectId: string): Promise<void> {
  if (isStopped(await stoppedProjects(client, now), projectId))
    throw new AppError(
      'minutes.reached',
      402,
      'This month’s sandbox minutes are spent: raise the budget, or wait for next month.',
    );
}

const budgetBody = z.object({
  projectId: z.uuid().nullable().default(null),
  minutes: z.number().int().min(1).max(1_000_000).nullable(),
  tokens: z.number().int().min(1).max(100_000_000_000).nullable().optional(),
});

export function minutesRoutes(deps: { pool: Pool; now: () => Date }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/minutes', async (c) =>
      c.json(
        await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
          minutesView(client, deps.now()),
        ),
      ),
    )
    .put('/budgets', async (c) => {
      const body = budgetBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a budget.');
      const actor = c.var.actor;
      const b = body.data;
      const view = await withOrganization(deps.pool, actor.organizationId, async (client) => {
        if (b.projectId) {
          const found = await client.query('SELECT 1 FROM projects WHERE id = $1', [b.projectId]);
          if (!found.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
        }
        await client.query(
          b.projectId
            ? 'DELETE FROM budgets WHERE project_id = $1'
            : 'DELETE FROM budgets WHERE project_id IS NULL AND $1::uuid IS NULL',
          [b.projectId],
        );
        if (b.minutes !== null || (b.tokens ?? null) !== null)
          await client.query(
            'INSERT INTO budgets (organization_id, project_id, minutes, tokens) VALUES ($1, $2, $3, $4)',
            [actor.organizationId, b.projectId, b.minutes, b.projectId ? null : (b.tokens ?? null)],
          );
        await record(client, {
          organizationId: actor.organizationId,
          projectId: b.projectId,
          action: 'budget.set',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { minutes: b.minutes, tokens: b.tokens ?? null },
        });
        return minutesView(client, deps.now());
      });
      return c.json(view);
    });
}
