import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import { BRIEF_PATH } from '../manifest/files.js';
import { proposeFile, type ManifestDeps } from '../manifest/index.js';
import { readProposed, tieToBrief, type PlanGaps, type ProposedPlan } from '../plan-build/index.js';
import { coverage, type Coverage } from './coverage.js';
import { currentNeed, needSlug, needWords } from './needs.js';

/**
 * Framing an idea (129, D-134; 132, D-137). The plan is built in the person's conversation with
 * their assistant: the assistant keeps a live draft here on every call (the brief, the phased plan,
 * the conversation it comes from), Pono answers what is covered and what is missing, never refuses
 * for it, and the person's word in the chat launches it. The console shows the same draft and lets
 * the person correct or validate it there too. A brief for a project already launched becomes a
 * pull request on PRODUCT.md.
 */

type Words = { fr: string; en: string };

/** The five questions. The chat asks only those the idea does not answer already. */
export const QUESTIONS: { field: string; ask: Words }[] = [
  { field: 'who', ask: { fr: 'Pour qui est-ce ?', en: 'Who is it for?' } },
  {
    field: 'uses',
    ask: {
      fr: 'Que doit-on pouvoir y faire ? Les choses principales, une par ligne.',
      en: 'What must people be able to do with it? The main things, one per line.',
    },
  },
  {
    field: 'criteria',
    ask: { fr: 'À quoi verra-t-on que c’est réussi ?', en: 'How will we see it works?' },
  },
  { field: 'tone', ask: { fr: 'Quel ton, quel style ?', en: 'What tone, what style?' } },
  { field: 'avoid', ask: { fr: 'Que faut-il éviter ?', en: 'What must be avoided?' } },
];

/**
 * What a project needs (133, D-138): a use of the tools catalogue (see needs.ts), never a list of
 * its own. A use Pono does not know is the person's own, kept as they named it.
 */
export type Need = string;
const need = z.string().trim().regex(needSlug).transform(currentNeed);

const line = (max: number) => z.string().trim().min(1).max(max);

export const frameInput = z.strictObject({
  idea: line(2000),
  who: line(500),
  uses: z.array(line(200)).min(1).max(12),
  criteria: z.array(line(300)).max(12).default([]),
  needs: z.array(need).max(20).default([]),
  tone: z.string().trim().max(300).optional(),
  avoid: z.string().trim().max(500).optional(),
  lang: z.enum(['fr', 'en']).default('fr'),
  projectId: z.string().uuid().optional(),
});
export type FrameInput = z.input<typeof frameInput>;

const lines = (max: number, each = 300) => z.array(line(each)).max(max);

/**
 * The live draft (132): everything is optional but the idea, since it grows with the conversation.
 * `plan` is the phased plan (130's shape, with outcome, features, exit criteria and tools per phase).
 */
export const draftInput = z.strictObject({
  idea: line(2000),
  problem: z.string().trim().max(2000).optional(),
  who: z.string().trim().max(500).optional(),
  uses: lines(20, 200).optional(),
  criteria: lines(12).optional(),
  needs: z.array(need).max(20).optional(),
  tone: z.string().trim().max(300).optional(),
  avoid: z.string().trim().max(500).optional(),
  never: lines(20).optional(),
  assumptions: lines(20).optional(),
  track: z.enum(['quick', 'complete']).optional(),
  plan: z.unknown().optional(),
  lang: z.enum(['fr', 'en']).default('fr'),
  projectId: z.string().uuid().optional(),
});
export type DraftInput = z.input<typeof draftInput>;

/** The person's corrections: only the fields given change (no defaults, unlike a new frame). */
const edits = z
  .strictObject({
    idea: line(2000),
    who: line(500),
    uses: z.array(line(200)).min(1).max(12),
    criteria: z.array(line(300)).max(12),
    needs: z.array(need).max(20),
    tone: z.string().trim().max(300),
    avoid: z.string().trim().max(500),
  })
  .partial();

interface BriefRow {
  id: string;
  project_id: string | null;
  project_name: string | null;
  idea: string;
  who: string | null;
  uses: string[];
  criteria: string[];
  needs: Need[];
  tone: string | null;
  avoid: string | null;
  lang: 'fr' | 'en';
  status: 'draft' | 'validated' | 'dropped';
  validated_at: Date | null;
  created_at: Date;
  problem: string | null;
  never: string[];
  assumptions: string[];
  track: 'quick' | 'complete' | null;
  plan: ProposedPlan | null;
  updated_at: Date;
}

export interface BriefView {
  id: string;
  projectId: string | null;
  projectName: string | null;
  idea: string;
  who: string | null;
  uses: string[];
  criteria: string[];
  needs: Need[];
  tone: string | null;
  avoid: string | null;
  lang: 'fr' | 'en';
  status: BriefRow['status'];
  validatedAt: string | null;
  createdAt: string;
  problem: string | null;
  never: string[];
  assumptions: string[];
  track: BriefRow['track'];
  plan: ProposedPlan | null;
  updatedAt: string;
}

const COLUMNS = `b.id, b.project_id, p.name AS project_name, b.idea, b.who, b.uses, b.criteria, b.needs,
  b.tone, b.avoid, b.lang, b.status, b.validated_at, b.created_at, b.problem, b.never,
  b.assumptions, b.track, b.plan, b.updated_at`;

const view = (r: BriefRow): BriefView => ({
  id: r.id,
  projectId: r.project_id,
  projectName: r.project_name,
  idea: r.idea,
  who: r.who,
  uses: r.uses,
  criteria: r.criteria,
  needs: [...new Set(r.needs.map(currentNeed))],
  tone: r.tone,
  avoid: r.avoid,
  lang: r.lang,
  status: r.status,
  validatedAt: r.validated_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
  problem: r.problem,
  never: r.never,
  assumptions: r.assumptions,
  track: r.track,
  plan: r.plan,
  updatedAt: r.updated_at.toISOString(),
});

async function row(client: Client, id: string): Promise<BriefRow> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AppError('brief.not_found', 404, 'No such brief.');
  const r = (
    await client.query<BriefRow>(
      `SELECT ${COLUMNS} FROM briefs b LEFT JOIN projects p ON p.id = b.project_id WHERE b.id = $1`,
      [id],
    )
  ).rows[0];
  if (!r) throw new AppError('brief.not_found', 404, 'No such brief.');
  return r;
}

const HEADINGS: Record<'fr' | 'en', Record<string, string>> = {
  fr: {
    problem: 'Le problème',
    never: 'Ce qu’on ne fera pas',
    assumptions: 'Suppositions à confirmer',
    idea: 'L’idée',
    who: 'Pour qui',
    uses: 'Ce qu’on doit pouvoir y faire',
    criteria: 'C’est réussi quand',
    needs: 'Services',
    tone: 'Ton et style',
    avoid: 'À éviter',
  },
  en: {
    problem: 'The problem',
    never: 'What we will not build',
    assumptions: 'Assumptions to confirm',
    idea: 'The idea',
    who: 'Who it is for',
    uses: 'What people must be able to do',
    criteria: 'It works when',
    needs: 'Services',
    tone: 'Tone and style',
    avoid: 'What to avoid',
  },
};

/** The brief as PRODUCT.md: the file the agents and the design skills read (title null: the launch adds it). */
export function briefMarkdown(
  b: Pick<BriefView, 'idea' | 'who' | 'uses' | 'criteria' | 'needs' | 'tone' | 'avoid' | 'lang'> &
    Partial<Pick<BriefView, 'problem' | 'never' | 'assumptions'>>,
  title: string | null,
): string {
  const h = HEADINGS[b.lang];
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  return [
    ...(title ? [`# ${title}`, ''] : []),
    `## ${h.idea}`,
    '',
    b.idea,
    ...(b.problem ? ['', `## ${h.problem}`, '', b.problem] : []),
    ...(b.who ? ['', `## ${h.who}`, '', b.who] : []),
    ...(b.uses.length
      ? ['', `## ${h.uses}`, '', b.uses.map((u, i) => `${i + 1}. ${u}`).join('\n')]
      : []),
    ...(b.criteria.length ? ['', `## ${h.criteria}`, '', list(b.criteria)] : []),
    ...(b.needs.length
      ? ['', `## ${h.needs}`, '', list(b.needs.map((n) => needWords(n, b.lang)))]
      : []),
    ...(b.tone ? ['', `## ${h.tone}`, '', b.tone] : []),
    ...(b.avoid ? ['', `## ${h.avoid}`, '', b.avoid] : []),
    ...(b.never?.length ? ['', `## ${h.never}`, '', list(b.never)] : []),
    ...(b.assumptions?.length ? ['', `## ${h.assumptions}`, '', list(b.assumptions)] : []),
    '',
  ].join('\n');
}

export interface SavedDraft {
  brief: BriefView;
  /** The conversation kept with the draft (132): another chat takes it up from here (134). */
  conversation: string | null;
  link: string;
  coverage: Coverage;
  gaps: PlanGaps | null;
}

/** What the draft covers, its plan read against its own uses. */
export function draftCoverage(b: BriefView): { coverage: Coverage; gaps: PlanGaps | null } {
  const gaps = b.plan ? tieToBrief(b.plan, b.uses).gaps : null;
  return { coverage: coverage(b, gaps), gaps };
}

/**
 * The live draft (132): created on the first call, updated on every later one with briefId (only
 * the fields given change). The conversation it comes from is kept with it, so another chat or
 * another assistant can take it up again.
 */
export async function saveDraft(
  deps: ManifestDeps,
  actor: Actor,
  input: { briefId?: string; draft?: unknown; conversation?: string },
): Promise<SavedDraft> {
  const parsed = input.draft === undefined ? null : draftInput.safeParse(input.draft);
  if (parsed && !parsed.success)
    throw new AppError('request.invalid', 400, 'The draft does not read.', {
      problems: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  const d = parsed?.data;
  const plan = d?.plan === undefined ? undefined : readProposed(d.plan);
  const conversation = input.conversation?.slice(-40000);
  const b = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    if (d?.projectId) {
      const p = await client.query('SELECT 1 FROM projects WHERE id = $1', [d.projectId]);
      if (!p.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    }
    const json = (x: unknown) => (x === undefined ? null : JSON.stringify(x));
    if (input.briefId) {
      draftOnly(await row(client, input.briefId));
      if (d || conversation !== undefined)
        await client.query(
          `UPDATE briefs SET idea = COALESCE($2, idea), problem = COALESCE($3, problem),
             who = COALESCE($4, who), uses = COALESCE($5::jsonb, uses),
             criteria = COALESCE($6::jsonb, criteria), needs = COALESCE($7::jsonb, needs),
             tone = COALESCE($8, tone), avoid = COALESCE($9, avoid),
             never = COALESCE($10::jsonb, never), assumptions = COALESCE($11::jsonb, assumptions),
             track = COALESCE($12, track), plan = COALESCE($13::jsonb, plan),
             conversation = COALESCE($14, conversation), updated_at = now()
           WHERE id = $1`,
          [
            input.briefId,
            d?.idea ?? null,
            d?.problem || null,
            d?.who || null,
            json(d?.uses),
            json(d?.criteria),
            json(d?.needs && [...new Set(d.needs)]),
            d?.tone || null,
            d?.avoid || null,
            json(d?.never),
            json(d?.assumptions),
            d?.track ?? null,
            json(plan),
            conversation ?? null,
          ],
        );
      return row(client, input.briefId);
    }
    if (!d) throw new AppError('request.invalid', 400, 'Expected a draft, or the briefId of one.');
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO briefs (organization_id, project_id, idea, problem, who, uses, criteria, needs,
         tone, avoid, never, assumptions, track, plan, conversation, lang, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        actor.organizationId,
        d.projectId ?? null,
        d.idea,
        d.problem || null,
        d.who || null,
        JSON.stringify(d.uses ?? []),
        JSON.stringify(d.criteria ?? []),
        JSON.stringify([...new Set(d.needs ?? [])]),
        d.tone || null,
        d.avoid || null,
        JSON.stringify(d.never ?? []),
        JSON.stringify(d.assumptions ?? []),
        d.track ?? null,
        json(plan),
        conversation ?? null,
        d.lang,
        actor.personId,
      ],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: d.projectId ?? null,
      action: 'brief.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { brief: rows[0]!.id },
    });
    return row(client, rows[0]!.id);
  });
  const v = view(b);
  const kept = await withOrganization(deps.pool, actor.organizationId, (c) =>
    c.query<{ conversation: string | null }>('SELECT conversation FROM briefs WHERE id = $1', [
      v.id,
    ]),
  );
  return {
    brief: v,
    conversation: kept.rows[0]?.conversation ?? null,
    link: `${deps.publicUrl ?? ''}/briefs/${v.id}`,
    ...draftCoverage(v),
  };
}

/** A brief proposed by the chat (or the person): a draft until the person validates it. */
export async function proposeBrief(
  deps: ManifestDeps,
  actor: Actor,
  raw: FrameInput,
): Promise<BriefView & { link: string; questions: typeof QUESTIONS }> {
  const input = frameInput.parse(raw);
  const b = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    if (input.projectId) {
      const p = await client.query('SELECT 1 FROM projects WHERE id = $1', [input.projectId]);
      if (!p.rowCount) throw new AppError('project.not_found', 404, 'No such project.');
    }
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO briefs (organization_id, project_id, idea, who, uses, criteria, needs, tone, avoid, lang, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        actor.organizationId,
        input.projectId ?? null,
        input.idea,
        input.who,
        JSON.stringify(input.uses),
        JSON.stringify(input.criteria),
        JSON.stringify([...new Set(input.needs)]),
        input.tone || null,
        input.avoid || null,
        input.lang,
        actor.personId,
      ],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: input.projectId ?? null,
      action: 'brief.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { brief: rows[0]!.id },
    });
    return row(client, rows[0]!.id);
  });
  return { ...view(b), link: `${deps.publicUrl ?? ''}/briefs/${b.id}`, questions: QUESTIONS };
}

export async function getBrief(deps: ManifestDeps, actor: Actor, id: string): Promise<BriefView> {
  return view(await withOrganization(deps.pool, actor.organizationId, (c) => row(c, id)));
}

/** The briefs that wait for the person (129): for À décider. */
export async function draftBriefs(client: Client): Promise<BriefView[]> {
  const { rows } = await client.query<BriefRow>(
    `SELECT ${COLUMNS} FROM briefs b LEFT JOIN projects p ON p.id = b.project_id
     WHERE b.status = 'draft' ORDER BY b.created_at`,
  );
  return rows.map(view);
}

const draftOnly = (b: BriefRow) => {
  if (b.status !== 'draft')
    throw new AppError('brief.closed', 409, 'This brief is no longer a draft.');
};

/** The person's corrections, before validating. */
export async function correctBrief(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
  raw: unknown,
): Promise<BriefView> {
  const parsed = edits.safeParse(raw);
  if (!parsed.success) throw new AppError('request.invalid', 400, 'Expected the brief fields.');
  const e = parsed.data;
  return view(
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      draftOnly(await row(client, id));
      await client.query(
        `UPDATE briefs SET idea = COALESCE($2, idea), who = COALESCE($3, who),
           uses = COALESCE($4::jsonb, uses), criteria = COALESCE($5::jsonb, criteria),
           needs = COALESCE($6::jsonb, needs),
           tone = CASE WHEN $7::boolean THEN $8 ELSE tone END,
           avoid = CASE WHEN $9::boolean THEN $10 ELSE avoid END
         WHERE id = $1`,
        [
          id,
          e.idea ?? null,
          e.who ?? null,
          e.uses ? JSON.stringify(e.uses) : null,
          e.criteria ? JSON.stringify(e.criteria) : null,
          e.needs ? JSON.stringify([...new Set(e.needs)]) : null,
          e.tone !== undefined,
          e.tone || null,
          e.avoid !== undefined,
          e.avoid || null,
        ],
      );
      return row(client, id);
    }),
  );
}

/**
 * Validated on the person's word, in the console or relayed by their assistant (132): launched from
 * now on, or proposed on the project's PRODUCT.md.
 */
export async function validateBrief(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
): Promise<BriefView & { pullRequest: { url: string; number: number } | null }> {
  const b = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const r = await row(client, id);
    draftOnly(r);
    await client.query(
      "UPDATE briefs SET status = 'validated', validated_at = now() WHERE id = $1",
      [id],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId: r.project_id,
      action: 'brief.validated',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { brief: id },
    });
    return row(client, id);
  });
  const pullRequest = b.project_id
    ? await proposeFile(deps, actor, b.project_id, {
        path: BRIEF_PATH,
        content: briefMarkdown(view(b), b.project_name ?? 'Project'),
      })
    : null;
  return { ...view(b), pullRequest };
}

export async function dropBrief(deps: ManifestDeps, actor: Actor, id: string): Promise<BriefView> {
  return view(
    await withOrganization(deps.pool, actor.organizationId, async (client) => {
      draftOnly(await row(client, id));
      await client.query("UPDATE briefs SET status = 'dropped' WHERE id = $1", [id]);
      await record(client, {
        organizationId: actor.organizationId,
        projectId: null,
        action: 'brief.dropped',
        actorPerson: actor.personId,
        channel: actor.channel,
        detail: { brief: id },
      });
      return row(client, id);
    }),
  );
}

/**
 * For the launch (129, 132): the brief's PRODUCT.md. A draft is validated here: the chat launches on
 * the person's word, which is their validation.
 */
export async function briefForLaunch(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
): Promise<{ markdown: string; brief: BriefView }> {
  let b = view(await withOrganization(deps.pool, actor.organizationId, (c) => row(c, id)));
  if (b.projectId)
    throw new AppError('brief.used', 409, 'This brief already belongs to a project.', {
      projectId: b.projectId,
    });
  if (b.status === 'dropped')
    throw new AppError('brief.closed', 409, 'This brief was let go.', {
      link: `${deps.publicUrl ?? ''}/briefs/${b.id}`,
    });
  if (b.status === 'draft') b = await validateBrief(deps, actor, id);
  return { markdown: briefMarkdown(b, null), brief: b };
}

/** Ties a validated brief to the project launched from it. */
export async function attachBrief(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
  projectId: string,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, (c) =>
    c.query('UPDATE briefs SET project_id = $2 WHERE id = $1 AND project_id IS NULL', [
      id,
      projectId,
    ]),
  );
}

export function briefRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/briefs/:id', async (c) => {
      const b = await getBrief(deps, c.var.actor, c.req.param('id'));
      // 132: what the draft still lacks, said in the console as in the chat; nothing waits on it.
      return c.json({ ...b, coverage: draftCoverage(b).coverage });
    })
    .patch('/briefs/:id', async (c) =>
      c.json(
        await correctBrief(
          deps,
          c.var.actor,
          c.req.param('id'),
          await c.req.json().catch(() => null),
        ),
      ),
    )
    .post('/briefs/:id/validate', async (c) =>
      c.json(await validateBrief(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/briefs/:id/drop', async (c) =>
      c.json(await dropBrief(deps, c.var.actor, c.req.param('id'))),
    );
}
