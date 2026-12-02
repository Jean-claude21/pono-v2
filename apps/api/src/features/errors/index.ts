import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError, errorBody } from '../../platform/errors.js';
import { hashToken, newToken, type Sealer } from '../../platform/secrets.js';
import { capabilitiesOf, mayGuide } from '../capabilities/index.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { raiseSignal } from '../signals/index.js';
import { readAlert, type ErrorTracker, type TrackedIssue } from './ports.js';

export type { ErrorTracker, TrackedIssue } from './ports.js';

/**
 * The person's error tracker (054, D-064): GlitchTip or Sentry, on their own account. A project is
 * linked to one of the tracker's projects; the tracker calls Pono on a webhook whose token belongs to
 * one connection, and each alert becomes a signal where the person let it signal. With « guide »
 * on, the AI reads the open errors to fix them.
 */
export interface ErrorsDeps {
  pool: Pool;
  sealer: Sealer;
  errorTrackers?: ErrorTracker[];
  publicUrl: string;
}

const uuid = z.uuid();

async function credentialOf(client: Client, sealer: Sealer, provider: string) {
  const creds = await activeCredentials(client, sealer);
  return creds.find((c) => c.provider === provider)?.credential ?? null;
}

/** The connection's webhook token, made once and kept sealed (its hash finds the connection). */
async function hookToken(client: Client, sealer: Sealer, provider: string): Promise<string> {
  const row = (
    await client.query<{ id: string; hook_sealed: string | null }>(
      "SELECT id, hook_sealed FROM connections WHERE provider = $1 AND status = 'active'",
      [provider],
    )
  ).rows[0];
  if (!row) throw new AppError('connection.missing', 409, 'Connect the error tracker first.');
  const opened = row.hook_sealed ? sealer.open(row.hook_sealed) : null;
  if (opened) return opened;
  const { token, hash } = newToken();
  await client.query('UPDATE connections SET hook_hash = $2, hook_sealed = $3 WHERE id = $1', [
    row.id,
    hash,
    sealer.seal(token),
  ]);
  return token;
}

const trackerOf = (deps: ErrorsDeps, provider: string) =>
  (deps.errorTrackers ?? []).find((t) => t.id === provider) ?? null;

/** What the project is linked to, and the tracker projects it could be linked to. */
export async function errorsLink(deps: ErrorsDeps, actor: Actor, projectId: string) {
  if (!uuid.safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const { link, creds } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const p = (
        await client.query<{ errors_provider: string | null; errors_project: string | null }>(
          'SELECT errors_provider, errors_project FROM projects WHERE id = $1',
          [projectId],
        )
      ).rows[0];
      if (!p) throw new AppError('project.not_found', 404, 'No such project.');
      return {
        link: p.errors_provider
          ? { provider: p.errors_provider, project: p.errors_project! }
          : null,
        creds: (await activeCredentials(client, deps.sealer)).filter((c) =>
          (deps.errorTrackers ?? []).some((t) => t.id === c.provider),
        ),
      };
    },
  );
  const trackers = await Promise.all(
    creds.map(async (c) => ({
      provider: c.provider,
      projects: await trackerOf(deps, c.provider)!
        .listProjects(c.credential)
        .catch(() => null),
    })),
  );
  return { link, trackers };
}

/** Links the project to a tracker project and installs the webhook when the tracker can (console). */
export async function setErrorsLink(
  deps: ErrorsDeps,
  actor: Actor,
  projectId: string,
  input: { provider: string; project: string },
): Promise<{ installed: boolean; webhook: string }> {
  if (actor.channel !== 'console')
    throw new AppError(
      'errors.console_only',
      403,
      'The person links the error tracker, in the console.',
    );
  if (!uuid.safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const tracker = trackerOf(deps, input.provider);
  if (!tracker) throw new AppError('errors.unknown_tracker', 404, 'No such error tracker.');
  const { credential, token } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => {
      const credential = await credentialOf(client, deps.sealer, input.provider);
      if (!credential)
        throw new AppError('connection.missing', 409, 'Connect the error tracker first.');
      const updated = await client.query(
        'UPDATE projects SET errors_provider = $2, errors_project = $3 WHERE id = $1',
        [projectId, input.provider, input.project],
      );
      if (!updated.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
      await record(client, {
        organizationId: actor.organizationId,
        projectId,
        action: 'errors.linked',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { provider: input.provider, project: input.project },
      });
      return { credential, token: await hookToken(client, deps.sealer, input.provider) };
    },
  );
  const known = await tracker.listProjects(credential);
  if (!known.some((p) => p.slug === input.project))
    throw new AppError('errors.unknown_project', 404, 'The tracker has no such project.');
  const webhook = `${deps.publicUrl}/hooks/errors/${token}`;
  const installed = await tracker.addWebhook(credential, input.project, webhook).catch(() => false);
  return { installed, webhook };
}

/** The open errors of the project, for the AI to fix (only with « guide » on). */
export async function readErrors(
  deps: ErrorsDeps,
  actor: Actor,
  projectId: string,
  limit: number,
): Promise<{ linked: boolean; issues: TrackedIssue[] }> {
  if (!uuid.safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const found = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const p = (
      await client.query<{ errors_provider: string | null; errors_project: string | null }>(
        'SELECT errors_provider, errors_project FROM projects WHERE id = $1',
        [projectId],
      )
    ).rows[0];
    if (!p) throw new AppError('project.not_found', 404, 'No such project.');
    if (!p.errors_provider) return null;
    if (!(await mayGuide(client, projectId, p.errors_provider)))
      throw new AppError(
        'capability.off',
        403,
        'The person did not let their error tracker guide you: do not use it for this project.',
      );
    return {
      provider: p.errors_provider,
      project: p.errors_project!,
      credential: await credentialOf(client, deps.sealer, p.errors_provider),
    };
  });
  if (!found?.credential) return { linked: false, issues: [] };
  const tracker = trackerOf(deps, found.provider);
  if (!tracker) return { linked: false, issues: [] };
  return { linked: true, issues: await tracker.issues(found.credential, found.project, limit) };
}

/** `/v1/projects/:id/errors`: the link, and setting it. */
export function errorsRoutes(deps: ErrorsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/errors', async (c) =>
      c.json(await errorsLink(deps, c.var.actor, c.req.param('id'))),
    )
    .put('/projects/:id/errors', async (c) => {
      const body = z
        .object({ provider: z.string().min(1).max(64), project: z.string().min(1).max(100) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError('request.invalid', 400, 'Expected provider and project.');
      return c.json(await setErrorsLink(deps, c.var.actor, c.req.param('id'), body.data));
    });
}

/**
 * `/hooks/errors/:token`: a tracker's alert. The token's hash names one connection, hence one
 * organization; the alert becomes a signal on the linked project where « signal » is on. Answers
 * 202 whatever it does with it, so a tracker never retries in a loop.
 */
export function errorsHook(deps: ErrorsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().post('/errors/:token', async (c) => {
    const token = c.req.param('token');
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      return c.json(errorBody('hooks.unknown', 'No such hook.'), 404);
    const found = (
      await deps.pool.query<{ organization_id: string; provider: string }>(
        'SELECT organization_id, provider FROM connection_by_hook($1)',
        [hashToken(token)],
      )
    ).rows[0];
    if (!found) return c.json(errorBody('hooks.unknown', 'No such hook.'), 404);
    const alert = readAlert(await c.req.json().catch(() => null));
    if (!alert) return c.body(null, 202);
    await withOrganization(deps.pool, found.organization_id, async (client) => {
      const project = alert.project
        ? (
            await client.query<{ id: string }>(
              'SELECT id FROM projects WHERE errors_provider = $1 AND errors_project = $2',
              [found.provider, alert.project],
            )
          ).rows[0]
        : undefined;
      if (!project) return;
      const cap = (await capabilitiesOf(client, project.id)).find(
        (x) => x.provider === found.provider,
      );
      if (!cap?.signal) return;
      await raiseSignal(client, {
        organizationId: found.organization_id,
        projectId: project.id,
        source: found.provider,
        kind: alert.uptime ? 'uptime' : 'error',
        fingerprint: `${found.provider}:${alert.project}:${alert.issueId ?? alert.title}`,
        title: alert.title,
        level: alert.level,
        detail: { link: alert.link },
      });
    });
    return c.body(null, 202);
  });
}
