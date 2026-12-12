import { Hono } from 'hono';
import { systemActor, type Actor, type AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { hashToken, newToken } from '../../platform/secrets.js';
import { projectFiles, writePlan, type ManifestDeps, type Plan } from '../manifest/index.js';
import { asPlanFile, runningPlan, type ProposedPlan } from '../plan-build/index.js';
import { listTasks, type TaskView } from '../tasks/index.js';
import { knownUseName, toolsFor, USE_ALIASES, USES } from '../tools/index.js';

/**
 * A project's roadmap (134, D-139): one source, the plan (.pono/plan.yaml, as agreed in the chat),
 * read four ways — phases, board, calendar, milestones — plus the file itself. The tasks' states
 * come from the tasks (GitHub issues): a closed one is done. Nothing here is stored but the
 * calendar address's hash; the calendar is read on demand, never on a timer.
 */

/** Where a task stands on the board. */
export type Column = 'todo' | 'running' | 'decide' | 'done';

const COLUMN: Record<TaskView['state'], Column> = {
  ready: 'todo',
  scheduled: 'running',
  running: 'running',
  verifying: 'running',
  to_decide: 'decide',
  handed_back: 'decide',
  returned: 'todo',
  later: 'todo',
  accepted: 'done',
};

export interface RoadmapTask {
  id: string;
  title: string;
  number: number | null;
  column: Column | null;
  /** The task's own state, as the Tasks page names it (136); null when closed or not started. */
  state: TaskView['state'] | null;
  notBefore: string | null;
  due: string | null;
  after: string[];
}

/**
 * A tool a phase names (136): its name as the plan says it and, when Pono recognises the use, the
 * tool in force for it on the project (null: nothing linked). Absent for a name Pono does not know.
 */
export interface RoadmapTool {
  name: string;
  provider?: string | null;
}

export interface RoadmapPhase {
  id: string;
  title: string;
  outcome: string | null;
  features: string[];
  exit: string[];
  tools: RoadmapTool[];
  milestone: string | null;
  state: 'done' | 'running' | 'planned';
  tasks: RoadmapTask[];
}

export interface Roadmap {
  /** plan: the plan agreed in the chat; file: only .pono/plan.yaml; none: no plan yet. */
  source: 'plan' | 'file' | 'none';
  goal: string | null;
  current: string | null;
  /** « Phase n sur m », 1-based; null with no phase running. */
  position: { n: number; of: number } | null;
  /** The phase to start once the current one is done (132). */
  next: string | null;
  phases: RoadmapPhase[];
  /** The task waiting for the person, first: the roadmap's status line. */
  waiting: { number: number; title: string } | null;
  /**
   * The plan as a file (136, D-141): .pono/plan.yaml as Pono holds it, the very plan the other views
   * read. `pending` is the pull request that brings it into the repository, while it is not merged.
   */
  file: { yaml: string; pending: number | null } | null;
}

type AnyPhase = ProposedPlan['phases'][number] | Plan['phases'][number];

/** The roadmap from a plan and the open tasks (pure). */
export function readRoadmap(
  plan: {
    goal?: string | undefined;
    current?: string | null | undefined;
    phases: AnyPhase[];
  } | null,
  numbers: Record<string, number>,
  open: TaskView[] | null,
  source: Roadmap['source'],
): Roadmap {
  if (!plan || plan.phases.length === 0)
    return {
      source: 'none',
      goal: null,
      current: null,
      position: null,
      next: null,
      phases: [],
      waiting: null,
      file: null,
    };
  const byNumber = new Map((open ?? []).map((t) => [t.number, t]));
  const phases: RoadmapPhase[] = plan.phases.map((ph) => {
    const tasks: RoadmapTask[] = (ph.tasks ?? []).map((t) => {
      const issue = 'issue' in t && typeof t.issue === 'number' ? t.issue : null;
      const number: number | null = numbers[t.id] ?? issue;
      const live = number !== null ? byNumber.get(number) : undefined;
      const column: Column | null =
        number === null || open === null ? null : live ? COLUMN[live.state] : 'done';
      return {
        id: t.id,
        title: t.title,
        number,
        column,
        state: live?.state ?? null,
        notBefore: live?.plan?.notBefore ?? t.not_before ?? null,
        due: live?.plan?.due ?? live?.due ?? t.due ?? null,
        after: t.after ?? [],
      };
    });
    const started = tasks.filter((t) => t.number !== null);
    const done = started.length > 0 && started.every((t) => t.column === 'done');
    return {
      id: ph.id,
      title: ph.title,
      outcome: ph.outcome ?? null,
      features: ph.features ?? [],
      exit: ph.exit ?? [],
      tools: (ph.tools ?? []).map((name) => ({ name })),
      milestone: ph.milestone ?? null,
      state: done ? 'done' : started.length > 0 || ph.id === plan.current ? 'running' : 'planned',
      tasks,
    };
  });
  const at = phases.findIndex((p) => p.id === plan.current);
  const current =
    at >= 0 ? phases[at]!.id : (phases.find((p) => p.state === 'running')?.id ?? null);
  const index = phases.findIndex((p) => p.id === current);
  const next =
    index >= 0 && phases[index]!.state === 'done'
      ? (phases.find((p, i) => i > index && p.state === 'planned')?.id ?? null)
      : null;
  const decide = phases
    .flatMap((p) => p.tasks)
    .find((t) => t.column === 'decide' && t.number !== null);
  return {
    source,
    goal: plan.goal ?? null,
    current,
    position: index >= 0 ? { n: index + 1, of: phases.length } : null,
    next,
    phases,
    waiting: decide ? { number: decide.number!, title: decide.title } : null,
    file: null,
  };
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim();

/**
 * Each phase tool with the tool in force for its use (136, pure): a name that is a use Pono knows
 * (in French or English) or a linked provider's name. Any other name stays as written.
 */
export function linkTools(
  phases: RoadmapPhase[],
  inForce: { usage: string; provider: string }[],
): RoadmapPhase[] {
  const useOf = new Map<string, string>();
  for (const use of USES) {
    const names = knownUseName(use);
    if (names)
      for (const n of [names.fr, names.en, use, ...(USE_ALIASES[use] ?? [])])
        useOf.set(fold(n), use);
  }
  const byUse = new Map(inForce.map((t) => [t.usage, t.provider]));
  const providers = new Set(inForce.map((t) => fold(t.provider)));
  return phases.map((ph) => ({
    ...ph,
    tools: ph.tools.map(({ name }) => {
      const key = fold(name);
      if (providers.has(key)) return { name, provider: name };
      const use = useOf.get(key);
      return use ? { name, provider: byUse.get(use) ?? null } : { name };
    }),
  }));
}

/** The phase and task ids of a plan, in order: what tells two plans apart for the roadmap. */
const shape = (plan: Plan | null) =>
  JSON.stringify(plan?.phases.map((p) => [p.id, (p.tasks ?? []).map((t) => t.id)]) ?? null);

export async function projectRoadmap(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<Roadmap> {
  const open = await listTasks(deps, actor, projectId).catch(() => null);
  const running = await runningPlan(deps, actor, projectId);
  const files = await projectFiles(deps, actor, projectId).catch(() => null);
  const inRepository = files?.files.find((f) => f.kind === 'plan')?.plan ?? null;
  const inForce = await withOrganization(deps.pool, actor.organizationId, (client) =>
    toolsFor(client, projectId),
  ).catch(() => []);
  if (running) {
    const road = readRoadmap(
      { ...running.plan, current: running.current },
      running.tasks,
      open,
      'plan',
    );
    const held = asPlanFile(running.plan, running.tasks, running.current);
    // The file shows the plan Pono holds; while the repository still has another, the pull request
    // that brings this one is said (136: the text view never contradicts the other views).
    const pending = shape(inRepository) === shape(held) ? null : running.pullRequest;
    return {
      ...road,
      phases: linkTools(road.phases, inForce),
      file: { yaml: writePlan(held), pending },
    };
  }
  // No plan agreed in the chat: the repository's own .pono/plan.yaml, if it holds one.
  const road = readRoadmap(inRepository, {}, open, inRepository ? 'file' : 'none');
  return {
    ...road,
    phases: linkTools(road.phases, inForce),
    file: inRepository ? { yaml: writePlan(inRepository), pending: null } : null,
  };
}

/* The calendar (134): an address to subscribe to, read on demand by the person's calendar. */

const ICS_DAY = (d: string) => d.replaceAll('-', '');
const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

/** The roadmap's milestones and task dates as iCalendar all-day events (pure). */
export function roadmapCalendar(name: string, roadmap: Roadmap, url: string): string {
  const events: string[] = [];
  const event = (uid: string, day: string, summary: string, description: string) =>
    events.push(
      [
        'BEGIN:VEVENT',
        `UID:${uid}@pono`,
        `DTSTAMP:${ICS_DAY(day)}T000000Z`,
        `DTSTART;VALUE=DATE:${ICS_DAY(day)}`,
        `DTEND;VALUE=DATE:${ICS_DAY(nextDay(day))}`,
        `SUMMARY:${icsText(summary)}`,
        `DESCRIPTION:${icsText(description)}`,
        `URL:${url}`,
        'END:VEVENT',
      ].join('\r\n'),
    );
  for (const ph of roadmap.phases) {
    if (ph.milestone)
      event(`${name}-${ph.id}`, ph.milestone, `${name} · ${ph.title}`, ph.outcome ?? ph.title);
    for (const t of ph.tasks)
      if (t.due && t.column !== 'done')
        event(
          `${name}-${ph.id}-${t.id}`,
          t.due,
          `${name} · ${t.number ? `#${t.number} ` : ''}${t.title}`,
          ph.title,
        );
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pono//Roadmap//FR',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${icsText(name)}`,
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/** A new calendar address for the project: the old one stops answering. Only the hash is kept. */
export async function newCalendar(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<{ url: string }> {
  const { token, hash } = newToken();
  const updated = await withOrganization(deps.pool, actor.organizationId, (c) =>
    c.query('UPDATE projects SET calendar_hash = $2 WHERE id = $1', [projectId, hash]),
  );
  if (!updated.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
  return { url: `${deps.publicUrl ?? ''}/cal/${token}.ics` };
}

export function roadmapRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/roadmap', async (c) =>
      c.json(await projectRoadmap(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/projects/:id/calendar', async (c) =>
      c.json(await newCalendar(deps, c.var.actor, c.req.param('id'))),
    );
}

/** `/cal/:token.ics`: the person's calendar reads the roadmap, by the address's secret alone. */
export function calendarFeed(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/:file', async (c) => {
    const m = /^([A-Za-z0-9_-]{20,100})\.ics$/u.exec(c.req.param('file'));
    if (!m) return c.text('Not found', 404);
    const found = (
      await deps.pool.query<{ organization_id: string; project_id: string; name: string }>(
        'SELECT organization_id, project_id, name FROM project_by_calendar($1)',
        [hashToken(m[1]!)],
      )
    ).rows[0];
    if (!found) return c.text('Not found', 404);
    const roadmap = await projectRoadmap(
      deps,
      systemActor(found.organization_id),
      found.project_id,
    );
    const page = `${deps.publicUrl ?? ''}/projects/${found.project_id}#roadmap`;
    return c.body(roadmapCalendar(found.name, roadmap, page), 200, {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=900',
    });
  });
}
