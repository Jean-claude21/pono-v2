import { Hono } from 'hono';
import { goalsOf } from '../goals/index.js';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { zip } from '../../platform/zip.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps } from '../projects/application.js';
import { modeInForce, verifyLive, type ReleaseMode } from '../releases/index.js';
import { releaseServer, type ServersDeps } from '../servers/index.js';
import { loopSettings, loopsOf, type LoopLevel } from '../loops/index.js';
import { toolSlug, toolsFor } from '../tools/index.js';
import { measuresOf, type Loop } from '../loops/definitions.js';
import { measureOf } from '../measures/catalog.js';

/**
 * The path of a project, as the person sees it (036, the validated schema): their AI, the project's
 * sandbox, their code, the release rule, their hosting and their database, each with its state now.
 * And the handover: the sheet a freelancer gives their client, its export, the repository handed
 * over, and the project taken out of Pono, which never keeps the code (MANDAT, limit 1).
 */

export type HandoverDeps = ProjectsDeps & ServersDeps;

type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';

export interface PathStep {
  id: 'ai' | 'sandbox' | 'code' | 'rule' | 'hosting' | 'database';
  tone: Tone;
  /** The service chosen for this project, when there is one (never the server provider's name). */
  service: string | null;
  /** A stable code the console translates; facts it shows as they are. */
  state: string;
  facts: Record<string, string | number | boolean | null>;
}

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
  default_branch: string;
  hosting_provider: string | null;
  hosting_status: string;
  database_provider: string | null;
  database_status: string;
  production_url: string | null;
  link_status: string;
  release_mode: ReleaseMode;
  release_mode_until: Date | null;
  production_protection: string;
}

async function projectRow(deps: HandoverDeps, actor: Actor, id: string): Promise<ProjectRow> {
  if (!z.uuid().safeParse(id).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  const row = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client
      .query<ProjectRow>(
        `SELECT id, name, repository, default_branch, hosting_provider, hosting_status,
           database_provider, database_status, production_url, link_status, release_mode,
           release_mode_until, production_protection
         FROM projects WHERE id = $1`,
        [id],
      )
      .then((r) => r.rows[0]),
  );
  if (!row) throw new AppError('project.not_found', 404, 'No such project.');
  return row;
}

/** What the plan shows beside the path (110): the coding agent, the project's tools, its loops. */
export interface PlanExtras {
  /** The coding agents signed in once for every project (100), first the one tasks use. */
  codingAgents: { agent: string; method: string | null }[];
  /**
   * The project's tools other than its hosting and database (128): those in force, and those its
   * loops really read, each linked or not, with the loops it feeds. `provider` is null when a loop
   * reads a kind of tool the person has not linked yet.
   */
  tools: PlanTool[];
  /** The account's loops that watch this project: how many, at which level, how many signals open. */
  loops: {
    count: number;
    levels: Record<LoopLevel, number>;
    open: number;
    /** 128: each loop by name, with its level. */
    list: { id: string; name: { fr: string; en: string }; level: LoopLevel }[];
  };
  /** 126: the project's goals, each with its progress and whether it keeps pace. */
  goals: {
    measure: string;
    target: number;
    dueOn: string;
    progress: number | null;
    status: string;
  }[];
}

export interface PlanTool {
  usage: string;
  label: string | null;
  provider: string | null;
  linked: boolean;
  feeds: { id: string; name: { fr: string; en: string } }[];
}

/**
 * Where each loop reads (128): for every measure it reads, the tool that brings it (a declared
 * tool), else the person's linked tools of that kind, else the kind alone. Pono's own records
 * need no tool.
 */
const PATH_KINDS = new Set(['pono', 'hosting', 'database']);

export function loopReads(
  loops: readonly Loop[],
  linked: readonly { provider: string; kind: string }[],
): { kind: string; provider: string | null; loop: Loop }[] {
  const out: { kind: string; provider: string | null; loop: Loop }[] = [];
  for (const loop of loops) {
    const defs = measuresOf(loop.condition, loop.measure).flatMap((id) => {
      const def = measureOf(id);
      return def ? [def] : [];
    });
    const sources = defs.length
      ? defs.map((d) => ({ kind: d.source, provider: d.provider ?? null }))
      : [{ kind: loop.source, provider: null }];
    for (const src of sources) {
      // Pono's own records need no tool; the hosting and the base are steps of the path already.
      if (PATH_KINDS.has(src.kind)) continue;
      const providers = src.provider
        ? [src.provider]
        : linked.filter((c) => c.kind === src.kind).map((c) => c.provider);
      if (providers.length === 0) out.push({ kind: src.kind, provider: null, loop });
      for (const provider of providers) out.push({ kind: src.kind, provider, loop });
    }
  }
  return out;
}

/** The plan's tools (128): those in force, then those the loops read, each with what it feeds. */
export function planTools(
  inForce: readonly Omit<PlanTool, 'feeds'>[],
  reads: ReturnType<typeof loopReads>,
  linkedSlugs: ReadonlySet<string>,
): PlanTool[] {
  const key = (provider: string | null, kind: string) =>
    provider ? toolSlug(provider) : `kind:${kind}`;
  const tools = new Map<string, PlanTool>();
  for (const t of inForce) tools.set(key(t.provider, t.usage), { ...t, feeds: [] });
  for (const r of reads) {
    const k = key(r.provider, r.kind);
    const tool =
      tools.get(k) ??
      tools
        .set(k, {
          usage: r.kind,
          label: null,
          provider: r.provider,
          linked: r.provider !== null && linkedSlugs.has(toolSlug(r.provider)),
          feeds: [],
        })
        .get(k)!;
    if (!tool.feeds.some((f) => f.id === r.loop.id))
      tool.feeds.push({ id: r.loop.id, name: r.loop.name });
  }
  return [...tools.values()];
}

/** The six steps of the path, with their state now (one read of the database, one of the hosting). */
export async function projectPath(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
): Promise<{ steps: PathStep[]; canRollBack: boolean; verdict: string } & PlanExtras> {
  const p = await projectRow(deps, actor, projectId);
  const { canRollBack } = await verifyLive(deps, actor, projectId).catch(() => ({
    canRollBack: false,
  }));
  const facts = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const agent = (
      await client.query<{ name: string; last_used_at: Date | null }>(
        `SELECT name, last_used_at FROM agent_tokens
         WHERE revoked_at IS NULL ORDER BY last_used_at DESC NULLS LAST LIMIT 1`,
      )
    ).rows[0];
    const lastAgentAt = (
      await client.query<{ at: Date }>(
        "SELECT max(created_at) AS at FROM journal WHERE project_id = $1 AND channel = 'mcp'",
        [projectId],
      )
    ).rows[0]?.at;
    const server = (
      await client.query<{ status: string; budget_micros: string | null }>(
        `SELECT status, budget_micros FROM project_servers
         WHERE project_id = $1 AND status <> 'released' ORDER BY created_at DESC LIMIT 1`,
        [projectId],
      )
    ).rows[0];
    const release = (
      await client.query<{
        number: number;
        status: string;
        verdict: string;
        live: string | null;
        summary: string | null;
        title: string;
      }>(
        `SELECT number, status, verdict, live, summary, title FROM releases
         WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [projectId],
      )
    ).rows[0];
    const production = (
      await client.query<{ status: string; created_at: Date }>(
        `SELECT status, created_at FROM deployments
         WHERE project_id = $1 AND environment = 'production' ORDER BY created_at DESC LIMIT 1`,
        [projectId],
      )
    ).rows[0];
    // Whether a database account is connected at all (050): the path then says « connect one ».
    const databaseConnected = (
      await client.query<{ yes: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM connections WHERE kind = 'database' AND status = 'active') AS yes",
      )
    ).rows[0]!.yes;
    // 110: what the plan draws beside the path.
    const codingAgents = (
      await client.query<{ agent: string; method: string | null }>(
        // 111: the agent this project's tasks go to comes first (exception, default, then order).
        `SELECT a.agent, a.method FROM agent_accounts a
         ORDER BY (a.agent = (SELECT coding_agent FROM projects WHERE id = $1)) IS TRUE DESC,
                  a.is_default DESC, (a.agent = 'claude-code') DESC, a.agent`,
        [projectId],
      )
    ).rows;
    const linkedSlugs = new Set(
      [
        ...(
          await client.query<{ provider: string }>(
            "SELECT provider FROM connections WHERE status = 'active'",
          )
        ).rows.map((c) => c.provider),
        ...(
          await client.query<{ name: string }>(
            "SELECT name FROM outside_servers WHERE status = 'active'",
          )
        ).rows.map((o) => o.name),
      ].map(toolSlug),
    );
    const inForce = (await toolsFor(client, projectId))
      .filter((t) => t.usage !== 'deploys' && t.usage !== 'database')
      .map((t) => ({
        usage: t.usage,
        label: t.label ?? null,
        provider: t.provider,
        linked: t.source === 'connection' || linkedSlugs.has(toolSlug(t.provider)),
      }));
    const linkedTools = (
      await client.query<{ provider: string; kind: string }>(
        "SELECT provider, kind FROM connections WHERE status = 'active'",
      )
    ).rows;
    const settings = await loopSettings(client);
    const levels: Record<LoopLevel, number> = {
      observe: 0,
      propose: 0,
      act_window: 0,
      act_alone: 0,
    };
    // 121: the paths the person wrote count where they watch (all projects, or this one).
    const watching = (await loopsOf(client)).filter(
      (l) => !l.projects || l.projects.includes(projectId),
    );
    for (const l of watching) levels[settings.get(l.id)?.level ?? 'observe'] += 1;
    // 128: the plan's tools come from what is in force and from what the loops really read.
    const tools = planTools(inForce, loopReads(watching, linkedTools), linkedSlugs);
    const open = (
      await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM signals WHERE resolved_at IS NULL AND project_id = $1',
        [projectId],
      )
    ).rows[0]!.n;
    return {
      agent,
      lastAgentAt,
      server,
      release,
      production,
      databaseConnected,
      codingAgents,
      tools,
      loops: {
        count: watching.length,
        levels,
        open,
        list: watching.map((l) => ({
          id: l.id,
          name: l.name,
          level: settings.get(l.id)?.level ?? 'observe',
        })),
      },
      goals: (await goalsOf(client, deps.now(), projectId)).map((g) => ({
        measure: g.measure,
        target: g.target,
        dueOn: g.dueOn,
        progress: g.progress,
        status: g.status,
      })),
    };
  });

  const serverTone: Tone =
    facts.server?.status === 'running'
      ? 'active'
      : facts.server?.status === 'failed'
        ? 'failing'
        : 'idle';
  const mode = modeInForce(p, deps.now());
  const rule = facts.release;
  const ruleTone: Tone = !rule
    ? 'idle'
    : rule.status === 'waiting'
      ? 'warning'
      : rule.status === 'refused' || rule.status === 'failed'
        ? 'failing'
        : 'healthy';
  // Not read yet since the site was made (091): the path looks now rather than say « unknown ».
  const link =
    p.link_status === 'unknown' && p.production_url
      ? await deps.adapters.links.check(p.production_url).catch(() => 'unknown')
      : p.link_status;
  const hostingTone: Tone = !p.hosting_provider
    ? 'idle'
    : link === 'down'
      ? 'failing'
      : link === 'up'
        ? 'healthy'
        : 'warning';
  const steps: PathStep[] = [
    {
      id: 'ai',
      tone: facts.agent?.last_used_at ? 'healthy' : 'idle',
      service: facts.agent?.name ?? null,
      state: facts.agent ? 'linked' : 'none',
      facts: { lastAt: facts.lastAgentAt?.toISOString() ?? null },
    },
    {
      id: 'sandbox',
      tone: serverTone,
      service: null,
      state: facts.server?.status ?? 'none',
      // 098: no amount for a person (D-101); the sandbox's money budget stays in Administration.
      facts: {},
    },
    {
      id: 'code',
      tone: 'healthy',
      service: p.repository,
      state: 'ok',
      facts: { branch: 'dev', production: p.default_branch },
    },
    {
      id: 'rule',
      tone: ruleTone,
      service: null,
      state: rule?.status ?? 'none',
      facts: {
        mode,
        number: rule?.number ?? null,
        summary: rule?.summary ?? rule?.title ?? null,
        live: rule?.live ?? null,
        protection: p.production_protection,
      },
    },
    {
      id: 'hosting',
      tone: hostingTone,
      service: p.hosting_provider,
      state: p.hosting_provider ? link : 'none',
      facts: {
        url: p.production_url,
        lastDeployAt: facts.production?.created_at.toISOString() ?? null,
        lastDeploy: facts.production?.status ?? null,
      },
    },
    {
      id: 'database',
      tone: !p.database_provider ? 'idle' : p.database_status === 'found' ? 'healthy' : 'warning',
      service: p.database_provider,
      state: p.database_provider ? p.database_status : 'none',
      facts: { connected: facts.databaseConnected },
    },
  ];
  // The banner answers before it explains (D-022): what needs the person now.
  const verdict =
    rule?.status === 'waiting'
      ? 'release_waiting'
      : hostingTone === 'failing'
        ? 'production_down'
        : rule?.live === 'not_live'
          ? 'release_not_live'
          : !p.hosting_provider
            ? 'not_online'
            : hostingTone === 'warning'
              ? 'not_checked'
              : 'all_good';
  return {
    steps,
    canRollBack,
    verdict,
    codingAgents: facts.codingAgents,
    tools: facts.tools,
    loops: facts.loops,
    goals: facts.goals,
  };
}

export interface HandoverSheet {
  project: string;
  repository: string;
  productionUrl: string | null;
  hosting: string | null;
  database: string | null;
  mode: ReleaseMode;
  /** Names only, never values (D-007): the values stay at the hosting. */
  variables: string[];
  releases: { number: number; summary: string; at: string | null; by: 'person' | 'rule' }[];
  handedBy: string;
  generatedAt: string;
}

export async function handoverSheet(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
): Promise<HandoverSheet> {
  const p = await projectRow(deps, actor, projectId);
  const { variables, releases } = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) => ({
      variables: (
        await client.query<{ name: string }>(
          'SELECT name FROM project_variables WHERE project_id = $1 ORDER BY name',
          [projectId],
        )
      ).rows.map((r) => r.name),
      releases: (
        await client.query<{
          number: number;
          summary: string | null;
          title: string;
          decided_at: Date | null;
          decided_by: string | null;
        }>(
          `SELECT number, summary, title, decided_at, decided_by FROM releases
           WHERE project_id = $1 AND status = 'merged' ORDER BY decided_at DESC LIMIT 10`,
          [projectId],
        )
      ).rows,
    }),
  );
  return {
    project: p.name,
    repository: p.repository,
    productionUrl: p.production_url,
    hosting: p.hosting_provider,
    database: p.database_provider,
    mode: modeInForce(p, deps.now()),
    variables,
    releases: releases.map((r) => ({
      number: r.number,
      summary: r.summary ?? r.title,
      at: r.decided_at?.toISOString() ?? null,
      by: r.decided_by ? 'person' : 'rule',
    })),
    handedBy: actor.name ?? actor.login,
    generatedAt: deps.now().toISOString(),
  };
}

const WORDS = {
  fr: {
    title: 'Fiche de remise',
    intro: (by: string) =>
      `Remis par ${by}. Tout ce qui fait tourner votre site est listé ici, avec l’endroit où il vit.`,
    where: 'Où vit votre site',
    code: 'Code',
    site: 'Site en ligne',
    db: 'Base de données',
    settings: 'Réglages du site',
    settingsNote:
      'Les valeurs ne sont pas écrites ici : elles sont rangées chez votre hébergeur, dans les réglages du site.',
    none: 'Aucun',
    releases: 'Dernières mises en ligne',
    byPerson: 'validée par une personne',
    byRule: 'mise en ligne par la règle du projet',
    after: 'Après la remise',
    after1: 'Votre site reste en ligne : il ne dépend plus de Pono.',
    after2:
      'Le fichier pono.yaml, à la racine du code, décrit le projet ; PRODUCT.md en garde le brief. Un autre développeur peut le reprendre, avec ou sans Pono.',
    generated: 'Fiche produite le',
  },
  en: {
    title: 'Handover sheet',
    intro: (by: string) =>
      `Handed over by ${by}. Everything that runs your site is listed here, with where it lives.`,
    where: 'Where your site lives',
    code: 'Code',
    site: 'Site online',
    db: 'Database',
    settings: 'Site settings',
    settingsNote:
      'The values are not written here: they are kept at your hosting, in the site settings.',
    none: 'None',
    releases: 'Latest releases',
    byPerson: 'validated by a person',
    byRule: "shipped by the project's rule",
    after: 'After the handover',
    after1: 'Your site stays online: it no longer depends on Pono.',
    after2:
      'pono.yaml, at the root of the code, describes the project; PRODUCT.md keeps its brief. Another developer can take it over, with or without Pono.',
    generated: 'Sheet produced on',
  },
} as const;

/** The sheet as Markdown, in the client's language: what the export carries. */
export function sheetMarkdown(sheet: HandoverSheet, lang: 'fr' | 'en'): string {
  const w = WORDS[lang];
  const date = (iso: string | null) => (iso ? iso.slice(0, 10) : '—');
  return [
    `# ${w.title} · ${sheet.project}`,
    '',
    w.intro(sheet.handedBy),
    '',
    `## ${w.where}`,
    '',
    `- ${w.code} : https://github.com/${sheet.repository}`,
    `- ${w.site} : ${sheet.productionUrl ?? w.none}${sheet.hosting ? ` (${sheet.hosting})` : ''}`,
    `- ${w.db} : ${sheet.database ?? w.none}`,
    '',
    `## ${w.settings}`,
    '',
    w.settingsNote,
    '',
    ...(sheet.variables.length ? sheet.variables.map((v) => `- \`${v}\``) : [`- ${w.none}`]),
    '',
    `## ${w.releases}`,
    '',
    ...(sheet.releases.length
      ? sheet.releases.map(
          (r) =>
            `- ${date(r.at)} · ${r.summary} (${r.by === 'person' ? w.byPerson : w.byRule}, #${r.number})`,
        )
      : [`- ${w.none}`]),
    '',
    `## ${w.after}`,
    '',
    `- ${w.after1}`,
    `- ${w.after2}`,
    '',
    `_${w.generated} ${date(sheet.generatedAt)}._`,
    '',
  ].join('\n');
}

async function codeHost(deps: HandoverDeps, actor: Actor) {
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const credential = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  return { host, credential };
}

/** The export: the sheet, the manifest and the brief, and the code at production's head. */
export async function handoverArchive(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
  lang: 'fr' | 'en',
): Promise<{ name: string; data: Buffer }> {
  const sheet = await handoverSheet(deps, actor, projectId);
  const p = await projectRow(deps, actor, projectId);
  const { host, credential } = await codeHost(deps, actor);
  const [manifest, brief, code] = await Promise.all([
    host.fileAt(credential, p.repository, 'pono.yaml', p.default_branch).catch(() => null),
    host.fileAt(credential, p.repository, 'PRODUCT.md', p.default_branch).catch(() => null),
    host.archive?.(credential, p.repository, p.default_branch).catch(() => null) ?? null,
  ]);
  const files = [
    {
      path: `${p.name}/${lang === 'fr' ? 'fiche-remise' : 'handover'}.md`,
      data: sheetMarkdown(sheet, lang),
    },
    ...(manifest ? [{ path: `${p.name}/pono.yaml`, data: manifest }] : []),
    ...(brief ? [{ path: `${p.name}/PRODUCT.md`, data: brief }] : []),
    ...(code ? [{ path: `${p.name}/code-${p.default_branch}.zip`, data: code }] : []),
  ];
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'handover.exported',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { files: files.length },
    }),
  );
  return { name: `${p.name}-${lang === 'fr' ? 'remise' : 'handover'}.zip`, data: zip(files) };
}

function personOnly(actor: Actor): void {
  if (actor.channel !== 'console')
    throw new AppError('handover.person_only', 403, 'Only a person, in the console, decides this.');
}

/** Hands the repository to the client's account: the code host asks them to accept. */
export async function transferRepository(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
  newOwner: string,
): Promise<void> {
  personOnly(actor);
  const p = await projectRow(deps, actor, projectId);
  const { host, credential } = await codeHost(deps, actor);
  if (!host.transferRepository)
    throw new AppError(
      'handover.unsupported',
      501,
      'This code host cannot hand a repository over.',
    );
  await host.transferRepository(credential, p.repository, newOwner);
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'handover.transferred',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { to: newOwner },
    }),
  );
}

/** Takes the project out of Pono: its sandbox is released; the code and the site stay with their owner. */
export async function retireProject(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
): Promise<{ released: number }> {
  personOnly(actor);
  await projectRow(deps, actor, projectId);
  const servers = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client
      .query<{ id: string }>(
        "SELECT id FROM project_servers WHERE project_id = $1 AND status <> 'released'",
        [projectId],
      )
      .then((r) => r.rows),
  );
  for (const s of servers) await releaseServer(deps, actor, s.id);
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'handover.retired',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { servers: servers.length },
    }),
  );
  return { released: servers.length };
}

/**
 * Takes a project out of the workshop (091): its sandboxes are released, then the project leaves
 * Pono. The repository and the site stay with their owner; the journal keeps the gesture, by name.
 */
export async function removeProject(
  deps: HandoverDeps,
  actor: Actor,
  projectId: string,
): Promise<{ released: number }> {
  const p = await projectRow(deps, actor, projectId);
  const { released } = await retireProject(deps, actor, projectId);
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query('DELETE FROM projects WHERE id = $1', [projectId]);
    await record(client, {
      organizationId: actor.organizationId,
      action: 'project.removed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { name: p.name, repository: p.repository },
    });
  });
  return { released };
}

const lang = (value: string | undefined): 'fr' | 'en' => (value === 'en' ? 'en' : 'fr');

export function handoverRoutes(deps: HandoverDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/path', async (c) =>
      c.json(await projectPath(deps, c.var.actor, c.req.param('id'))),
    )
    .get('/projects/:id/handover', async (c) =>
      c.json(await handoverSheet(deps, c.var.actor, c.req.param('id'))),
    )
    .get('/projects/:id/handover.zip', async (c) => {
      const archive = await handoverArchive(
        deps,
        c.var.actor,
        c.req.param('id'),
        lang(c.req.query('lang')),
      );
      return c.body(new Uint8Array(archive.data), 200, {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${archive.name}"`,
      });
    })
    .post('/projects/:id/transfer', async (c) => {
      const body = z
        .object({ newOwner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/) })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError('request.invalid', 400, 'Expected the new owner’s account name.');
      await transferRepository(deps, c.var.actor, c.req.param('id'), body.data.newOwner);
      return c.body(null, 204);
    })
    .post('/projects/:id/retire', async (c) =>
      c.json(await retireProject(deps, c.var.actor, c.req.param('id'))),
    )
    .post('/projects/:id/remove', async (c) =>
      c.json(await removeProject(deps, c.var.actor, c.req.param('id'))),
    );
}
