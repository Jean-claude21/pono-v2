import { Hono } from 'hono';
import { z } from 'zod';
import { DESIGN_ESSENTIALS } from '../quality/index.js';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import { siteForLaunch, type SiteAnalytics } from '../analytics/index.js';
import { catalogFor, resolveTemplate, type Catalog } from '../catalog/index.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import { readManifest } from '../manifest/domain.js';
import { writeManifest, type Manifest } from '../manifest/domain.js';
import { AGENTS_PATH, PLAN_PATH, agentsFile, starterPlan, writePlan } from '../manifest/files.js';
import {
  DESIGN_PATH,
  STARTER_DESIGN_NAME,
  WORLDS,
  WORLD_PATH,
  presetPath,
  previewsOf,
  readDesign,
  withWorld,
  writeWorld,
  type World,
} from '../manifest/design.js';

/** The manifest just written, read back (it always reads: Pono wrote it). */
function readManifestOk(text: string): Manifest | null {
  const r = readManifest(text);
  return r.ok ? r.manifest : null;
}
import { listenToRepository } from '../incidents/index.js';
import { reportError } from '../../platform/monitor.js';
import { importProject, type ProjectsDeps } from '../projects/application.js';
import {
  allocateServer,
  serversView,
  type Agent,
  type ServersDeps,
  type ServerView,
} from '../servers/index.js';

/** The Impeccable version Pono reviewed; changed only by a commit to Pono. */
export const IMPECCABLE_VERSION = '4.10.0';

export interface LaunchDeps extends ProjectsDeps, ServersDeps {
  catalog: Catalog;
  /** 137: signs the code host's events; with a public https address, a launched repository sends them. */
  webhookSecret?: string;
  analytics?: SiteAnalytics[];
}

export interface LaunchInput {
  template: string;
  name: string;
  agent: Agent;
  private: boolean;
  sleepServerId?: string;
  /**
   * What the person wants, summed up from the whole conversation (035): who it is for, what it must
   * do, the tone, the content they gave, what to avoid. Written as PRODUCT.md in the repository: the
   * brief every later change starts from (the design skill reads it).
   */
  brief?: string | undefined;
  /** The visual world of a Pono starter (117); the starter's own (`classique`) when left out. */
  world?: World | undefined;
  /**
   * The project's design direction (117b): a whole DESIGN.md in Google's format, written by the
   * assistant from the brief (skill design-direction). Checked before anything is created.
   */
  design?: string | undefined;
}

export interface Launched {
  projectId: string;
  repository: string;
  server: ServerView;
  /** From the request to the server answering: the product's one indicator (MANDAT). */
  durationMs: number;
  /** What the agent does next, in order (035): never leave the template as it is. */
  next: string[];
}

/** PRODUCT.md: the brief of a launched project, from the conversation (035). */
export function briefFile(name: string, brief: string): string {
  return [
    `# ${name}`,
    '',
    '> The brief of this project, written by Pono at launch from the conversation with the person.',
    '> Read it before any visible change; update it when the person changes their mind.',
    '',
    brief.trim(),
    '',
  ].join('\n');
}

/** The steps after a launch (035): the template becomes the person's site, then it is looked at. */
export function nextSteps(input: {
  hasBrief: boolean;
  hasDemo: boolean;
  design: boolean;
  /** A DESIGN.md was given at launch (117b): the direction is written, the pages follow it. */
  hasDesign?: boolean;
  /** The template's skills (041): the steps name the one to read at the right moment. */
  skills?: string[];
}): string[] {
  const has = (name: string) => input.skills?.includes(name) ?? false;
  return [
    ...(input.hasBrief
      ? ['Read PRODUCT.md: it is the brief of this project, from the conversation.']
      : [
          'No brief was given: ask the person, in their words, who the site is for, what it must do and its tone, then write PRODUCT.md with write_file.',
        ]),
    ...(has('design-direction')
      ? [
          input.hasDesign
            ? 'DESIGN.md is the design direction you gave: every page reads its tokens (var(--accent)…), never a colour or a font of its own. After a visible change, answer its three tests.'
            : `Write the design direction before building pages: read the design-direction skill with get_skill, then replace DESIGN.md (still the starter's « ${STARTER_DESIGN_NAME} ») with the project's own, from PRODUCT.md, in a pull request; \`pnpm check\` checks it.`,
        ]
      : []),
    ...(input.design
      ? [
          'Read the impeccable skill with get_skill before any visible change (its references with get_skill and their path when it points to them): a visual world from the audience, real fonts, a palette, a layout specific to this subject.',
          // 144: the essentials, here, not only behind « read the skill »: an assistant skipped them.
          `What the site must reach, checked by review_design before the first release: ${DESIGN_ESSENTIALS.join(' ')}`,
        ]
      : []),
    ...(input.hasDemo
      ? [
          'Replace every text of the template’s demonstration (its name, its figures, its examples) with the brief: a release is refused while one remains. Never invent figures, reviews or clients.',
        ]
      : []),
    ...(has('honest-copy')
      ? ['Write every visible text with the honest-copy skill: only what the person gave.']
      : []),
    ...(has('contact-form')
      ? [
          'For the contact form, follow the contact-form skill: it says which three variables to ask for.',
        ]
      : []),
    ...(has('client-legal-pages')
      ? [
          'Before the first release, add the legal pages with the client-legal-pages skill: ask the person for the facts.',
        ]
      : []),
    'start_dev, then review_design (desktop and mobile): fix what it reports, then look again.',
    'Call what_is_missing with this projectId: say plainly what will not work yet (a contact form without an email key, for example) and ask for it.',
    'Give the person the preview address Pono answers, never another one.',
  ];
}

/** The manifest written at the root of every launched project: the truth lives in the repository. */
export function manifest(input: {
  name: string;
  template: string;
  skills: string[];
  agent: Agent;
  analytics?: { provider: 'umami' | 'posthog'; website: string };
  /** How the starter runs on its server, kept from its own pono.yaml (D-036). */
  dev?: { install?: string | undefined; command: string; port: number } | undefined;
  /** The template's demonstration, refused at release while it remains (035). */
  demo?: { files: string[]; markers: string[] } | undefined;
}): string {
  return writeManifest({
    version: 1,
    name: input.name,
    template: input.template,
    agent: input.agent,
    // 115: launched from a template, the project is on Pono's own stack.
    stack: 'pono',
    environments: {
      production: { branch: 'main' },
      development: { branch: 'dev', server: 'pono' },
    },
    skills: { use: input.skills, local: '.pono/skills/' },
    release: { declared_destructions: [], ...(input.demo ? { demo: input.demo } : {}) },
    ...(input.analytics ? { analytics: input.analytics } : {}),
    ...(input.dev ? { dev: input.dev } : {}),
  });
}

/**
 * One sentence, and the project exists: a repository in the person's account with its manifest,
 * the project in the workshop, and its server with the template's skills (phase 4 and 6).
 * The place is checked first, so nothing is created when the plan is full.
 */
export async function launchProject(
  deps: LaunchDeps,
  actor: Actor,
  input: LaunchInput,
): Promise<Launched> {
  const started = Date.now();
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const template = resolveTemplate(catalog.templates, input.template);
  if (!template) throw new AppError('template.not_found', 404, 'No such template.');
  // 117b: a direction given at launch is checked before anything is created.
  if (input.design?.trim()) {
    const reading = readDesign(input.design);
    if (reading.problems.length)
      throw new AppError(
        'design.invalid',
        400,
        'DESIGN.md does not pass the checks: fix the problems, then launch again.',
        { problems: reading.problems },
      );
  }

  // A chat that gave up waiting calls again with the same name (091): the project it already
  // launched is answered, never a second repository nor « name taken ».
  const again = await alreadyLaunched(deps, actor, input.name);
  if (again)
    return {
      ...again,
      durationMs: Date.now() - started,
      next: nextSteps({
        hasBrief: !!input.brief?.trim(),
        hasDemo: !!template.demo,
        design: template.skills.includes('impeccable'),
        hasDesign: !!input.design?.trim(),
        skills: template.skills,
      }),
    };

  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { limit, active, servers } = await serversView(client);
    if (active >= limit && !input.sleepServerId) {
      throw new AppError(
        'servers.limit_reached',
        409,
        'Every active server of the plan is taken.',
        {
          limit,
          active: servers
            .filter(
              (s) => s.status === 'running' || s.status === 'provisioning' || s.status === 'waking',
            )
            .map((s) => ({ id: s.id, projectName: s.projectName })),
        },
      );
    }
  });

  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, deps.sealer, 'code_host'),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((c) => c.provider === h.id));
  const credential = creds.find((c) => c.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');

  // Visits are counted from the first day when an analytics provider is connected (D-017).
  const site = await siteForLaunch(
    { pool: deps.pool, sealer: deps.sealer, analytics: deps.analytics ?? [] },
    actor,
    input.name,
  ).catch(() => null);

  // The starter's own pono.yaml says how it runs on its server: Pono's manifest keeps that part.
  const starterManifest = template.starter
    ? await host
        .fileAt(credential, template.starter, 'pono.yaml', 'HEAD')
        .then((text) => (text ? readManifest(text) : null))
        .catch(() => null)
    : null;
  const starterDev = starterManifest?.ok ? starterManifest.manifest.dev : undefined;
  // 117b: a world chosen without a direction brings its tokens into the starter's DESIGN.md.
  const worldDesign =
    input.world && !input.design?.trim() && previewsOf(template.starter)
      ? await Promise.all([
          host.fileAt(credential, template.starter!, DESIGN_PATH, 'HEAD'),
          host.fileAt(credential, template.starter!, presetPath(input.world), 'HEAD'),
        ])
          .then(([design, preset]) =>
            design && preset && readDesign(design).tokens ? withWorld(design, preset) : null,
          )
          .catch(() => null)
      : null;

  let repository;
  try {
    repository = await host.createRepository(credential, {
      name: input.name,
      private: input.private,
      description: template.description.en,
      ...(template.starter ? { starter: template.starter } : {}),
      files: {
        'pono.yaml': manifest({
          name: input.name,
          template: template.id,
          skills: template.skills,
          agent: input.agent,
          dev: starterDev,
          demo: template.demo,
          ...(site ? { analytics: { provider: site.provider, website: site.site } } : {}),
        }),
        ...(input.brief?.trim() ? { 'PRODUCT.md': briefFile(input.name, input.brief) } : {}),
        // 115: the plan and, when the starter brings none, the instructions every agent reads.
        [PLAN_PATH]: writePlan(starterPlan()),
        // 117: the world chosen at launch, only where the starter carries Pono's worlds.
        ...(input.world && previewsOf(template.starter)
          ? { [WORLD_PATH]: writeWorld(input.world) }
          : {}),
        ...(input.design?.trim()
          ? { [DESIGN_PATH]: input.design }
          : worldDesign
            ? { [DESIGN_PATH]: worldDesign }
            : {}),
        ...(template.starter
          ? {}
          : {
              [AGENTS_PATH]: agentsFile(
                readManifestOk(
                  manifest({
                    name: input.name,
                    template: template.id,
                    skills: template.skills,
                    agent: input.agent,
                    dev: starterDev,
                  }),
                ),
                input.name,
              ),
            }),
      },
    });
  } catch (error) {
    if (error instanceof ProviderError && error.status === 409)
      throw new AppError('launch.name_taken', 409, 'A repository of that name exists.');
    throw error;
  }

  const projectId = await importProject(deps, actor, repository.fullName, {
    origin: 'template',
    template: template.id,
  });
  // 137: the loops that read the code host (CI broken, deploy failed) work from the first day.
  const publicUrl = deps.publicUrl;
  if (deps.webhookSecret && publicUrl?.startsWith('https://'))
    await listenToRepository({ ...deps, publicUrl }, actor, projectId).catch((error: unknown) =>
      reportError(error, {
        where: 'launch:events-hook',
        organizationId: actor.organizationId,
        extra: { projectId },
      }),
    );
  const server = await allocateServer(deps, actor, projectId, {
    agent: input.agent,
    env: {
      PONO_SKILLS: template.skills.join(','),
      PONO_TEMPLATE: template.id,
      // Pinned and reviewed design skills (D-016): the agent installs this exact version.
      ...(template.skills.includes('impeccable') ? { PONO_IMPECCABLE: IMPECCABLE_VERSION } : {}),
      ...(site ? { PONO_ANALYTICS_SCRIPT: site.script } : {}),
    },
    ...(input.sleepServerId ? { sleepServerId: input.sleepServerId } : {}),
  });
  const durationMs = Date.now() - started;
  await withOrganization(deps.pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'project.launched',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { template: template.id, durationMs },
    }),
  );
  return {
    projectId,
    repository: repository.fullName,
    server,
    durationMs,
    next: nextSteps({
      hasBrief: !!input.brief?.trim(),
      hasDemo: !!template.demo,
      design: template.skills.includes('impeccable'),
      hasDesign: !!input.design?.trim(),
      skills: template.skills,
    }),
  };
}

/**
 * The project of that name this workshop launched in the last hour, with its server (091). While the
 * first call still allocates the server, the second is told to wait rather than start over.
 */
async function alreadyLaunched(
  deps: LaunchDeps,
  actor: Actor,
  name: string,
): Promise<Pick<Launched, 'projectId' | 'repository' | 'server'> | null> {
  return withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ id: string; repository: string }>(
      `SELECT id, repository FROM projects
        WHERE name = $1 AND origin = 'template' AND created_at > now() - interval '1 hour'
        ORDER BY created_at DESC LIMIT 1`,
      [name],
    );
    const project = rows[0];
    if (!project) return null;
    const server = (await serversView(client)).servers.find(
      (s) => s.projectId === project.id && s.status !== 'released',
    );
    if (!server)
      throw new AppError(
        'launch.in_progress',
        409,
        'This project is still being launched: call launch_project again with the same name in a minute.',
        { projectId: project.id },
      );
    return { projectId: project.id, repository: project.repository, server };
  });
}

export const launchBody = z.object({
  template: z.string().min(1),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/),
  agent: z.enum(['claude-code', 'codex', 'opencode', 'none']).default('claude-code'),
  private: z.boolean().default(true),
  sleepServerId: z.uuid().optional(),
  brief: z.string().max(8000).optional(),
  world: z.enum(WORLDS).optional(),
  design: z.string().max(40000).optional(),
});

/** `POST /v1/launch`. */
export function launchRoutes(deps: LaunchDeps): Hono<AppEnv> {
  return new Hono<AppEnv>().post('/', async (c) => {
    const body = launchBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw new AppError('request.invalid', 400, 'Expected a template and a name in lowercase.');
    const { sleepServerId, ...rest } = body.data;
    return c.json(
      await launchProject(deps, c.var.actor, {
        ...rest,
        ...(sleepServerId ? { sleepServerId } : {}),
      }),
      201,
    );
  });
}
