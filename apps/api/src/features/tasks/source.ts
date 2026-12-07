import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { Issue, ProjectsDeps } from '../projects/index.js';

/** The label Pono's tasks carry at their source (056). */
const LABEL = 'pono';

/**
 * Where a project's tasks live (080, D-086): the code host's issues labelled « pono » (056), or
 * another tracker. Pono reads and writes them there; it never keeps a second copy, so there is no
 * two-way sync to keep right.
 */
export type TaskSourceKind = 'code_host' | 'tracker';

/**
 * A tracker's task numbers sit above this base inside Pono (D-086): its numbers start at 1 like the
 * code host's, and a project that changes source keeps the history of both apart. The tracker's
 * own reference (« ENG-12 ») is what the person sees.
 */
export const TRACKER_BASE = 1_000_000;

/** What the tasks feature calls: the same shape whatever the source. */
export interface IssueSource {
  readonly kind: TaskSourceKind;
  readonly provider: string;
  list(label: string): Promise<Issue[]>;
  create(input: { title: string; body: string; labels: string[] }): Promise<Issue>;
  comment(number: number, body: string): Promise<void>;
  /** Closes it at its source, when the source can (080: a task moved away). */
  close?(number: number): Promise<void>;
}

const lift = (issue: Issue): Issue => ({
  ...issue,
  ref: issue.ref ?? `#${issue.number}`,
  number: issue.number + TRACKER_BASE,
});

type Creds = { provider: string; credential: string }[];
interface SourceRow {
  repository: string;
  task_source: string;
  task_source_ref: string | null;
}

/** A source opened with the keys at hand; throws when it cannot be reached. */
function openSource(deps: ProjectsDeps, creds: Creds, project: SourceRow): IssueSource {
  if (project.task_source !== 'code_host') {
    const tracker = deps.adapters.trackers?.find((t) => t.id === project.task_source);
    const credential = creds.find((c) => c.provider === project.task_source)?.credential;
    if (!tracker || !credential || !project.task_source_ref)
      throw new AppError('tasks.source_missing', 409, 'Connect the project’s task tracker again.');
    const team = project.task_source_ref;
    return {
      kind: 'tracker',
      provider: tracker.id,
      list: async (label) => (await tracker.listIssues(credential, team, label)).map(lift),
      create: async (input) => lift(await tracker.createIssue(credential, team, input)),
      comment: (number, body) =>
        tracker.commentIssue(credential, team, number - TRACKER_BASE, body),
    };
  }
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const credential = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  if (!host.listIssues || !host.createIssue)
    throw new AppError('tasks.unsupported', 409, 'This code host does not hold tasks.');
  const repo = project.repository;
  const list = host.listIssues.bind(host);
  const create = host.createIssue.bind(host);
  return {
    kind: 'code_host',
    provider: host.id,
    list: (label) => list(credential, repo, label),
    create: (input) => create(credential, repo, input),
    comment: async (number, body) => {
      await host.commentIssue?.(credential, repo, number, body);
    },
    ...(host.closeIssue
      ? { close: (number: number) => host.closeIssue!(credential, repo, number) }
      : {}),
  };
}

async function sourceRow(deps: ProjectsDeps, actor: Actor, projectId: string) {
  if (!z.uuid().safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<SourceRow>(
      'SELECT repository, task_source, task_source_ref FROM projects WHERE id = $1',
      [projectId],
    );
    if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
    return { project: rows[0], creds: await activeCredentials(client, deps.sealer) };
  });
}

/** The project's task source, opened with the person's key there. */
export async function issueSource(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<IssueSource> {
  const { project, creds } = await sourceRow(deps, actor, projectId);
  return openSource(deps, creds, project);
}

export interface TaskSourceView {
  /** `code_host`, or the tracker's provider id. */
  source: string;
  /** The tracker's team, when the source is a tracker. */
  team: string | null;
  trackers: {
    provider: string;
    connected: boolean;
    /** The teams the key sees; null when the tracker is not connected or did not answer. */
    teams: { id: string; name: string; key: string }[] | null;
  }[];
}

/** Where the project's tasks live, and where they could go. */
export async function taskSourceView(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<TaskSourceView> {
  const { project, creds } = await sourceRow(deps, actor, projectId);
  const trackers = await Promise.all(
    (deps.adapters.trackers ?? []).map(async (t) => {
      const credential = creds.find((c) => c.provider === t.id)?.credential;
      const teams = credential ? await t.teams(credential).catch(() => null) : null;
      return { provider: t.id, connected: Boolean(credential), teams };
    }),
  );
  return { source: project.task_source, team: project.task_source_ref, trackers };
}

/** Tasks that are being worked: a move waits until they are back. */
const BUSY = ['scheduled', 'running', 'verifying'];

/**
 * Changes where the project's tasks live (080). With `move`, each open task is created at the new
 * source (title, text, criteria, a link back), the old one gets a word and is closed when the old
 * source can, and its plan follows. No sync afterwards: the new source is the only one read.
 */
export async function setTaskSource(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  input: { source: string; team?: string | undefined; move: boolean },
): Promise<{ moved: number; failed: number }> {
  if (actor.channel !== 'console')
    throw new AppError(
      'tasks.person_only',
      403,
      'A person changes where tasks live, in the console.',
    );
  const { project, creds } = await sourceRow(deps, actor, projectId);
  const next: SourceRow = {
    repository: project.repository,
    task_source: input.source,
    task_source_ref: input.source === 'code_host' ? null : (input.team ?? null),
  };
  if (next.task_source === project.task_source && next.task_source_ref === project.task_source_ref)
    return { moved: 0, failed: 0 };
  if (input.source !== 'code_host') {
    const tracker = deps.adapters.trackers?.find((t) => t.id === input.source);
    if (!tracker) throw new AppError('tasks.unknown_source', 404, 'No such task source.');
    const credential = creds.find((c) => c.provider === tracker.id)?.credential;
    if (!credential) throw new AppError('tasks.source_missing', 409, 'Connect this tracker first.');
    const teams = await tracker.teams(credential).catch((e: unknown) => {
      if (e instanceof ProviderError && e.unauthorized)
        throw new AppError('tasks.source_missing', 409, 'Connect this tracker again.');
      throw new AppError('tasks.source_unreachable', 502, 'The tracker did not answer.');
    });
    if (!input.team || !teams.some((t) => t.id === input.team))
      throw new AppError('request.invalid', 400, 'Choose one of the tracker’s teams.');
  }
  const to = openSource(deps, creds, next);
  let moved = 0;
  let failed = 0;
  if (input.move) {
    const busy = await withOrganization(
      deps.pool,
      actor.organizationId,
      async (client) =>
        (
          await client.query('SELECT 1 FROM task_runs WHERE project_id = $1 AND state = ANY($2)', [
            projectId,
            BUSY,
          ])
        ).rowCount,
    );
    if (busy)
      throw new AppError('tasks.busy', 409, 'A task is being worked: move once it is back.');
    const from = openSource(deps, creds, project);
    const open = await from.list(LABEL).catch(() => {
      throw new AppError('tasks.source_unreachable', 502, 'The current source did not answer.');
    });
    for (const task of open) {
      try {
        const made = await to.create({
          title: task.title,
          body: `${task.body}\n\n---\nMoved by Pono from ${task.url}`.trim(),
          labels: [LABEL],
        });
        await from
          .comment(
            task.number,
            `Pono · déplacée vers ${made.url}. Moved to ${made.url}; follow it there.`,
          )
          .catch(() => undefined);
        await from.close?.(task.number).catch(() => undefined);
        await withOrganization(deps.pool, actor.organizationId, (client) =>
          client.query('UPDATE task_plans SET number = $3 WHERE project_id = $1 AND number = $2', [
            projectId,
            task.number,
            made.number,
          ]),
        );
        moved += 1;
      } catch {
        failed += 1;
      }
    }
  }
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query('UPDATE projects SET task_source = $2, task_source_ref = $3 WHERE id = $1', [
      projectId,
      next.task_source,
      next.task_source_ref,
    ]);
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'tasks.source_changed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { from: project.task_source, to: next.task_source, moved, failed },
    });
  });
  return { moved, failed };
}

const sourceInput = z.object({
  source: z.string().min(1).max(40),
  team: z.string().min(1).max(200).optional(),
  move: z.boolean().default(false),
});

/** `/v1/projects/:id/task-source`: where the tasks live, and the person's move. */
export function taskSourceRoutes(deps: ProjectsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/task-source', async (c) =>
      c.json(await taskSourceView(deps, c.var.actor, c.req.param('id'))),
    )
    .put('/projects/:id/task-source', async (c) => {
      const body = sourceInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a source.');
      return c.json(await setTaskSource(deps, c.var.actor, c.req.param('id'), body.data));
    });
}
