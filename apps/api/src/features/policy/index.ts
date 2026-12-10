import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';

/**
 * The rules of the game (055, D-065), on three levels:
 *   1. Pono's base, in the code: never unticked (BASE).
 *   2. The operator's policy, from the Administration: for each criterion a value, locked or left to
 *      the client (« policy.<key> » in platform_settings).
 *   3. The client's own choice, on what the operator left open (org_settings.policy).
 * Every locked criterion stays visible, greyed, with its reason: nothing disappears.
 */

/** What no one turns off. Shown to the person with a lock and the reason. */
export const BASE = [
  'secrets_refused',
  'malicious_refused',
  'ai_never_validates',
  'clients_isolated',
] as const;

type Criterion =
  | { kind: 'boolean'; default: boolean }
  | { kind: 'number'; min: number; max: number; default: number }
  | { kind: 'choice'; options: readonly string[]; default: string };

/** The criteria the operator sets, and the client may set when they are left open. */
export const CRITERIA = {
  /** A known critical flaw refuses in Auto only, or in every mode. */
  critical_flaws: { kind: 'choice', options: ['auto_only', 'all_modes'], default: 'auto_only' },
  /** The time-boxed release without validation (« Sans validation ») may be used. */
  bypass_allowed: { kind: 'boolean', default: true },
  /** How many attempts the night routine makes on a task before handing it back. */
  max_attempts: { kind: 'number', min: 1, max: 5, default: 3 },
  /** The assistant may add tasks and signals from its other sources (Linear, Notion…). */
  external_sources: { kind: 'boolean', default: true },
  /** 104: green checks accept the task and propose its release; the release rule decides the rest. */
  auto_accept: { kind: 'boolean', default: false },
} as const satisfies Record<string, Criterion>;

export type CriterionKey = keyof typeof CRITERIA;
export type PolicyValue = string | number | boolean;

export interface PolicyEntry {
  key: CriterionKey;
  value: PolicyValue;
  /** Who decided the value in force. */
  source: 'pono' | 'operator' | 'client';
  /** The operator locked it: the client sees it, greyed, and cannot change it. */
  locked: boolean;
  criterion: Criterion;
}

export type Policy = Record<CriterionKey, PolicyEntry>;

const isKey = (k: string): k is CriterionKey => k in CRITERIA;

/** A value checked against its criterion; null when it does not fit. */
export function checkValue(key: CriterionKey, value: unknown): PolicyValue | null {
  const c: Criterion = CRITERIA[key];
  if (c.kind === 'boolean') return typeof value === 'boolean' ? value : null;
  if (c.kind === 'number')
    return typeof value === 'number' && Number.isInteger(value) && value >= c.min && value <= c.max
      ? value
      : null;
  return typeof value === 'string' && c.options.includes(value) ? value : null;
}

/** The operator's policy: { key: { value, locked } }, from platform settings. */
export async function operatorPolicy(
  pool: Pool | Client,
): Promise<Partial<Record<CriterionKey, { value: PolicyValue; locked: boolean }>>> {
  const { rows } = await pool.query<{ key: string; value: string }>(
    'SELECT key, value FROM platform_policy()',
  );
  const out: Partial<Record<CriterionKey, { value: PolicyValue; locked: boolean }>> = {};
  for (const r of rows) {
    const key = r.key.slice('policy.'.length);
    if (!isKey(key)) continue;
    try {
      const parsed = JSON.parse(r.value) as { value: unknown; locked: unknown };
      const value = checkValue(key, parsed.value);
      if (value !== null) out[key] = { value, locked: parsed.locked === true };
    } catch {
      // A value that does not read is ignored: Pono's default holds.
    }
  }
  return out;
}

/** The policy in force for the organization of this client connection. */
export async function policyOf(client: Client): Promise<Policy> {
  const operator = await operatorPolicy(client);
  const own =
    (await client.query<{ policy: Record<string, unknown> }>('SELECT policy FROM org_settings'))
      .rows[0]?.policy ?? {};
  const out = {} as Policy;
  for (const key of Object.keys(CRITERIA) as CriterionKey[]) {
    const criterion: Criterion = CRITERIA[key];
    const op = operator[key];
    const mine = op?.locked ? null : checkValue(key, own[key]);
    out[key] =
      mine !== null
        ? { key, value: mine, source: 'client', locked: false, criterion }
        : op
          ? { key, value: op.value, source: 'operator', locked: op.locked, criterion }
          : { key, value: criterion.default, source: 'pono', locked: false, criterion };
  }
  return out;
}

/** The person's general instructions (the first of the three levels). */
export async function generalInstructions(client: Client): Promise<string> {
  return (
    (await client.query<{ instructions: string }>('SELECT instructions FROM org_settings')).rows[0]
      ?.instructions ?? ''
  ).trim();
}

function consoleOnly(actor: Actor) {
  if (actor.channel !== 'console')
    throw new AppError('policy.console_only', 403, 'The person sets the rules, in the console.');
}

/** `/v1/policy` and `/v1/instructions`: the rules, as the person sees and sets them. */
export function policyRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/policy', async (c) => {
      const policy = await withOrganization(deps.pool, c.var.actor.organizationId, policyOf);
      return c.json({ base: BASE, criteria: Object.values(policy) });
    })
    .put('/policy/:key', async (c) => {
      const actor = c.var.actor;
      consoleOnly(actor);
      const key = c.req.param('key');
      if (!isKey(key)) throw new AppError('request.invalid', 400, 'No such criterion.');
      const body = (await c.req.json().catch(() => null)) as { value?: unknown } | null;
      // null goes back to the operator's value or Pono's.
      let value = body?.value === null ? null : checkValue(key, body?.value);
      if (body?.value !== null && value === null)
        throw new AppError('request.invalid', 400, 'This value does not fit the criterion.');
      return c.json(
        await withOrganization(deps.pool, actor.organizationId, async (client) => {
          const current = await policyOf(client);
          if (current[key].locked)
            throw new AppError('policy.locked', 403, 'Pono fixed this rule for your plan.');
          // Choosing the value that would hold anyway is no choice: it is forgotten, so the
          // console does not offer to go back to what is already there.
          const fallback = (await operatorPolicy(client))[key]?.value ?? CRITERIA[key].default;
          if (value === fallback) value = null;
          await client.query(
            `INSERT INTO org_settings (organization_id, policy) VALUES ($1, jsonb_strip_nulls(jsonb_build_object($2::text, $3::jsonb)))
             ON CONFLICT (organization_id) DO UPDATE
               SET policy = CASE WHEN $3::jsonb IS NULL OR $3::jsonb = 'null'::jsonb
                                 THEN org_settings.policy - $2::text
                                 ELSE org_settings.policy || jsonb_build_object($2::text, $3::jsonb) END,
                   updated_at = now()`,
            [actor.organizationId, key, JSON.stringify(value)],
          );
          await record(client, {
            organizationId: actor.organizationId,
            action: 'policy.set',
            actorPerson: actor.personId,
            channel: actor.channel,
            detail: { key, value },
          });
          const policy = await policyOf(client);
          return { base: BASE, criteria: Object.values(policy) };
        }),
      );
    })
    .get('/instructions', async (c) =>
      c.json({
        instructions: await withOrganization(
          deps.pool,
          c.var.actor.organizationId,
          generalInstructions,
        ),
      }),
    )
    .put('/instructions', async (c) => {
      const actor = c.var.actor;
      consoleOnly(actor);
      const body = z
        .object({ instructions: z.string().max(6000) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected instructions.');
      await withOrganization(deps.pool, actor.organizationId, async (client) => {
        await client.query(
          `INSERT INTO org_settings (organization_id, instructions) VALUES ($1, $2)
           ON CONFLICT (organization_id) DO UPDATE SET instructions = EXCLUDED.instructions, updated_at = now()`,
          [actor.organizationId, body.data.instructions],
        );
        await record(client, {
          organizationId: actor.organizationId,
          action: 'instructions.set',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { length: body.data.instructions.length },
        });
      });
      return c.body(null, 204);
    })
    .get('/projects/:id/instructions', async (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success)
        throw new AppError('request.invalid', 400, 'Expected a project.');
      const row = await withOrganization(deps.pool, c.var.actor.organizationId, async (client) => {
        const { rows } = await client.query<{ instructions: string }>(
          'SELECT instructions FROM projects WHERE id = $1',
          [id],
        );
        return rows[0];
      });
      if (!row) throw new AppError('project.not_found', 404, 'No such project.');
      return c.json({ instructions: row.instructions });
    })
    .put('/projects/:id/instructions', async (c) => {
      const actor = c.var.actor;
      consoleOnly(actor);
      const id = c.req.param('id');
      const body = z
        .object({ instructions: z.string().max(6000) })
        .safeParse(await c.req.json().catch(() => null));
      if (!z.uuid().safeParse(id).success || !body.success)
        throw new AppError('request.invalid', 400, 'Expected a project and instructions.');
      await withOrganization(deps.pool, actor.organizationId, async (client) => {
        const r = await client.query('UPDATE projects SET instructions = $2 WHERE id = $1', [
          id,
          body.data.instructions,
        ]);
        if (!r.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
        await record(client, {
          organizationId: actor.organizationId,
          projectId: id,
          action: 'instructions.set',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: { length: body.data.instructions.length, project: true },
        });
      });
      return c.body(null, 204);
    });
}

/** The operator's side, mounted under `/v1/admin`: each criterion's value and lock. */
export function adminPolicyRoutes(deps: { pool: Pool }): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/policy', async (c) => {
      const op = await operatorPolicy(deps.pool);
      return c.json({
        base: BASE,
        criteria: (Object.keys(CRITERIA) as CriterionKey[]).map((key) => ({
          key,
          criterion: CRITERIA[key],
          value: op[key]?.value ?? CRITERIA[key].default,
          locked: op[key]?.locked ?? false,
          set: Boolean(op[key]),
        })),
      });
    })
    .put('/policy/:key', async (c) => {
      const key = c.req.param('key');
      if (!isKey(key)) throw new AppError('request.invalid', 400, 'No such criterion.');
      const body = (await c.req.json().catch(() => null)) as {
        value?: unknown;
        locked?: unknown;
      } | null;
      const value = checkValue(key, body?.value);
      if (value === null || typeof body?.locked !== 'boolean')
        throw new AppError('request.invalid', 400, 'Expected a value that fits, and locked.');
      await deps.pool.query('SELECT admin_set_setting($1, $2, false)', [
        `policy.${key}`,
        JSON.stringify({ value, locked: body.locked }),
      ]);
      return c.body(null, 204);
    });
}
