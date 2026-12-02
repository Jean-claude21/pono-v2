import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * Activatable tools (052, D-063). Each service the person connected is a capability they set
 * themselves: « guide » (the AI may read it to orient its work) and « signal » (a change in it raises
 * a signal), with their own instructions on how to handle what comes back. A project may differ from
 * the account. Only the person changes them, in the console; the AI reads them and obeys.
 */

export interface Capability {
  provider: string;
  kind: string;
  guide: boolean;
  signal: boolean;
  instructions: string;
  /** True when this project says otherwise than the account. */
  overridden: boolean;
  /** This project's own choices; null follows the account. */
  own: { guide: boolean | null; signal: boolean | null; instructions: string | null };
  /** What the account says, whatever this project chose. */
  account: { guide: boolean; signal: boolean };
}

export const usesInput = z.object({
  guide: z.boolean().optional(),
  signal: z.boolean().optional(),
  instructions: z.string().max(4000).optional(),
});

export const projectUsesInput = z.object({
  guide: z.boolean().nullable().optional(),
  signal: z.boolean().nullable().optional(),
  instructions: z.string().max(4000).nullable().optional(),
});

/** The capabilities in force: the account's, with this project's choices over them. */
export async function capabilitiesOf(
  client: Client,
  projectId: string | null,
): Promise<Capability[]> {
  const { rows } = await client.query<{
    provider: string;
    kind: string;
    guide: boolean;
    signal: boolean;
    instructions: string;
    p_guide: boolean | null;
    p_signal: boolean | null;
    p_instructions: string | null;
  }>(
    `SELECT c.provider, c.kind, c.guide, c.signal, c.instructions,
            pc.guide AS p_guide, pc.signal AS p_signal, pc.instructions AS p_instructions
       FROM connections c
       LEFT JOIN project_capabilities pc ON pc.provider = c.provider AND pc.project_id = $1
      WHERE c.status = 'active' AND c.kind <> 'code_host'
      ORDER BY c.kind, c.provider`,
    [projectId],
  );
  return rows.map((r) => ({
    provider: r.provider,
    kind: r.kind,
    guide: r.p_guide ?? r.guide,
    signal: r.p_signal ?? r.signal,
    instructions: (r.p_instructions ?? r.instructions).trim(),
    overridden: r.p_guide !== null || r.p_signal !== null || r.p_instructions !== null,
    own: { guide: r.p_guide, signal: r.p_signal, instructions: r.p_instructions },
    account: { guide: r.guide, signal: r.signal },
  }));
}

/** Whether the AI may read this provider for this project (« guide »). */
export async function mayGuide(client: Client, projectId: string, provider: string) {
  const caps = await capabilitiesOf(client, projectId);
  const cap = caps.find((c) => c.provider === provider || c.provider.startsWith(`${provider}-`));
  return cap ? cap.guide : true;
}

/**
 * The person's instructions as one skill the AI reads at the start of a session and with every
 * task: what it may use, what raises a signal, and how to handle each return, in their own words.
 */
export function ownerSkill(
  caps: Pick<Capability, 'provider' | 'kind' | 'guide' | 'signal' | 'instructions'>[],
  levels: { general?: string; project?: string } = {},
): string {
  const lines = [
    "# The person's instructions",
    '',
    'Pono gives you these with every project. They come from the person: follow them before your own habits. The general ones hold everywhere; the project ones make them precise; each service then says how to handle what comes back from it.',
    '',
  ];
  if (levels.general?.trim()) lines.push('## In general', '', levels.general.trim(), '');
  if (levels.project?.trim()) lines.push('## For this project', '', levels.project.trim(), '');
  lines.push('## Each service', '');
  if (!caps.length) lines.push('No service is connected besides the code host.');
  for (const c of caps) {
    lines.push(`### ${c.provider} (${c.kind})`);
    lines.push(
      c.guide
        ? '- Guide: you may read it to orient your work.'
        : '- Guide: off. Do not read it, even when it would help.',
    );
    lines.push(
      c.signal
        ? '- Signal: a change in it raises a signal the person sees; treat it as asked below.'
        : '- Signal: off.',
    );
    if (c.instructions) lines.push('- How the person wants it handled:', '', c.instructions, '');
    else lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}

function consoleOnly(actor: Actor) {
  if (actor.channel !== 'console')
    throw new AppError(
      'capability.console_only',
      403,
      'The person sets what Pono may use, in the console.',
    );
}

/** The account's choice for one connected service (console only), journaled. */
export async function setConnectionUses(
  pool: Pool,
  actor: Actor,
  connectionId: string,
  input: z.infer<typeof usesInput>,
) {
  consoleOnly(actor);
  if (!z.uuid().safeParse(connectionId).success)
    throw new AppError('connection.not_found', 404, 'No such connection.');
  return withOrganization(pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ provider: string }>(
      `UPDATE connections SET guide = COALESCE($2, guide), signal = COALESCE($3, signal),
              instructions = COALESCE($4, instructions)
        WHERE id = $1 AND status = 'active' RETURNING provider`,
      [connectionId, input.guide ?? null, input.signal ?? null, input.instructions ?? null],
    );
    if (!rows[0]) throw new AppError('connection.not_found', 404, 'No such connection.');
    await record(client, {
      organizationId: actor.organizationId,
      action: 'capability.set',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: {
        provider: rows[0].provider,
        guide: input.guide ?? null,
        signal: input.signal ?? null,
        instructions: input.instructions === undefined ? null : input.instructions.length,
      },
    });
    return { provider: rows[0].provider };
  });
}

/** This project's choice for one service (console only); null fields follow the account. */
export async function setProjectUses(
  pool: Pool,
  actor: Actor,
  projectId: string,
  provider: string,
  input: z.infer<typeof projectUsesInput>,
) {
  consoleOnly(actor);
  if (!z.uuid().safeParse(projectId).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  return withOrganization(pool, actor.organizationId, async (client) => {
    const exists = await client.query('SELECT 1 FROM projects WHERE id = $1', [projectId]);
    if (!exists.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    // A field not sent keeps its value; null goes back to the account.
    const current = (
      await client.query<{
        guide: boolean | null;
        signal: boolean | null;
        instructions: string | null;
      }>(
        'SELECT guide, signal, instructions FROM project_capabilities WHERE project_id = $1 AND provider = $2',
        [projectId, provider],
      )
    ).rows[0] ?? { guide: null, signal: null, instructions: null };
    const next = {
      guide: input.guide === undefined ? current.guide : input.guide,
      signal: input.signal === undefined ? current.signal : input.signal,
      instructions: input.instructions === undefined ? current.instructions : input.instructions,
    };
    const allNull = next.guide === null && next.signal === null && next.instructions === null;
    if (allNull)
      await client.query(
        'DELETE FROM project_capabilities WHERE project_id = $1 AND provider = $2',
        [projectId, provider],
      );
    else
      await client.query(
        `INSERT INTO project_capabilities (organization_id, project_id, provider, guide, signal, instructions)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (project_id, provider) DO UPDATE
           SET guide = EXCLUDED.guide, signal = EXCLUDED.signal,
               instructions = EXCLUDED.instructions, updated_at = now()`,
        [actor.organizationId, projectId, provider, next.guide, next.signal, next.instructions],
      );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'capability.set',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { provider, project: true, cleared: allNull },
    });
    return capabilitiesOf(client, projectId);
  });
}

/** `/v1/connections/:id/uses` and `/v1/projects/:id/capabilities`. */
export function capabilityRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .put('/connections/:id/uses', async (c) => {
      const body = usesInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError('request.invalid', 400, 'Expected guide, signal or instructions.');
      return c.json(await setConnectionUses(deps.pool, c.var.actor, c.req.param('id'), body.data));
    })
    .get('/projects/:id/capabilities', async (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success)
        throw new AppError('project.not_found', 404, 'No such project.');
      const caps = await withOrganization(deps.pool, c.var.actor.organizationId, (client) =>
        capabilitiesOf(client, id),
      );
      return c.json({ capabilities: caps });
    })
    .put('/projects/:id/capabilities/:provider', async (c) => {
      const body = projectUsesInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError('request.invalid', 400, 'Expected guide, signal or instructions.');
      const caps = await setProjectUses(
        deps.pool,
        c.var.actor,
        c.req.param('id'),
        c.req.param('provider').slice(0, 64),
        body.data,
      );
      return c.json({ capabilities: caps });
    });
}
