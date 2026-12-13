import { Hono } from 'hono';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { listLoops, type LoopView } from '../loops/index.js';
import type { ManifestDeps } from '../manifest/index.js';
import { getBrief } from './index.js';
import { BASE_NEEDS, currentNeed, needCatalog, type NeedDef } from './needs.js';

/**
 * The loops a project should run, read from its brief (131; generic since 133, D-138). Nothing is
 * listed here: each loop says which kind of tool it reads (its measure's source), each need says
 * which kind of tool answers it, so a need brings every loop that reads its kind — today's and any
 * a declared tool adds tomorrow. The base needs every project has (code host, hosting, errors)
 * always bring theirs. A need no loop reads comes back as uncovered, said plainly.
 */

export type Why = 'always' | string;

export function loopsForNeeds(
  needs: readonly string[],
  loops: readonly LoopView[],
  catalog: readonly NeedDef[],
): { loops: (LoopView & { why: Why })[]; uncovered: string[] } {
  const kindOf = (need: string) => catalog.find((n) => n.id === need)?.kind ?? null;
  const asked = [...new Set(needs.map(currentNeed))];
  const out: (LoopView & { why: Why })[] = [];
  const bring = (need: string, why: Why) => {
    const kind = kindOf(need);
    if (!kind) return;
    for (const l of loops)
      if (l.source === kind && !out.some((x) => x.id === l.id)) out.push({ ...l, why });
  };
  for (const need of BASE_NEEDS) bring(need, 'always');
  for (const need of asked)
    if (!(BASE_NEEDS as readonly string[]).includes(need)) bring(need, need);
  const uncovered = asked.filter((need) => {
    const kind = kindOf(need);
    return !kind || !loops.some((l) => l.source === kind);
  });
  return { loops: out, uncovered };
}

export interface BriefLoops {
  loops: (LoopView & { why: Why })[];
  uncovered: string[];
  /** The needs' names, for the console and the chat to say them. */
  names: Record<string, { fr: string; en: string } | string>;
}

export async function briefLoops(
  deps: ManifestDeps,
  actor: Actor,
  briefId: string,
): Promise<BriefLoops> {
  const brief = await getBrief(deps, actor, briefId);
  const [all, catalog] = await Promise.all([
    listLoops(deps, actor),
    withOrganization(deps.pool, actor.organizationId, needCatalog),
  ]);
  const found = loopsForNeeds(brief.needs, all, catalog);
  const names: BriefLoops['names'] = {};
  for (const need of [...found.uncovered, ...found.loops.map((l) => l.why)]) {
    if (need === 'always') continue;
    const def = catalog.find((n) => n.id === need);
    names[need] = def?.name ?? def?.label ?? need;
  }
  return { ...found, names };
}

export function briefLoopRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/needs', async (c) =>
      c.json({
        needs: await withOrganization(deps.pool, c.var.actor.organizationId, needCatalog),
      }),
    )
    .get('/briefs/:id/loops', async (c) =>
      c.json(await briefLoops(deps, c.var.actor, c.req.param('id'))),
    );
}
