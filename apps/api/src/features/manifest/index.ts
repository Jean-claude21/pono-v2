import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { catalogFor, renderSkillFile, type Catalog } from '../catalog/index.js';
import { codeOn, type DevLoopDeps } from '../devloop/index.js';
import { activeCredentials } from '../connections/index.js';
import { record } from '../journal/index.js';
import type { ProjectsDeps } from '../projects/application.js';
import {
  LEGACY_FILES,
  MANIFEST_PATH,
  prefill,
  manifestJsonSchema,
  readLegacy,
  readManifest,
  resolveSkills,
  writeManifest,
  type Draft,
  type Manifest,
  type ProjectOrigin,
  type SkillChoice,
} from './domain.js';

export * from './domain.js';
export * from './files.js';
export * from './design.js';
import {
  DESIGN_PATH,
  WORLDS,
  WORLD_PATH,
  previewsOf,
  readWorld,
  starterDesign,
  writeWorld,
} from './design.js';
import {
  AGENTS_PATH,
  BRIEF_PATH,
  PLAN_PATH,
  agentsFile,
  manifestLines,
  planJsonSchema,
  readBrief,
  readPlan,
  starterBrief,
  starterPlan,
  writePlan,
  type ManifestLine,
  type Plan,
  type Section,
} from './files.js';

export interface ManifestDeps extends ProjectsDeps {
  catalog: Catalog;
}

const ADOPTION_BRANCH = 'pono/manifest';

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
  default_branch: string;
  hosting_provider: string | null;
  hosting_ref: string | null;
  production_url: string | null;
  database_provider: string | null;
  database_ref: string | null;
  origin: ProjectOrigin;
  template: string | null;
  manifest_status: string;
  manifest: Manifest | null;
  manifest_problems: { path: string; message: string }[] | null;
  manifest_proposal_url: string | null;
  manifest_read_at: Date | null;
}

async function project(client: Client, id: string): Promise<ProjectRow> {
  const { rows } = await client.query<ProjectRow>(
    `SELECT id, name, repository, default_branch, hosting_provider, hosting_ref, production_url,
       database_provider, database_ref, origin, template, manifest_status, manifest, manifest_problems,
       manifest_proposal_url, manifest_read_at FROM projects WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new AppError('project.not_found', 404, 'No such project.');
  return rows[0];
}

async function codeHost(deps: ManifestDeps, organizationId: string) {
  const creds = await withOrganization(deps.pool, organizationId, (client) =>
    activeCredentials(client, deps.sealer, 'code_host'),
  );
  for (const host of deps.adapters.codeHosts) {
    const credential = creds.find((c) => c.provider === host.id)?.credential;
    if (credential) return { host, credential };
  }
  throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
}

function templateSkills(catalog: Catalog, template: string | null): string[] {
  return catalog.templates.find((t) => t.id === template)?.skills ?? [];
}

/** The skills of a project, as its manifest and its origin decide them. */
export function skillsOf(catalog: Catalog, row: ProjectRow): SkillChoice[] {
  return resolveSkills(
    catalog.skills,
    row.origin,
    templateSkills(catalog, row.template),
    row.manifest?.skills,
  );
}

/** What a project's draft manifest would be, from what the repository and providers already say. */
async function draftManifest(
  catalog: Catalog,
  row: ProjectRow,
  read: (path: string) => Promise<string | null>,
): Promise<Manifest> {
  let draft: Draft | null = null;
  for (const path of LEGACY_FILES) {
    const content = await read(path).catch(() => null);
    draft = content ? readLegacy(path, content) : null;
    if (draft) break;
  }
  const manifest = prefill(
    {
      repositoryName: row.name,
      defaultBranch: row.default_branch,
      hosting:
        row.hosting_provider && row.hosting_ref
          ? {
              provider: row.hosting_provider,
              site: row.hosting_ref,
              url: row.production_url,
              branch: row.default_branch,
            }
          : null,
      database:
        row.database_provider && row.database_ref
          ? { provider: row.database_provider, ref: row.database_ref }
          : null,
    },
    draft,
  );
  if (row.template) manifest.template = row.template;
  // An adopted project gets the safety skills written down; the rest stays the person's choice.
  manifest.skills = {
    use: catalog.skills
      .filter((s) =>
        row.origin === 'template'
          ? templateSkills(catalog, row.template).includes(s.name)
          : s.family === 'safety',
      )
      .map((s) => s.name),
    local: '.pono/skills/',
  };
  return manifest;
}

export interface ManifestView {
  status: string;
  manifest: Manifest | null;
  problems: { path: string; message: string }[] | null;
  proposalUrl: string | null;
  readAt: string | null;
  origin: ProjectOrigin;
  template: string | null;
  skills: SkillChoice[];
}

function view(catalog: Catalog, row: ProjectRow): ManifestView {
  return {
    status: row.manifest_status,
    manifest: row.manifest,
    problems: row.manifest_problems,
    proposalUrl: row.manifest_proposal_url,
    readAt: row.manifest_read_at?.toISOString() ?? null,
    origin: row.origin,
    template: row.template,
    skills: skillsOf(catalog, row),
  };
}

/**
 * Reads `pono.yaml` from the production branch. Present: it is the project's truth. Missing: Pono
 * proposes one in a pull request, pre-filled, for the person to complete and merge (adoption).
 */
export async function syncManifest(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  options: { propose: boolean } = { propose: true },
): Promise<ManifestView> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const row = await withOrganization(deps.pool, actor.organizationId, (c) => project(c, projectId));
  const { host, credential } = await codeHost(deps, actor.organizationId);
  const read = (path: string) => host.fileAt(credential, row.repository, path, row.default_branch);

  let content: string | null;
  try {
    content = await read(MANIFEST_PATH);
  } catch {
    await withOrganization(deps.pool, actor.organizationId, (c) =>
      c.query("UPDATE projects SET manifest_status = 'unknown' WHERE id = $1", [projectId]),
    );
    return view(catalog, { ...row, manifest_status: 'unknown' });
  }

  if (content !== null) {
    const reading = readManifest(content);
    const next = reading.ok
      ? { status: 'present', manifest: reading.manifest, problems: null }
      : { status: 'invalid', manifest: null, problems: reading.problems };
    await withOrganization(deps.pool, actor.organizationId, async (c) => {
      await c.query(
        `UPDATE projects SET manifest_status = $2, manifest = $3, manifest_problems = $4,
           manifest_proposal_url = CASE WHEN $2 = 'present' THEN NULL ELSE manifest_proposal_url END,
           manifest_read_at = now(),
           hosting_provider = coalesce(hosting_provider, $5), hosting_ref = coalesce(hosting_ref, $6),
           hosting_status = CASE WHEN hosting_provider IS NULL AND $5::text IS NOT NULL THEN 'found' ELSE hosting_status END,
           database_provider = coalesce(database_provider, $7), database_ref = coalesce(database_ref, $8),
           database_status = CASE WHEN database_provider IS NULL AND $7::text IS NOT NULL THEN 'found' ELSE database_status END
         WHERE id = $1`,
        [
          projectId,
          next.status,
          next.manifest ? JSON.stringify(next.manifest) : null,
          next.problems ? JSON.stringify(next.problems) : null,
          next.manifest?.environments?.production?.hosting ?? null,
          next.manifest?.environments?.production?.site ?? null,
          next.manifest?.database?.provider ?? null,
          next.manifest?.database?.project ?? null,
        ],
      );
      if (row.manifest_status !== next.status)
        await record(c, {
          organizationId: actor.organizationId,
          projectId,
          action: next.status === 'present' ? 'manifest.read' : 'manifest.invalid',
          actorPerson: actor.personId,
          channel: actor.channel,
          detail: next.problems ? { problems: next.problems.length } : {},
        });
    });
    return view(catalog, {
      ...row,
      manifest_status: next.status,
      manifest: next.manifest,
      manifest_problems: next.problems,
      manifest_proposal_url: next.status === 'present' ? null : row.manifest_proposal_url,
      manifest_read_at: deps.now(),
    });
  }

  if (row.manifest_status === 'proposed' || !options.propose) return view(catalog, row);

  const manifest = await draftManifest(catalog, row, read);
  const proposal = await host.proposeFiles(credential, row.repository, {
    base: row.default_branch,
    branch: ADOPTION_BRANCH,
    title: 'Add pono.yaml',
    body: [
      'Pono proposes the manifest of this project, pre-filled from what the repository and the',
      'connected providers already say. Complete it, then merge: from then on, it is the truth Pono',
      'reads. It holds identifiers only, never a secret, and never the release mode.',
    ].join('\n'),
    files: { [MANIFEST_PATH]: writeManifest(manifest) },
  });
  await withOrganization(deps.pool, actor.organizationId, async (c) => {
    await c.query(
      `UPDATE projects SET manifest_status = 'proposed', manifest = $2, manifest_proposal_url = $3,
         manifest_read_at = now() WHERE id = $1`,
      [projectId, JSON.stringify(manifest), proposal.url],
    );
    await record(c, {
      organizationId: actor.organizationId,
      projectId,
      action: 'manifest.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { number: proposal.number },
    });
  });
  return view(catalog, {
    ...row,
    manifest_status: 'proposed',
    manifest,
    manifest_proposal_url: proposal.url,
  });
}

/** Turns skills on or off: Pono proposes the change of `pono.yaml`, the file stays the truth. */
/**
 * Proposes a change of `pono.yaml` in a pull request; the file stays the truth. Before the file is
 * merged, the change goes into the adoption proposal itself.
 */
export async function proposeManifestChange(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  change: (manifest: Manifest) => Manifest,
  pr: { branch: string; title: string; body?: string },
): Promise<{ url: string; number: number; manifest: Manifest }> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const row = await withOrganization(deps.pool, actor.organizationId, (c) => project(c, projectId));
  const { host, credential } = await codeHost(deps, actor.organizationId);
  const base =
    row.manifest ??
    (await draftManifest(catalog, row, (path) =>
      host.fileAt(credential, row.repository, path, row.default_branch),
    ));
  const manifest = change(base);
  const present = row.manifest_status === 'present';
  const proposal = await host.proposeFiles(credential, row.repository, {
    base: row.default_branch,
    branch: present ? pr.branch : ADOPTION_BRANCH,
    title: present ? pr.title : 'Add pono.yaml',
    body: pr.body ?? 'A change of this project’s manifest, proposed by Pono. Merge to apply.',
    files: { [MANIFEST_PATH]: writeManifest(manifest) },
  });
  if (!present)
    await withOrganization(deps.pool, actor.organizationId, (c) =>
      c.query(
        "UPDATE projects SET manifest_status = 'proposed', manifest = $2, manifest_proposal_url = $3 WHERE id = $1",
        [projectId, JSON.stringify(manifest), proposal.url],
      ),
    );
  return { ...proposal, manifest };
}

/** Turns skills on or off: Pono proposes the change of `pono.yaml`, the file stays the truth. */
export async function proposeSkills(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  change: { use: string[]; off: string[] },
): Promise<{ url: string }> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const known = new Set(catalog.skills.map((s) => s.name));
  const unknown = [...change.use, ...change.off].filter((n) => !known.has(n));
  if (unknown.length)
    throw new AppError('skill.not_found', 404, 'No such skill.', { skills: unknown });
  const proposal = await proposeManifestChange(
    deps,
    actor,
    projectId,
    (base) => {
      const use = new Set([...(base.skills?.use ?? []), ...change.use]);
      const off = new Set([...(base.skills?.off ?? []), ...change.off]);
      for (const n of change.use) off.delete(n);
      for (const n of change.off) use.delete(n);
      return {
        ...base,
        skills: {
          ...base.skills,
          use: [...use].sort(),
          ...(off.size ? { off: [...off].sort() } : {}),
        },
      };
    },
    {
      branch: 'pono/skills',
      title: 'Update the skills in pono.yaml',
      body: 'The skills chosen for this project, written in its manifest. Merge to apply.',
    },
  );
  await withOrganization(deps.pool, actor.organizationId, (c) =>
    record(c, {
      organizationId: actor.organizationId,
      projectId,
      action: 'skills.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { use: change.use, off: change.off, number: proposal.number },
    }),
  );
  return { url: proposal.url };
}

/**
 * The project's active skills, written on its sandbox where agents look for them (D-028). 106: before
 * every agent's work, whatever started it (chat, Pono's launch, a task handed over). Their names.
 */
export async function installSkills(
  deps: ManifestDeps & DevLoopDeps,
  actor: Actor,
  projectId: string,
): Promise<string[]> {
  const manifest = await manifestView(deps, actor, projectId);
  const known = (await catalogFor(deps.pool, deps.catalog, actor.organizationId)).skills;
  const skills = manifest.skills
    .filter((s) => s.active)
    .flatMap((s) => known.filter((k) => k.name === s.name))
    .map((s) => ({ name: s.name, text: renderSkillFile(s), files: s.files ?? {} }));
  const out = (await codeOn(deps, actor, projectId, { op: 'skills', skills })) as {
    installed?: string[];
  };
  return out.installed?.length ? out.installed : skills.map((s) => s.name);
}

export async function manifestView(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<ManifestView> {
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  return withOrganization(deps.pool, actor.organizationId, async (c) =>
    view(catalog, await project(c, projectId)),
  );
}

const uuid = z.uuid();
function idOf(raw: string): string {
  if (!uuid.safeParse(raw).success)
    throw new AppError('project.not_found', 404, 'No such project.');
  return raw;
}

const skillChange = z.object({
  use: z.array(z.string().min(1).max(100)).max(50).default([]),
  off: z.array(z.string().min(1).max(100)).max(50).default([]),
});

/** `/v1/projects/:id/manifest` and `/v1/projects/:id/skills`. */
/** One file of the project, as Pono reads it (115). */
export interface ProjectFile {
  path: string;
  kind: 'manifest' | 'plan' | 'brief' | 'agents' | 'design';
  exists: boolean;
  content: string | null;
  problems: { path: string; message: string }[];
  /** What the « Visuel » reading shows; null when the file is missing or does not read. */
  manifest?: ManifestLine[] | null;
  plan?: Plan | null;
  brief?: { title: string | null; sections: Section[] } | null;
  /**
   * The design kit (117): the world `src/design/world.css` picks (null when the project has no
   * such file, so no world can be switched), the worlds offered and the previews to show them.
   */
  design?: { world: string | null; worlds: readonly string[]; previews: string | null } | null;
  /** The content Pono proposes when the file is missing. */
  starter: string | null;
  /** The code host did not answer: Pono cannot tell whether the file is there. */
  unreachable?: boolean;
}

const FILES: [ProjectFile['kind'], string][] = [
  ['manifest', MANIFEST_PATH],
  ['plan', PLAN_PATH],
  ['brief', BRIEF_PATH],
  ['agents', AGENTS_PATH],
  ['design', DESIGN_PATH],
];

/**
 * The files of the project (115, 117), read from the production branch when asked (115): never on a
 * timer, so the database sleeps. Each comes with what it says, its problems, or a first version.
 */
export async function projectFiles(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
): Promise<{ files: ProjectFile[]; branch: string; repository: string }> {
  const row = await withOrganization(deps.pool, actor.organizationId, (c) => project(c, projectId));
  const { host, credential } = await codeHost(deps, actor.organizationId);
  const read = (path: string) => host.fileAt(credential, row.repository, path, row.default_branch);
  const catalog = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const files = await Promise.all(
    FILES.map(async ([kind, path]): Promise<ProjectFile> => {
      // Missing (null) and unreachable (an error) are not the same: only the first offers a file.
      let content: string | null = null;
      try {
        content = await read(path);
      } catch {
        return {
          path,
          kind,
          exists: false,
          content: null,
          problems: [],
          starter: null,
          unreachable: true,
        };
      }
      const base = { path, kind, exists: content !== null, content, problems: [], starter: null };
      if (kind === 'manifest') {
        const reading = content === null ? null : readManifest(content);
        return {
          ...base,
          problems: reading && !reading.ok ? reading.problems : [],
          manifest: reading?.ok ? manifestLines(reading.manifest) : null,
          starter:
            content === null
              ? writeManifest(row.manifest ?? (await draftManifest(catalog, row, read)))
              : null,
        };
      }
      if (kind === 'plan') {
        const reading = content === null ? null : readPlan(content);
        return {
          ...base,
          problems: reading && !reading.ok ? reading.problems : [],
          plan: reading?.ok ? reading.value : null,
          starter: content === null ? writePlan(starterPlan()) : null,
        };
      }
      if (kind === 'design') {
        const css = await read(WORLD_PATH).catch(() => null);
        // A project adopted from a starter has no template row, but its pono.yaml names one.
        const template = row.template ?? row.manifest?.template ?? null;
        const starter = catalog.templates.find((t) => t.id === template)?.starter;
        return {
          ...base,
          design: {
            world: css === null ? null : readWorld(css),
            worlds: WORLDS,
            previews: previewsOf(starter),
          },
          starter: content === null ? starterDesign(row.name) : null,
        };
      }
      if (kind === 'brief')
        return {
          ...base,
          brief: content === null ? null : readBrief(content),
          starter: content === null ? starterBrief(row.name) : null,
        };
      return {
        ...base,
        starter: content === null ? agentsFile(row.manifest, row.name) : null,
      };
    }),
  );
  return { files, branch: row.default_branch, repository: row.repository };
}

const fileChange = z.strictObject({
  path: z.enum([MANIFEST_PATH, PLAN_PATH, BRIEF_PATH, AGENTS_PATH, DESIGN_PATH]),
  content: z.string().min(1).max(60_000),
});

/**
 * A change of one file, proposed in a pull request (115): checked first, so a plan or a manifest
 * that would not read is refused here, with its problems, instead of landing in the repository.
 */
export async function proposeFile(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  input: z.infer<typeof fileChange>,
): Promise<{ url: string; number: number }> {
  const problems =
    input.path === MANIFEST_PATH
      ? (() => {
          const r = readManifest(input.content);
          return r.ok ? [] : r.problems;
        })()
      : input.path === PLAN_PATH
        ? (() => {
            const r = readPlan(input.content);
            return r.ok ? [] : r.problems;
          })()
        : [];
  if (problems.length)
    throw new AppError('files.invalid', 422, 'The file does not read.', { problems });
  const row = await withOrganization(deps.pool, actor.organizationId, (c) => project(c, projectId));
  const { host, credential } = await codeHost(deps, actor.organizationId);
  const slug = input.path
    .replace(/^\./, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .toLowerCase();
  const proposal = await host.proposeFiles(credential, row.repository, {
    base: row.default_branch,
    branch: `pono/files-${slug}`,
    title: `Update ${input.path}`,
    body: [
      `A change of \`${input.path}\`, proposed from Pono by ${actor.login}.`,
      'Merge to apply it: the file in the repository stays the truth Pono reads.',
    ].join('\n'),
    files: { [input.path]: input.content },
  });
  await withOrganization(deps.pool, actor.organizationId, (c) =>
    record(c, {
      organizationId: actor.organizationId,
      projectId,
      action: 'files.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { path: input.path, number: proposal.number },
    }),
  );
  return proposal;
}

const worldChange = z.strictObject({ world: z.enum(WORLDS) });

/**
 * Another visual world for the project (117), proposed in a pull request that changes the one line
 * of `src/design/world.css`. Refused when the project has no such file: its code does not carry
 * Pono's worlds, and writing one would change nothing on screen.
 */
export async function proposeWorld(
  deps: ManifestDeps,
  actor: Actor,
  projectId: string,
  input: z.infer<typeof worldChange>,
): Promise<{ url: string; number: number }> {
  const row = await withOrganization(deps.pool, actor.organizationId, (c) => project(c, projectId));
  const { host, credential } = await codeHost(deps, actor.organizationId);
  const css = await host.fileAt(credential, row.repository, WORLD_PATH, row.default_branch);
  if (css === null)
    throw new AppError('design.no_world', 409, 'This project has no src/design/world.css.');
  if (readWorld(css) === input.world)
    throw new AppError('design.same_world', 409, 'This world is already the one in use.');
  const proposal = await host.proposeFiles(credential, row.repository, {
    base: row.default_branch,
    branch: `pono/world-${input.world}`,
    title: `Use the ${input.world} world`,
    body: [
      `The visual world \`${input.world}\`, proposed from Pono by ${actor.login}.`,
      'Only `src/design/world.css` changes: the pages keep their code. Look at the preview before merging.',
    ].join('\n'),
    files: { [WORLD_PATH]: writeWorld(input.world) },
  });
  await withOrganization(deps.pool, actor.organizationId, (c) =>
    record(c, {
      organizationId: actor.organizationId,
      projectId,
      action: 'design.proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { world: input.world, number: proposal.number },
    }),
  );
  return proposal;
}

export function manifestRoutes(deps: ManifestDeps): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/projects/:id/manifest', async (c) =>
      c.json(await manifestView(deps, c.var.actor, idOf(c.req.param('id')))),
    )
    .post('/projects/:id/manifest/sync', async (c) =>
      c.json(await syncManifest(deps, c.var.actor, idOf(c.req.param('id')))),
    )
    .get('/projects/:id/files', async (c) =>
      c.json(await projectFiles(deps, c.var.actor, idOf(c.req.param('id')))),
    )
    .post('/projects/:id/files', async (c) => {
      const body = fileChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError('request.invalid', 400, 'Expected a path and a content.');
      return c.json(await proposeFile(deps, c.var.actor, idOf(c.req.param('id')), body.data), 201);
    })
    .post('/projects/:id/design', async (c) => {
      const body = worldChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected a known world.');
      return c.json(await proposeWorld(deps, c.var.actor, idOf(c.req.param('id')), body.data), 201);
    })
    .put('/projects/:id/skills', async (c) => {
      const body = skillChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new AppError('request.invalid', 400, 'Expected use and off lists.');
      return c.json(await proposeSkills(deps, c.var.actor, idOf(c.req.param('id')), body.data));
    });
}

/** `/v1/schema`, read signed out: the JSON Schema that `pono.yaml` declares on its first line. */
export function schemaRoutes(): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/project-1.json', (c) => {
      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', 'public, max-age=3600');
      return c.json(manifestJsonSchema());
    })
    .get('/plan-1.json', (c) => {
      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', 'public, max-age=3600');
      return c.json(planJsonSchema());
    });
}
