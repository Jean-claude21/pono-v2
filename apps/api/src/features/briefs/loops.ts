import { Hono } from 'hono';
import type { Actor, AppEnv } from '../../platform/context.js';
import { listLoops, type LoopView } from '../loops/index.js';
import type { ManifestDeps } from '../manifest/index.js';
import { getBrief, type Need } from './index.js';

/**
 * 131: the catalogue loops a project should run, read from its brief. Every project watches its
 * errors, its site, its deploys, its checks and its releases; payments and visits add their own.
 * Emails and accounts have no catalogue loop yet: they come back as `uncovered`, said plainly.
 */
export const ALWAYS = ['error', 'site_down', 'deploy_failed', 'ci_failed', 'post_release'] as const;
export const BY_NEED: Record<Need, readonly string[]> = {
  payments: ['no_sales', 'sales_drop'],
  visits: ['visits_drop', 'visits_week'],
  errors: [],
  emails: [],
  accounts: [],
};

export type Why = 'always' | Need;

/** The loops a brief asks for, in order, each with why: always, or the need that brings it. */
export function loopsForNeeds(needs: readonly Need[]): { id: string; why: Why }[] {
  const out: { id: string; why: Why }[] = ALWAYS.map((id) => ({ id, why: 'always' as const }));
  for (const need of needs)
    for (const id of BY_NEED[need]) if (!out.some((l) => l.id === id)) out.push({ id, why: need });
  return out;
}

/** Needs no loop of the catalogue watches (errors are watched by `error`, always on). */
export const uncoveredNeeds = (needs: readonly Need[]): Need[] =>
  needs.filter((n) => n !== 'errors' && BY_NEED[n].length === 0);

export interface BriefLoops {
  loops: (LoopView & { why: Why })[];
  uncovered: Need[];
}

export async function briefLoops(
  deps: ManifestDeps,
  actor: Actor,
  briefId: string,
): Promise<BriefLoops> {
  const brief = await getBrief(deps, actor, briefId);
  const all = await listLoops(deps, actor);
  const loops = loopsForNeeds(brief.needs).flatMap(({ id, why }) => {
    const l = all.find((x) => x.id === id);
    return l ? [{ ...l, why }] : [];
  });
  return { loops, uncovered: uncoveredNeeds(brief.needs) };
}

export function briefLoopRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/briefs/:id/loops', async (c) =>
    c.json(await briefLoops(deps, c.var.actor, c.req.param('id'))),
  );
}
