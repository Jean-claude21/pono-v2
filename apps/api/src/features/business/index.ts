import { Hono } from 'hono';
import { z } from 'zod';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import { siteMetrics, type MetricsDeps } from '../analytics/index.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps } from '../projects/index.js';
import { loopOfWeekly, loopSettings, setLoop } from '../loops/index.js';
import { addTask } from '../tasks/index.js';
import { toolsFor } from '../tools/index.js';
import type { SalesPeriod, SalesReader } from './ports.js';

export type { SalesPeriod, SalesReader } from './ports.js';

/**
 * Business and learning (084, D-090). Once a week, Pono reads each project's sales (the payment
 * tool in force, 077) and its visits, writes a summary and at most three proposals. Pono proposes;
 * it never invents work nor launches it: a proposal becomes a task only by the person's gesture.
 * After a task, the agent may propose a note for the project's instructions; accepted, it is in
 * the next task's context.
 */

export interface BusinessDeps extends ProjectsDeps, Partial<Pick<MetricsDeps, 'analytics'>> {
  sales?: SalesReader[];
}

export type SalesView =
  | { state: 'measured'; provider: string; week: SalesPeriod; previous: SalesPeriod }
  | { state: 'not_connected' | 'shared' | 'refused'; provider?: string };
export type VisitsView =
  { state: 'measured'; visits: number; previous: number } | { state: 'unavailable' };

export interface WeekSummary {
  from: string;
  to: string;
  sales: SalesView;
  visits: VisitsView;
}

export type ProposalKind = 'sales_drop' | 'no_sales' | 'visits_drop' | 'sales_up';

/** The week just ended, Monday 00:00 UTC to the next Monday. */
export function lastWeek(now: Date): { from: Date; to: Date } {
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  to.setUTCDate(to.getUTCDate() - ((to.getUTCDay() + 6) % 7));
  return { from: new Date(to.getTime() - 7 * 86_400_000), to };
}

const percent = (now: number, before: number) =>
  Math.round((Math.abs(now - before) / before) * 100);

/**
 * At most three proposals, from the figures alone, the most pressing first. A change counts from
 * 30 % and from enough to mean something: three sales, fifty visits.
 */
export function proposalsOf(
  s: WeekSummary,
): { kind: ProposalKind; detail: Record<string, number> }[] {
  const out: { kind: ProposalKind; detail: Record<string, number> }[] = [];
  const sales = s.sales.state === 'measured' ? s.sales : null;
  const visits = s.visits.state === 'measured' ? s.visits : null;
  if (sales && sales.previous.count >= 3 && sales.week.count <= sales.previous.count * 0.7)
    out.push({
      kind: 'sales_drop',
      detail: {
        count: sales.week.count,
        previous: sales.previous.count,
        percent: percent(sales.week.count, sales.previous.count),
      },
    });
  if (sales && sales.week.count === 0 && visits && visits.visits >= 50)
    out.push({ kind: 'no_sales', detail: { visits: visits.visits } });
  if (visits && visits.previous >= 50 && visits.visits <= visits.previous * 0.7)
    out.push({
      kind: 'visits_drop',
      detail: {
        visits: visits.visits,
        previous: visits.previous,
        percent: percent(visits.visits, visits.previous),
      },
    });
  if (sales && sales.previous.count >= 3 && sales.week.count >= sales.previous.count * 1.3)
    out.push({
      kind: 'sales_up',
      detail: {
        count: sales.week.count,
        previous: sales.previous.count,
        percent: percent(sales.week.count, sales.previous.count),
      },
    });
  return out.slice(0, 3);
}

/** The task a proposal becomes, in the agent's words (English, like Pono's other tasks). */
function taskOf(kind: ProposalKind, d: Record<string, unknown>) {
  const n = (k: string) => Number(d[k] ?? 0);
  switch (kind) {
    case 'sales_drop':
      return {
        title: `Find why sales dropped ${n('percent')} % last week`,
        detail: `${n('count')} sales last week, ${n('previous')} the week before.`,
        criteria: ['The likely cause is written in the task', 'One change is proposed to fix it'],
      };
    case 'no_sales':
      return {
        title: `Check the buying path end to end: ${n('visits')} visits, no sale last week`,
        detail: 'The site had visits and no completed sale.',
        criteria: ['A test purchase goes through', 'What blocked buyers, if anything, is fixed'],
      };
    case 'visits_drop':
      return {
        title: `Find why visits dropped ${n('percent')} % last week`,
        detail: `${n('visits')} visits last week, ${n('previous')} the week before.`,
        criteria: ['The cause of the drop is found and written in the task'],
      };
    case 'sales_up':
      return {
        title: `Find what brought ${n('percent')} % more sales last week`,
        detail: `${n('count')} sales last week, ${n('previous')} the week before.`,
        criteria: ['What worked is written in the task', 'One next step is proposed'],
      };
  }
}

/** Where a project's sales are read: the payment tool in force, when it is a sales connection. */
async function salesSource(
  client: Client,
  deps: BusinessDeps,
  projectId: string,
): Promise<{ reader: SalesReader; credential: string } | SalesView> {
  const tool = (await toolsFor(client, projectId)).find((t) => t.usage === 'payments');
  if (!tool) return { state: 'not_connected' };
  const reader = deps.sales?.find((r) => r.id === tool.provider);
  const credential = (await activeCredentials(client, deps.sealer, 'sales')).find(
    (c) => c.provider === tool.provider,
  )?.credential;
  if (!reader || !credential) return { state: 'not_connected', provider: tool.provider };
  // One payment account serves one business: when several projects use the same one, its sales
  // cannot be told apart, and Pono says so rather than count them twice.
  const { rows } = await client.query<{ id: string }>('SELECT id FROM projects');
  let sharing = 0;
  for (const r of rows)
    if (
      (await toolsFor(client, r.id)).some(
        (t) => t.usage === 'payments' && t.provider === tool.provider,
      )
    )
      sharing++;
  if (sharing > 1) return { state: 'shared', provider: tool.provider };
  return { reader, credential };
}

async function readSales(
  deps: BusinessDeps,
  organizationId: string,
  projectId: string,
  week: { from: Date; to: Date },
): Promise<SalesView> {
  const source = await withOrganization(deps.pool, organizationId, (client) =>
    salesSource(client, deps, projectId),
  );
  if ('state' in source) return source;
  const before = { from: new Date(week.from.getTime() - 7 * 86_400_000), to: week.from };
  try {
    return {
      state: 'measured',
      provider: source.reader.id,
      week: await source.reader.sales(source.credential, week),
      previous: await source.reader.sales(source.credential, before),
    };
  } catch (error) {
    if (error instanceof ProviderError) return { state: 'refused', provider: source.reader.id };
    throw error;
  }
}

/**
 * 121: the number of sales of a project over a range, for the measures catalogue; null when its
 * sales cannot be read (no payment tool, an account shared by several projects, a refusal).
 */
export async function salesCount(
  deps: BusinessDeps,
  organizationId: string,
  projectId: string,
  range: { from: Date; to: Date },
): Promise<number | null> {
  const source = await withOrganization(deps.pool, organizationId, (client) =>
    salesSource(client, deps, projectId),
  );
  if ('state' in source) return null;
  try {
    return (await source.reader.sales(source.credential, range)).count;
  } catch (error) {
    if (error instanceof ProviderError) return null;
    throw error;
  }
}

async function readVisits(
  deps: BusinessDeps,
  actor: Actor,
  projectId: string,
): Promise<VisitsView> {
  if (!deps.analytics?.length) return { state: 'unavailable' };
  const m = { ...deps, analytics: deps.analytics };
  const week = await siteMetrics(m, actor, projectId, 7);
  const two = await siteMetrics(m, actor, projectId, 14);
  if (week.source !== 'measured' || two.source !== 'measured') return { state: 'unavailable' };
  return {
    state: 'measured',
    visits: week.stats.visits,
    previous: Math.max(0, two.stats.visits - week.stats.visits),
  };
}

/**
 * The weekly pass, Monday at 6 UTC in the hourly cycle: one summary per project and week, written
 * once; its proposals wait in À décider. Projects with neither sales nor visits get none.
 */
export async function businessWeek(deps: BusinessDeps, organizationId: string): Promise<number> {
  const actor = systemActor(organizationId);
  const week = lastWeek(deps.now());
  const day = week.from.toISOString().slice(0, 10);
  const projects = await withOrganization(deps.pool, organizationId, async (client) =>
    (
      await client.query<{ id: string }>(
        `SELECT p.id FROM projects p WHERE NOT EXISTS
           (SELECT 1 FROM business_weeks b WHERE b.project_id = p.id AND b.week = $1)`,
        [day],
      )
    ).rows.map((r) => r.id),
  );
  let written = 0;
  for (const projectId of projects) {
    const summary: WeekSummary = {
      from: week.from.toISOString(),
      to: week.to.toISOString(),
      sales: await readSales(deps, organizationId, projectId, week),
      visits: await readVisits(deps, actor, projectId).catch(() => ({
        state: 'unavailable' as const,
      })),
    };
    if (summary.sales.state !== 'measured' && summary.visits.state !== 'measured') continue;
    const acting: { id: string; kind: ProposalKind; detail: Record<string, unknown> }[] = [];
    await withOrganization(deps.pool, organizationId, async (client) => {
      // 120: each proposal is a loop's; its level says whether it is quiet, waits, or acts.
      const settings = await loopSettings(client);
      const { rowCount } = await client.query(
        `INSERT INTO business_weeks (organization_id, project_id, week, summary)
         VALUES ($1, $2, $3, $4) ON CONFLICT (project_id, week) DO NOTHING`,
        [organizationId, projectId, day, summary],
      );
      if (!rowCount) return;
      written++;
      for (const p of proposalsOf(summary)) {
        const loop = loopOfWeekly(p.kind);
        const level = loop ? settings.get(loop.id)?.level : 'propose';
        if (level === 'observe') continue;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO business_proposals (organization_id, project_id, week, kind, detail)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (project_id, week, kind) DO NOTHING
           RETURNING id`,
          [organizationId, projectId, day, p.kind, p.detail],
        );
        if (rows[0] && (level === 'act_window' || level === 'act_alone'))
          acting.push({ id: rows[0].id, kind: p.kind, detail: p.detail });
      }
    });
    // Acting loops make the task at once, outside the summary's transaction (it opens an issue).
    for (const p of acting) {
      const number = (
        await addTask(deps, actor, projectId, { ...taskOf(p.kind, p.detail), source: 'signal' })
      ).number;
      await withOrganization(deps.pool, organizationId, async (client) => {
        await client.query(
          `UPDATE business_proposals SET status = 'task', task_number = $2, decided_at = now()
           WHERE id = $1`,
          [p.id, number],
        );
        await record(client, {
          organizationId,
          projectId,
          action: 'loop.acted',
          actorPerson: actor.personId,
          channel: 'system',
          detail: { loop: loopOfWeekly(p.kind)?.id ?? p.kind, task: number },
        });
      });
    }
  }
  return written;
}

export interface ProposalView {
  id: string;
  projectId: string;
  projectName: string;
  kind: ProposalKind;
  detail: Record<string, unknown>;
  status: 'proposed' | 'task' | 'dismissed';
  taskNumber: number | null;
}

const proposalSelect = `SELECT b.id, b.project_id AS "projectId", p.name AS "projectName", b.kind,
  b.detail, b.status, b.task_number AS "taskNumber"
  FROM business_proposals b JOIN projects p ON p.id = b.project_id`;

/** The proposals waiting for the person, for À décider. */
export async function openProposals(client: Client): Promise<ProposalView[]> {
  return (
    await client.query<ProposalView>(
      `${proposalSelect} WHERE b.status = 'proposed' ORDER BY b.created_at DESC LIMIT 30`,
    )
  ).rows;
}

export interface NoteView {
  id: string;
  projectId: string;
  projectName: string;
  taskNumber: number;
  text: string;
}

/** The notes waiting for the person, for À décider. */
export async function openNotes(client: Client): Promise<NoteView[]> {
  return (
    await client.query<NoteView>(
      `SELECT n.id, n.project_id AS "projectId", p.name AS "projectName",
         n.task_number AS "taskNumber", n.text
       FROM project_notes n JOIN projects p ON p.id = n.project_id
       WHERE n.status = 'proposed' ORDER BY n.created_at DESC LIMIT 30`,
    )
  ).rows;
}

/** What the agent learnt on a task, kept as a proposal (one per task; a later report replaces it). */
export async function proposeNote(
  client: Client,
  organizationId: string,
  projectId: string,
  taskNumber: number,
  text: string,
): Promise<void> {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (clean.length < 3) return;
  await client.query(
    `INSERT INTO project_notes (organization_id, project_id, task_number, text)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, task_number) DO UPDATE SET text = EXCLUDED.text, created_at = now()
       WHERE project_notes.status = 'proposed'`,
    [organizationId, projectId, taskNumber, clean],
  );
}

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError('business.person_only', 403, 'The person decides, in the console.');
};
const uuid = (id: string, code: string) => {
  if (!z.uuid().safeParse(id).success) throw new AppError(code, 404, 'Not found.');
};

/** The longest a project's instructions may be (0027). */
const INSTRUCTIONS_MAX = 6000;

export function businessRoutes(deps: BusinessDeps): Hono<AppEnv> {
  return (
    new Hono<AppEnv>()
      // The project's last summary and its proposals.
      .get('/projects/:id/business', async (c) => {
        uuid(c.req.param('id'), 'project.not_found');
        return c.json(
          await withOrganization(deps.pool, c.var.actor.organizationId, async (client) => {
            const w = (
              await client.query<{ week: Date; summary: WeekSummary }>(
                `SELECT week, summary FROM business_weeks WHERE project_id = $1
                 ORDER BY week DESC LIMIT 1`,
                [c.req.param('id')],
              )
            ).rows[0];
            const proposals = w
              ? (
                  await client.query<ProposalView>(
                    `${proposalSelect} WHERE b.project_id = $1 AND b.week = $2 ORDER BY b.created_at`,
                    [c.req.param('id'), w.week],
                  )
                ).rows
              : [];
            return { summary: w?.summary ?? null, proposals };
          }),
        );
      })
      .post('/business/proposals/:id/:gesture{task|dismiss|always}', async (c) => {
        const actor = c.var.actor;
        personOnly(actor);
        uuid(c.req.param('id'), 'business.not_found');
        const p = await withOrganization(
          deps.pool,
          actor.organizationId,
          async (client) =>
            (
              await client.query<ProposalView>(
                `${proposalSelect} WHERE b.id = $1 AND b.status = 'proposed'`,
                [c.req.param('id')],
              )
            ).rows[0],
        );
        if (!p) throw new AppError('business.not_found', 404, 'No such proposal waiting.');
        let number: number | null = null;
        if (c.req.param('gesture') !== 'dismiss') {
          const t = taskOf(p.kind, p.detail);
          number = (await addTask(deps, actor, p.projectId, { ...t, source: 'person' })).number;
        }
        await withOrganization(deps.pool, actor.organizationId, async (client) => {
          await client.query(
            `UPDATE business_proposals SET status = $2, task_number = $3, decided_at = now()
             WHERE id = $1`,
            [p.id, number === null ? 'dismissed' : 'task', number],
          );
          await record(client, {
            organizationId: actor.organizationId,
            projectId: p.projectId,
            action: number === null ? 'business.dismissed' : 'business.task',
            actorPerson: actor.personId,
            channel: actor.channel,
            detail: { kind: p.kind, ...(number === null ? {} : { task: number }) },
          });
        });
        // 120: « Toujours faire ça »: the proposal's loop acts in a window from now on.
        const loop = loopOfWeekly(p.kind);
        if (c.req.param('gesture') === 'always' && loop)
          await setLoop(deps, actor, loop.id, { level: 'act_window', threshold: null });
        return number === null ? c.body(null, 204) : c.json({ number }, 201);
      })
      // A note accepted joins the project's instructions: the next task reads it.
      .post('/notes/:id/:gesture{accept|dismiss}', async (c) => {
        const actor = c.var.actor;
        personOnly(actor);
        uuid(c.req.param('id'), 'note.not_found');
        const accept = c.req.param('gesture') === 'accept';
        await withOrganization(deps.pool, actor.organizationId, async (client) => {
          const n = (
            await client.query<{ project_id: string; text: string; instructions: string }>(
              `SELECT n.project_id, n.text, p.instructions FROM project_notes n
               JOIN projects p ON p.id = n.project_id WHERE n.id = $1 AND n.status = 'proposed'
               FOR UPDATE OF n`,
              [c.req.param('id')],
            )
          ).rows[0];
          if (!n) throw new AppError('note.not_found', 404, 'No such note waiting.');
          if (accept) {
            const next = `${n.instructions.trimEnd()}${n.instructions.trim() ? '\n' : ''}- ${n.text}`;
            if (next.length > INSTRUCTIONS_MAX)
              throw new AppError(
                'note.too_long',
                409,
                'The project’s instructions are full: shorten them first.',
              );
            await client.query('UPDATE projects SET instructions = $2 WHERE id = $1', [
              n.project_id,
              next,
            ]);
          }
          await client.query(
            `UPDATE project_notes SET status = $2, decided_at = now() WHERE id = $1`,
            [c.req.param('id'), accept ? 'accepted' : 'dismissed'],
          );
          await record(client, {
            organizationId: actor.organizationId,
            projectId: n.project_id,
            action: accept ? 'note.accepted' : 'note.dismissed',
            actorPerson: actor.personId,
            channel: actor.channel,
            detail: {},
          });
        });
        return c.body(null, 204);
      })
  );
}
