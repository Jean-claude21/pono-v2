import { Hono } from 'hono';
import { openNotes, openProposals } from '../business/index.js';
import { loopProposals } from '../loops/index.js';
import { z } from 'zod';
import { AppError } from '../../platform/errors.js';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import { TOOLS_CHANGED_AT } from '../agents/mcp.js';
import { VARIABLE_NEEDS } from '../agents/needs.js';
import { resolveTemplate, catalogFor, type Catalog } from '../catalog/index.js';
import { minutesView } from '../minutes/index.js';
import { dueSoon } from '../tasks/index.js';
import { waitingProposals } from '../gateway/index.js';

/**
 * What waits for the person now (042), in one place: the console's first card. Each item says
 * what, for which project, and where the gesture is. Read from the database only, no provider.
 */

export type TodoKind =
  | 'release_waiting'
  | 'release_not_live'
  | 'rollback_requested'
  | 'production_rolled_back'
  | 'agent_stale'
  | 'key_missing'
  | 'task_handed_back'
  | 'task_to_decide'
  | 'launch_paused'
  | 'minutes_warning'
  | 'minutes_reached'
  | 'task_due_soon'
  | 'outside_proposal'
  | 'loop_proposal'
  | 'business_proposal'
  | 'note_proposal'
  | 'quota_warning';

/** Most urgent first (066): production first, then what blocks work, then housekeeping. */
const URGENCY: TodoKind[] = [
  'rollback_requested',
  'production_rolled_back',
  'minutes_reached',
  'release_waiting',
  'task_to_decide',
  'outside_proposal',
  'loop_proposal',
  'note_proposal',
  'business_proposal',
  'task_due_soon',
  'launch_paused',
  'task_handed_back',
  'key_missing',
  'release_not_live',
  'minutes_warning',
  'quota_warning',
  'agent_stale',
];

export interface TodoItem {
  /** Stable while the thing waits, so the console can tell what the person has already seen. */
  id?: string;
  kind: TodoKind;
  projectId: string | null;
  projectName: string | null;
  /** Facts the console shows as they are (a release number, a key name, an agent's name). */
  detail: Record<string, string | number | null>;
  /** Where the gesture is, in the console. */
  href: string;
}

export async function todo(
  deps: { pool: Pool; catalog: Catalog; now?: () => Date },
  actor: Actor,
): Promise<TodoItem[]> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const items: TodoItem[] = [];
    const releases = (
      await client.query<{
        project_id: string;
        name: string;
        number: number;
        status: string;
        live: string | null;
        before: string | null;
        after: string | null;
      }>(
        // 094: a release that waits carries the live deployment and the preview, as pictures.
        `SELECT DISTINCT ON (r.project_id, r.number) r.project_id, p.name, r.number, r.status, r.live,
           (SELECT external_id FROM deployments d WHERE d.project_id = r.project_id
              AND d.environment = 'production' AND d.status = 'succeeded' AND d.picture_url IS NOT NULL
              ORDER BY d.created_at DESC LIMIT 1) AS before,
           (SELECT external_id FROM deployments d WHERE d.project_id = r.project_id
              AND d.environment = 'preview' AND d.status = 'succeeded' AND d.picture_url IS NOT NULL
              ORDER BY d.created_at DESC LIMIT 1) AS after
         FROM releases r JOIN projects p ON p.id = r.project_id
         WHERE (r.status = 'waiting' OR r.live = 'not_live')
         ORDER BY r.project_id, r.number, r.created_at DESC`,
      )
    ).rows;
    for (const r of releases)
      items.push({
        kind: r.status === 'waiting' ? 'release_waiting' : 'release_not_live',
        projectId: r.project_id,
        projectName: r.name,
        detail:
          r.status === 'waiting'
            ? { number: r.number, before: r.before, after: r.after }
            : { number: r.number },
        href: `/projects/${r.project_id}#releases`,
      });

    const alerts = (
      await client.query<{ key: string; kind: string; detail: Record<string, unknown> }>(
        "SELECT key, kind, detail FROM alerts WHERE resolved_at IS NULL AND kind = 'release'",
      )
    ).rows;
    const names = new Map(
      (await client.query<{ id: string; name: string }>('SELECT id, name FROM projects')).rows.map(
        (p) => [p.id, p.name],
      ),
    );
    for (const a of alerts) {
      const projectId = typeof a.detail.projectId === 'string' ? a.detail.projectId : null;
      if (a.key.startsWith('rollback:') || a.key.startsWith('rolled-back:'))
        items.push({
          kind: a.key.startsWith('rollback:') ? 'rollback_requested' : 'production_rolled_back',
          projectId,
          projectName: projectId ? (names.get(projectId) ?? null) : null,
          detail: { reason: typeof a.detail.reason === 'string' ? a.detail.reason : null },
          href: projectId ? `/projects/${projectId}#releases` : '/',
        });
    }

    const agents = (
      await client.query<{ name: string }>(
        'SELECT name FROM agent_tokens WHERE revoked_at IS NULL AND tools_listed_at < $1',
        [TOOLS_CHANGED_AT],
      )
    ).rows;
    for (const a of agents)
      items.push({
        kind: 'agent_stale',
        projectId: null,
        projectName: null,
        detail: { agent: a.name },
        href: '/agents',
      });

    // A launched project whose template needs a key (emails, payments) that nobody gave yet.
    const launched = (
      await client.query<{ id: string; name: string; template: string | null }>(
        `SELECT p.id, p.name, (SELECT detail->>'template' FROM journal j WHERE j.project_id = p.id
           AND j.action = 'project.launched' ORDER BY j.created_at DESC LIMIT 1) AS template
         FROM projects p`,
      )
    ).rows.filter((p) => p.template);
    for (const p of launched) {
      const needs = resolveTemplate(catalog.templates, p.template!)?.needs ?? [];
      const keys = new Set(
        (
          await client.query<{ name: string }>(
            'SELECT name FROM project_variables WHERE project_id = $1 AND sealed_value IS NOT NULL',
            [p.id],
          )
        ).rows.map((r) => r.name),
      );
      for (const need of ['emails', 'payments'] as const) {
        const wanted = VARIABLE_NEEDS[need];
        if (needs.includes(need) && wanted && !wanted.names.some((n) => keys.has(n)))
          items.push({
            kind: 'key_missing',
            projectId: p.id,
            projectName: p.name,
            detail: { need, example: wanted.names[0]! },
            href: `/projects/${p.id}#variables`,
          });
      }
    }
    // A task the agent finished, checked, waiting for the person's decision (068).
    const finished = (
      await client.query<{
        project_id: string;
        name: string;
        number: number;
        title: string | null;
        last_note: string | null;
        done: string | null;
        doubts: string | null;
      }>(
        `SELECT r.project_id, p.name, r.number, r.title, r.last_note,
                r.report->>'done' AS done, r.report->>'doubts' AS doubts
         FROM task_runs r JOIN projects p ON p.id = r.project_id
         WHERE r.state = 'to_decide' ORDER BY r.last_attempt_at NULLS LAST`,
      )
    ).rows;
    for (const t of finished)
      items.push({
        kind: 'task_to_decide',
        projectId: t.project_id,
        projectName: t.name,
        detail: {
          number: t.number,
          title: t.title,
          note: t.done ?? t.last_note,
          doubts: t.doubts,
        },
        href: `/decide?tache=${t.project_id}-${t.number}`,
      });

    // A task the routine gave back (blocked, or out of attempts): the person unblocks it.
    const back = (
      await client.query<{
        project_id: string;
        name: string;
        number: number;
        title: string | null;
        last_note: string | null;
      }>(
        `SELECT r.project_id, p.name, r.number, r.title, r.last_note
         FROM task_runs r JOIN projects p ON p.id = r.project_id
         WHERE r.handed_back ORDER BY r.last_attempt_at DESC NULLS LAST`,
      )
    ).rows;
    for (const t of back)
      items.push({
        kind: 'task_handed_back',
        projectId: t.project_id,
        projectName: t.name,
        detail: { number: t.number, title: t.title, note: t.last_note },
        href: `/decide?tache=${t.project_id}-${t.number}`,
      });

    // Launches stopped after repeated failures (072): the person looks, then resumes.
    const paused = (
      await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM projects WHERE launch_paused_at IS NOT NULL ORDER BY name',
      )
    ).rows;
    for (const p of paused)
      items.push({
        kind: 'launch_paused',
        projectId: p.id,
        projectName: p.name,
        detail: { failures: 3 },
        href: `/projects/${p.id}#tasks`,
      });

    // A call to one of the person's own tools, proposed by the agent or a chat (078).
    for (const x of await waitingProposals(client))
      items.push({
        kind: 'outside_proposal',
        projectId: x.projectId,
        projectName: x.projectId ? (names.get(x.projectId) ?? null) : null,
        detail: {
          proposal: x.id,
          server: x.server,
          tool: x.tool,
          task: x.task,
          arguments: JSON.stringify(x.arguments).slice(0, 400),
        },
        href: '/decide',
      });

    // A loop at « propose » (081): a signal that could become a task.
    for (const x of await loopProposals(client))
      items.push({
        kind: 'loop_proposal',
        projectId: x.projectId,
        projectName: x.projectName,
        detail: {
          signal: x.signal,
          loop: x.loop,
          loopName: x.loopName.fr,
          loopNameEn: x.loopName.en,
          action: x.action,
          callServer: x.call?.server ?? null,
          callTool: x.call?.tool ?? null,
          release: x.release,
          title: x.title,
          said: x.said?.fr ?? null,
          saidEn: x.said?.en ?? null,
          occurrences: x.occurrences,
        },
        href: '/decide',
      });

    // 084: the week's proposals, and the notes an agent proposed for a project's instructions.
    for (const x of await openProposals(client))
      items.push({
        kind: 'business_proposal',
        projectId: x.projectId,
        projectName: x.projectName,
        detail: { proposal: x.id, kind: x.kind, ...x.detail },
        href: '/decide',
      });
    for (const x of await openNotes(client))
      items.push({
        kind: 'note_proposal',
        projectId: x.projectId,
        projectName: x.projectName,
        detail: { note: x.id, number: x.taskNumber, text: x.text },
        href: '/decide',
      });

    // A « pour le » within two days, not accepted yet (075).
    for (const t of await dueSoon(client, deps.now?.() ?? new Date()))
      items.push({
        kind: 'task_due_soon',
        projectId: t.project_id,
        projectName: t.name,
        detail: { number: t.number, title: t.title, due: t.due },
        href: `/decide?tache=${t.project_id}-${t.number}`,
      });

    // The month's sandbox minutes (074): at 80 % a warning, at 100 % launches stop.
    const minutes = await minutesView(client, deps.now?.() ?? new Date());
    if (minutes.minutes.level !== 'ok')
      items.push({
        kind: minutes.minutes.level === 'reached' ? 'minutes_reached' : 'minutes_warning',
        projectId: null,
        projectName: null,
        detail: { used: minutes.minutes.used, limit: minutes.minutes.limit, month: minutes.month },
        href: '/usage',
      });
    else if (minutes.tokens.level === 'reached')
      items.push({
        kind: 'minutes_reached',
        projectId: null,
        projectName: null,
        detail: { tokens: minutes.tokens.used, limit: minutes.tokens.limit, month: minutes.month },
        href: '/usage',
      });
    for (const p of minutes.projects.filter((x) => x.level !== 'ok'))
      items.push({
        kind: p.level === 'reached' ? 'minutes_reached' : 'minutes_warning',
        projectId: p.id,
        projectName: p.name,
        detail: { used: p.minutes, limit: p.budget, month: minutes.month },
        href: '/usage',
      });

    // 098: a tool's free allowance at 80 % (the alerts of the usage readings, 005).
    const quotas = (
      await client.query<{ key: string; level: string; detail: Record<string, unknown> }>(
        "SELECT key, level, detail FROM alerts WHERE resolved_at IS NULL AND kind = 'quota' ORDER BY key",
      )
    ).rows;
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    // 109: a database meter is read per database of the whole account; only those of a Pono
    // project are the person's business here (the usage page still shows them all).
    const ours = new Set(
      (
        await client.query<{ name: string; database_ref: string | null }>(
          'SELECT name, database_ref FROM projects',
        )
      ).rows.flatMap((p) => [p.name, p.database_ref ?? ''].map((n) => n.toLowerCase())),
    );
    const concerns = (q: { detail: Record<string, unknown> }) => {
      const meter = text(q.detail.meter) ?? '';
      if (!meter.startsWith('database.')) return true;
      const subject = (text(q.detail.subject) ?? '').toLowerCase();
      return subject !== '' && ours.has(subject);
    };
    for (const q of quotas.filter(concerns))
      items.push({
        kind: 'quota_warning',
        projectId: null,
        projectName: null,
        detail: {
          alert: q.key,
          level: q.level,
          provider: text(q.detail.provider),
          meter: text(q.detail.meter),
          subject: text(q.detail.subject),
          used: num(q.detail.used),
          quota: num(q.detail.quota),
          unit: text(q.detail.unit),
          ratio: num(q.detail.ratio),
          fullBy: text(q.detail.fullBy),
          resetAt: text(q.detail.resetAt),
        },
        href: '/decide',
      });

    return items
      .map((item) => ({ ...item, id: todoId(item) }))
      .sort((a, b) => URGENCY.indexOf(a.kind) - URGENCY.indexOf(b.kind));
  });
}

export function todoId(item: TodoItem): string {
  const d = item.detail;
  const what = d.proposal ?? d.number ?? d.agent ?? d.need ?? d.reason ?? d.month ?? d.alert ?? '';
  return `${item.kind}:${item.projectId ?? ''}:${String(what)}`;
}

/** The decisions (066): what waits, each marked seen or not by this person. */
export async function decisions(
  deps: { pool: Pool; catalog: Catalog; now?: () => Date },
  actor: Actor,
): Promise<(TodoItem & { id: string; seen: boolean })[]> {
  const items = await todo(deps, actor);
  const seen = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ decision_id: string }>(
      'SELECT decision_id FROM decisions_seen WHERE person_id = $1',
      [actor.personId],
    );
    return new Set(rows.map((r) => r.decision_id));
  });
  return items.map((i) => ({ ...i, id: i.id ?? todoId(i), seen: seen.has(i.id ?? todoId(i)) }));
}

export function todoRoutes(deps: { pool: Pool; catalog: Catalog; now?: () => Date }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/todo', async (c) => c.json({ items: await todo(deps, c.var.actor) }))
    .get('/decisions', async (c) => c.json({ decisions: await decisions(deps, c.var.actor) }))
    .post('/decisions/seen', async (c) => {
      const body = z
        .object({ ids: z.array(z.string().min(1).max(300)).min(1).max(100) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected decision ids.');
      const actor = c.var.actor;
      await withOrganization(deps.pool, actor.organizationId, async (client) => {
        for (const id of body.data.ids)
          await client.query(
            `INSERT INTO decisions_seen (organization_id, person_id, decision_id) VALUES ($1, $2, $3)
             ON CONFLICT (person_id, decision_id) DO NOTHING`,
            [actor.organizationId, actor.personId, id],
          );
      });
      return c.body(null, 204);
    });
}

/**
 * Each item in one plain sentence, with its gesture (051): an assistant relays it as it is, so a
 * missing key is never dropped as « not a decision ». English: the assistant speaks the person's
 * language.
 */
export function sayItem(item: TodoItem): string {
  const p = item.projectName ?? 'A project';
  const d = item.detail;
  const why = typeof d.reason === 'string' && d.reason ? ` (${d.reason})` : '';
  switch (item.kind) {
    case 'release_waiting':
      return `${p}: release #${d.number} waits for your approval in the console.`;
    case 'release_not_live':
      return `${p}: release #${d.number} is merged, but production does not serve it yet.`;
    case 'rollback_requested':
      return `${p}: a rollback was requested${why}; you decide it in the console.`;
    case 'production_rolled_back':
      return `${p}: production was rolled back automatically${why}.`;
    case 'agent_stale':
      return `${String(d.agent)} uses an old list of Pono's tools: remove it in your AI and add it again with the same address.`;
    case 'task_to_decide':
      return `${p}: task #${d.number}${d.title ? ` « ${String(d.title)} »` : ''} is done and checked; the person accepts it or sends it back with a word (decide_task).`;
    case 'task_handed_back':
      return `${p}: task #${d.number}${d.title ? ` « ${String(d.title)} »` : ''} was handed back${d.note ? `: ${String(d.note)}` : ''}; unblock it, then give it back to the routine.`;
    case 'launch_paused':
      return `${p}: Pono stopped launching tasks after ${String(d.failures)} failed runs in a row; look at the journal, then resume launches in the console.`;
    case 'task_due_soon':
      return `${p}: task #${d.number}${d.title ? ` « ${String(d.title)} »` : ''} is due on ${String(d.due)} and is not done yet; move its date (plan_task) or give it priority.`;
    case 'minutes_warning':
      return `${item.projectName ?? 'The account'}: ${String(d.used)} of ${String(d.limit)} sandbox minutes used this month (80 % reached).`;
    case 'minutes_reached':
      return d.tokens !== undefined
        ? `The account reached its token budget this month (${String(d.tokens)} of ${String(d.limit)}): Pono launches nothing more; raise the budget in the console, or wait for next month.`
        : `${item.projectName ?? 'The account'}: this month's ${String(d.limit)} sandbox minutes are spent; Pono launches nothing more and puts the sandboxes to sleep. Raise the budget in the console, or wait for next month.`;
    case 'outside_proposal':
      return `${item.projectName ?? 'The account'}: a call to ${String(d.tool)} on the person's ${String(d.server)} waits for their approval in the console.`;
    case 'loop_proposal':
      return d.action === 'rollback'
        ? `${p}: release #${String(d.release)} broke production in the hour after it went live. The person goes back to the previous version or dismisses it in the console.`
        : `${p}: ${String(d.title)} (seen ${String(d.occurrences)} time(s)). The person makes it a task or dismisses it in the console.`;
    case 'business_proposal':
      return `${p}: last week's figures suggest « ${String(d.kind)} »; the person makes it a task or lets it go in the console. Pono never launches it alone.`;
    case 'note_proposal':
      return `${p}: after task #${String(d.number)}, the agent proposes a note for the project's instructions: « ${String(d.text)} ». The person accepts it or lets it go in the console.`;
    case 'quota_warning':
      return `${String(d.provider)}${d.subject ? ` (${String(d.subject)})` : ''}: ${Math.round(Number(d.ratio) * 100)} % of the free allowance used (${String(d.used)} of ${String(d.quota)} ${String(d.unit)})${d.fullBy ? `; at this pace it is full around ${String(d.fullBy)}` : ''}. The person chooses: a paid plan at ${String(d.provider)}, or less use.`;
    case 'key_missing':
      return `${p}: the ${String(d.need)} key is missing (for example ${String(d.example)}); set it in the project's variables in the console.`;
  }
}
