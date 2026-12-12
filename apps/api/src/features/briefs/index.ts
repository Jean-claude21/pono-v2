import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import { BRIEF_PATH } from '../manifest/files.js';
import { proposeFile, type ManifestDeps } from '../manifest/index.js';

/**
 * Framing an idea (129, D-134): five questions at most, the same for every project, then a brief the
 * person reads, corrects and validates. A project is launched from a validated brief only; a brief
 * for a project already launched becomes a pull request on PRODUCT.md.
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

/** The services a project may need, deduced by the chat from the answers, shown to the person. */
export const NEEDS = ['payments', 'emails', 'visits', 'accounts', 'errors'] as const;
export type Need = (typeof NEEDS)[number];

const line = (max: number) => z.string().trim().min(1).max(max);

export const frameInput = z.strictObject({
  idea: line(2000),
  who: line(500),
  uses: z.array(line(200)).min(1).max(12),
  criteria: z.array(line(300)).max(12).default([]),
  needs: z.array(z.enum(NEEDS)).max(NEEDS.length).default([]),
  tone: z.string().trim().max(300).optional(),
  avoid: z.string().trim().max(500).optional(),
  lang: z.enum(['fr', 'en']).default('fr'),
  projectId: z.string().uuid().optional(),
});
export type FrameInput = z.input<typeof frameInput>;

/** The person's corrections: only the fields given change (no defaults, unlike a new frame). */
const edits = z
  .strictObject({
    idea: line(2000),
    who: line(500),
    uses: z.array(line(200)).min(1).max(12),
    criteria: z.array(line(300)).max(12),
    needs: z.array(z.enum(NEEDS)).max(NEEDS.length),
    tone: z.string().trim().max(300),
    avoid: z.string().trim().max(500),
  })
  .partial();

interface BriefRow {
  id: string;
  project_id: string | null;
  project_name: string | null;
  idea: string;
  who: string;
  uses: string[];
  criteria: string[];
  needs: Need[];
  tone: string | null;
  avoid: string | null;
  lang: 'fr' | 'en';
  status: 'draft' | 'validated' | 'dropped';
  validated_at: Date | null;
  created_at: Date;
}

export interface BriefView {
  id: string;
  projectId: string | null;
  projectName: string | null;
  idea: string;
  who: string;
  uses: string[];
  criteria: string[];
  needs: Need[];
  tone: string | null;
  avoid: string | null;
  lang: 'fr' | 'en';
  status: BriefRow['status'];
  validatedAt: string | null;
  createdAt: string;
}

const COLUMNS = `b.id, b.project_id, p.name AS project_name, b.idea, b.who, b.uses, b.criteria, b.needs,
  b.tone, b.avoid, b.lang, b.status, b.validated_at, b.created_at`;

const view = (r: BriefRow): BriefView => ({
  id: r.id,
  projectId: r.project_id,
  projectName: r.project_name,
  idea: r.idea,
  who: r.who,
  uses: r.uses,
  criteria: r.criteria,
  needs: r.needs,
  tone: r.tone,
  avoid: r.avoid,
  lang: r.lang,
  status: r.status,
  validatedAt: r.validated_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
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

const NEED_WORDS: Record<Need, Words> = {
  payments: { fr: 'Paiements', en: 'Payments' },
  emails: { fr: 'Emails', en: 'Emails' },
  visits: { fr: 'Mesure des visites', en: 'Visit analytics' },
  accounts: { fr: 'Comptes des utilisateurs', en: 'User accounts' },
  errors: { fr: 'Suivi des erreurs', en: 'Error tracking' },
};

const HEADINGS: Record<'fr' | 'en', Record<string, string>> = {
  fr: {
    idea: 'L’idée',
    who: 'Pour qui',
    uses: 'Ce qu’on doit pouvoir y faire',
    criteria: 'C’est réussi quand',
    needs: 'Services',
    tone: 'Ton et style',
    avoid: 'À éviter',
  },
  en: {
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
  b: Pick<BriefView, 'idea' | 'who' | 'uses' | 'criteria' | 'needs' | 'tone' | 'avoid' | 'lang'>,
  title: string | null,
): string {
  const h = HEADINGS[b.lang];
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  return [
    ...(title ? [`# ${title}`, ''] : []),
    `## ${h.idea}`,
    '',
    b.idea,
    '',
    `## ${h.who}`,
    '',
    b.who,
    '',
    `## ${h.uses}`,
    '',
    b.uses.map((u, i) => `${i + 1}. ${u}`).join('\n'),
    ...(b.criteria.length ? ['', `## ${h.criteria}`, '', list(b.criteria)] : []),
    ...(b.needs.length
      ? ['', `## ${h.needs}`, '', list(b.needs.map((n) => NEED_WORDS[n][b.lang]))]
      : []),
    ...(b.tone ? ['', `## ${h.tone}`, '', b.tone] : []),
    ...(b.avoid ? ['', `## ${h.avoid}`, '', b.avoid] : []),
    '',
  ].join('\n');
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

const personOnly = (actor: Actor) => {
  if (actor.channel !== 'console')
    throw new AppError(
      'brief.person_only',
      403,
      'Only the person validates or corrects a brief, in the console.',
    );
};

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
  personOnly(actor);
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

/** Validated by the person: launched from now on, or proposed on the project's PRODUCT.md. */
export async function validateBrief(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
): Promise<BriefView & { pullRequest: { url: string; number: number } | null }> {
  personOnly(actor);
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
  personOnly(actor);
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

/** For the launch (129): the validated brief's PRODUCT.md, refused while it is a draft. */
export async function briefForLaunch(
  deps: ManifestDeps,
  actor: Actor,
  id: string,
  name: string,
): Promise<{ markdown: string; brief: BriefView }> {
  const b = view(await withOrganization(deps.pool, actor.organizationId, (c) => row(c, id)));
  if (b.status !== 'validated')
    throw new AppError('brief.not_validated', 409, 'The person has not validated this brief yet.', {
      link: `${deps.publicUrl ?? ''}/briefs/${b.id}`,
    });
  if (b.projectId)
    throw new AppError('brief.used', 409, 'This brief already belongs to a project.', {
      projectId: b.projectId,
    });
  void name;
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
    .get('/briefs/:id', async (c) => c.json(await getBrief(deps, c.var.actor, c.req.param('id'))))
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
