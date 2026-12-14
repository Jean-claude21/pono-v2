import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps } from '../projects/index.js';
import { ciBranchFingerprint, raiseSignal, resolveSignal } from '../signals/index.js';

/**
 * Incidents and deployments (082, D-088). The code host tells Pono, signed, when a workflow ends
 * and when a deployment changes state. A failure on the default branch, or of a production
 * deployment, is a signal; the loop engine (081) turns it into a « repair » task with its trace. An
 * error from the person's error tracker already arrives by its own webhook (054) and is the
 * « error » loop.
 */

interface WorkflowRun {
  action?: string;
  workflow_run?: {
    name?: string;
    conclusion?: string | null;
    head_branch?: string;
    head_sha?: string;
    html_url?: string;
  };
  repository?: { full_name?: string };
}

interface DeploymentStatus {
  deployment_status?: { state?: string; target_url?: string | null; log_url?: string | null };
  deployment?: { environment?: string; sha?: string };
  repository?: { full_name?: string };
}

const FAILED_RUN = ['failure', 'timed_out', 'startup_failure'];
const FAILED_DEPLOY = ['failure', 'error'];

/** One signed event from the code host: signals opened or closed, for every project of the repository. */
export async function onCodeEvent(pool: Pool, event: string, payload: unknown): Promise<number> {
  const repo = (payload as { repository?: { full_name?: string } }).repository?.full_name;
  if (!repo || (event !== 'workflow_run' && event !== 'deployment_status')) return 0;
  const { rows } = await pool.query<{
    organization_id: string;
    project_id: string;
    name: string;
    default_branch: string;
  }>('SELECT * FROM projects_of_repository($1)', [repo]);
  let touched = 0;
  for (const p of rows) {
    await withOrganization(pool, p.organization_id, async (client) => {
      if (event === 'workflow_run') {
        const run = (payload as WorkflowRun).workflow_run;
        if ((payload as WorkflowRun).action !== 'completed' || !run) return;
        // 138: dev too, where the agent's work lands: a broken CI there is a task, not only a refused release.
        const branch = run.head_branch ?? '';
        if (branch !== p.default_branch && branch !== 'dev') return;
        const name = (run.name ?? 'workflow').slice(0, 80);
        const fingerprint =
          branch === p.default_branch
            ? `ci_failed:${p.project_id}:${name}`
            : // 142: one broken CI per working branch, the same signal the release evaluation raises.
              ciBranchFingerprint(p.project_id, branch);
        if (FAILED_RUN.includes(run.conclusion ?? '')) {
          await raiseSignal(client, {
            organizationId: p.organization_id,
            projectId: p.project_id,
            source: 'code_host',
            kind: 'ci_failed',
            fingerprint,
            title: `${p.name}: workflow « ${name} » failed on ${branch}`,
            level: 'bad',
            detail: {
              project: p.name,
              // 140 (T3): what the console and the task say, in the person's language.
              said: {
                fr: `Le contrôle « ${name} » échoue sur ${branch}`,
                en: `The « ${name} » check fails on ${branch}`,
              },
              link: run.html_url ?? null,
              commit: run.head_sha?.slice(0, 7) ?? null,
              branch: run.head_branch,
            },
          });
          touched++;
        } else if (run.conclusion === 'success') {
          await resolveSignal(client, fingerprint);
          touched++;
        }
        return;
      }
      const d = payload as DeploymentStatus;
      const state = d.deployment_status?.state ?? '';
      if (!/prod/i.test(d.deployment?.environment ?? '')) return;
      // The same fingerprint as the hosting's own reading (052): one signal, whoever saw it first.
      const fingerprint = `deploy_failed:${p.project_id}`;
      if (FAILED_DEPLOY.includes(state)) {
        await raiseSignal(client, {
          organizationId: p.organization_id,
          projectId: p.project_id,
          source: 'code_host',
          kind: 'deploy_failed',
          fingerprint,
          title: `${p.name}: the production deployment failed`,
          level: 'warn',
          detail: {
            project: p.name,
            said: {
              fr: 'Le déploiement de production a échoué',
              en: 'The production deployment failed',
            },
            link: d.deployment_status?.log_url ?? d.deployment_status?.target_url ?? null,
            commit: d.deployment?.sha?.slice(0, 7) ?? null,
          },
        });
        touched++;
      } else if (state === 'success') {
        await resolveSignal(client, fingerprint);
        touched++;
      }
    });
  }
  return touched;
}

export interface IncidentsDeps extends ProjectsDeps {
  publicUrl: string;
  webhookSecret?: string;
}

/**
 * Asks the code host to tell Pono when a workflow ends or a deployment changes (the « CI broken » and
 * « deploy failed » loops read it). The console sets it for an imported repository; a project Pono
 * launched gets it at once (137).
 */
export async function listenToRepository(
  deps: IncidentsDeps,
  actor: Actor,
  id: string,
): Promise<Date> {
  if (!deps.webhookSecret) throw new AppError('hooks.off', 503, 'Pono has no webhook secret here.');
  const p = await projectOf(deps, actor, id);
  const host = deps.adapters.codeHosts.find((h) => p.creds.some((x) => x.provider === h.id));
  const credential = p.creds.find((x) => x.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  if (!host.addEventHook)
    throw new AppError('incidents.unsupported', 409, 'This code host sends no events.');
  await host.addEventHook(
    credential,
    p.repository,
    `${deps.publicUrl}/hooks/code`,
    deps.webhookSecret,
  );
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ events_hook_at: Date }>(
      'UPDATE projects SET events_hook_at = now() WHERE id = $1 RETURNING events_hook_at',
      [id],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: id,
      action: 'incidents.hook_set',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { repository: p.repository },
    });
    return rows[0]!.events_hook_at;
  });
}

async function projectOf(deps: IncidentsDeps, actor: Actor, id: string) {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ repository: string; events_hook_at: Date | null }>(
      'SELECT repository, events_hook_at FROM projects WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
    return { ...rows[0], creds: await activeCredentials(client, deps.sealer) };
  });
}

/** `/v1/projects/:id/incidents`: whether the code host tells Pono, and the person's gesture to set it. */
export function incidentRoutes(deps: IncidentsDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/incidents', async (c) => {
      const p = await projectOf(deps, c.var.actor, c.req.param('id'));
      return c.json({
        hook: p.events_hook_at?.toISOString() ?? null,
        available: Boolean(deps.webhookSecret),
      });
    })
    .post('/projects/:id/incidents/hook', async (c) => {
      const actor = c.var.actor;
      if (actor.channel !== 'console')
        throw new AppError(
          'incidents.person_only',
          403,
          'A person sets the webhook, in the console.',
        );
      if (!deps.webhookSecret)
        throw new AppError('hooks.off', 503, 'Pono has no webhook secret here.');
      const at = await listenToRepository(deps, actor, c.req.param('id'));
      return c.json({ hook: at.toISOString() }, 201);
    });
}
