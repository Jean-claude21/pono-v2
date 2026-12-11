import { searchDirectory, skillFolders, type DirectoryFetch } from './directory.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { Hono } from 'hono';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type { Actor, AppEnv } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { record } from '../journal/index.js';
import type { Sealer } from '../../platform/secrets.js';
import { activeCredentials } from '../connections/index.js';
import type { CodeHost } from '../projects/ports.js';

export type SkillFamily = 'safety' | 'opinion' | 'design';
/** Where an entry comes from (D-016): Pono's files, the operator, an organization, or shared. */
export type Scope = 'pono' | 'official' | 'private' | 'proposed' | 'shared' | 'refused';

/** The families a template belongs to, in the order the gallery shows them (D-033). */
export const CATEGORIES = [
  'presence',
  'commerce',
  'services',
  'tools',
  'software',
  'free',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** What a template's project will ask to connect, said before launch (D-029, D-033). */
export const TEMPLATE_NEEDS = ['hosting', 'database', 'analytics', 'payments', 'emails'] as const;
export type TemplateNeed = (typeof TEMPLATE_NEEDS)[number];

export interface Template {
  id: string;
  category: string;
  /** A variant names its template: it inherits stack, skills, needs and starter, and adds its own. */
  parent?: string | undefined;
  /** The levels it suits (D-015); all of them when absent. */
  levels?: ('guided' | 'choosing' | 'expert')[] | undefined;
  needs?: TemplateNeed[] | undefined;
  name: { fr: string; en: string };
  description: { fr: string; en: string };
  stack: string[];
  skills: string[];
  /** A template repository the project is generated from (`owner/name`); none: an empty one. */
  starter?: string;
  /**
   * The starter's demonstration (035): where its texts live and the words that show it is still
   * there (its name, invented figures). A release that keeps one is refused by the demo guard.
   */
  demo?: { files: string[]; markers: string[] } | undefined;
  scope?: Scope;
}

/**
 * A skill, as the open Agent Skills standard shapes it (D-028): a folder whose SKILL.md carries a
 * name and a description, then its instructions; beside it, files read only when needed
 * (`references/`, `scripts/`, `assets/`).
 */
export interface Skill {
  name: string;
  family: SkillFamily;
  description: string;
  body: string;
  /** The skill's other files, by path inside its folder. */
  files?: Record<string, string> | undefined;
  license?: string | undefined;
  compatibility?: string | undefined;
  scope?: Scope;
  /** 114: the description in French, for the console (`metadata.description-fr`). */
  descriptionFr?: string | undefined;
  /** 114: the person's own version of a base skill: the base it replaces for them. */
  basedOn?: Scope | undefined;
}

export interface Catalog {
  templates: Template[];
  skills: Skill[];
}

const CATALOG_DIR = new URL('../../../catalog/', import.meta.url);

/** The standard's name rule: lowercase letters, digits and single hyphens, at most 64. */
export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Files a skill may carry beside its SKILL.md. */
export const SKILL_FILE =
  /^(?:(references|scripts|assets|examples)(\/(?!\.\.?(\/|$))[\w.-]+)+|LICENSE(?:\.txt|\.md)?)$/;

/**
 * Reads a SKILL.md: its YAML front matter (name, description, metadata.family, license,
 * compatibility), then its body. `folder`, when known, must be the skill's name.
 */
export function parseSkillFile(text: string, folder?: string): Skill {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.trimStart());
  if (!m) throw new Error('SKILL.md must start with a front matter between --- lines.');
  const meta = (parseYaml(m[1]!) ?? {}) as {
    name?: string;
    description?: string;
    license?: string;
    compatibility?: string;
    family?: string;
    metadata?: { family?: string; 'description-fr'?: string };
  };
  const name = String(meta.name ?? '');
  if (!SKILL_NAME.test(name) || name.length > 64)
    throw new Error(`Skill name "${name}" must be lowercase words joined by single hyphens.`);
  if (folder && folder !== name)
    throw new Error(`Skill ${name} lives in a folder named ${folder}.`);
  const description = String(meta.description ?? '').trim();
  if (!description || description.length > 1024)
    throw new Error(`Skill ${name} needs a description of at most 1024 characters.`);
  const family = meta.metadata?.family ?? meta.family ?? 'opinion';
  if (family !== 'safety' && family !== 'opinion' && family !== 'design')
    throw new Error(`Skill ${name} has no family (safety, opinion or design).`);
  return {
    name,
    family,
    description,
    body: m[2]!.trim(),
    ...(meta.metadata?.['description-fr']
      ? { descriptionFr: String(meta.metadata['description-fr']).trim().slice(0, 1024) }
      : {}),
    ...(meta.license ? { license: String(meta.license) } : {}),
    ...(meta.compatibility ? { compatibility: String(meta.compatibility) } : {}),
  };
}

/** Writes a skill back as its SKILL.md. */
export function renderSkillFile(skill: Skill): string {
  const lines = [
    '---',
    `name: ${skill.name}`,
    `description: ${JSON.stringify(skill.description)}`,
    ...(skill.license ? [`license: ${JSON.stringify(skill.license)}`] : []),
    ...(skill.compatibility ? [`compatibility: ${JSON.stringify(skill.compatibility)}`] : []),
    'metadata:',
    `  family: ${skill.family}`,
    ...(skill.descriptionFr ? [`  description-fr: ${JSON.stringify(skill.descriptionFr)}`] : []),
    '---',
    '',
    skill.body,
    '',
  ];
  return lines.join('\n');
}

/** Every skill folder under `dir`: its SKILL.md and its other files. */
export function loadSkillFolders(dir: URL): Skill[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const root = new URL(`${d.name}/`, dir);
      const skill = parseSkillFile(readFileSync(new URL('SKILL.md', root), 'utf8'), d.name);
      const files: Record<string, string> = {};
      const walk = (rel: string) => {
        for (const entry of readdirSync(new URL(rel, root), { withFileTypes: true })) {
          const path = `${rel}${entry.name}`;
          if (entry.isDirectory()) walk(`${path}/`);
          else if (SKILL_FILE.test(path) && statSync(new URL(path, root)).size <= 100_000)
            files[path] = readFileSync(new URL(path, root), 'utf8');
        }
      };
      const here = readdirSync(root);
      for (const top of ['references', 'scripts', 'assets', 'examples'])
        if (here.includes(top)) walk(`${top}/`);
      // A third-party skill keeps its licence beside it (D-035).
      for (const licence of here.filter((f) => /^LICENSE(\.txt|\.md)?$/.test(f)))
        files[licence] = readFileSync(new URL(licence, root), 'utf8');
      return Object.keys(files).length ? { ...skill, files } : skill;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The first format (`## name · family`, `_description_`, body), still read from old template repositories. */
export function parseSkills(markdown: string): Skill[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [nameLine, ...rest] = section.split('\n');
      const descriptionIndex = rest.findIndex((l) => /^_.+_$/.test(l.trim()));
      const description = descriptionIndex >= 0 ? rest[descriptionIndex]!.trim().slice(1, -1) : '';
      const body = rest
        .slice(descriptionIndex + 1)
        .join('\n')
        .trim();
      const [name, family] = nameLine!.split('·').map((x) => x.trim());
      if (family !== 'safety' && family !== 'opinion' && family !== 'design')
        throw new Error(`Skill ${name} has no family (safety, opinion or design).`);
      return { name: name!, family, description, body };
    });
}

function checkSkills(catalog: Catalog): void {
  const known = new Set(catalog.skills.map((s) => s.name));
  for (const t of catalog.templates) {
    const missing = t.skills.filter((s) => !known.has(s));
    if (missing.length)
      throw new Error(`Template ${t.id} names unknown skills: ${missing.join(', ')}`);
  }
}

/** The templates and skills shipped with Pono (phase 6); read once, at start. */
export function loadCatalog(dir: URL = CATALOG_DIR): Catalog {
  const templates = JSON.parse(readFileSync(new URL('templates.json', dir), 'utf8')) as Template[];
  const skills = loadSkillFolders(new URL('skills/', dir));
  const catalog = {
    templates: templates.map((t) => ({ ...t, scope: 'pono' as const })),
    skills: skills.map((s) => ({ ...s, scope: 'pono' as const })),
  };
  checkSkills(catalog);
  return catalog;
}

/**
 * A template as launched: a variant takes its parent's stack, skills, needs and starter, then its
 * own on top. A parent that is gone leaves the variant as it is; a chain stops after three steps.
 */
export function resolveTemplate(templates: Template[], id: string): Template | undefined {
  const own = templates.find((t) => t.id === id);
  if (!own) return undefined;
  let resolved = own;
  let parentId = own.parent;
  for (let depth = 0; parentId && depth < 3; depth++) {
    const parent = templates.find((t) => t.id === parentId);
    if (!parent) break;
    resolved = {
      ...resolved,
      stack: resolved.stack.length ? resolved.stack : parent.stack,
      skills: [...new Set([...parent.skills, ...resolved.skills])],
      needs: [...new Set([...(parent.needs ?? []), ...(resolved.needs ?? [])])],
      ...(resolved.starter ? {} : parent.starter ? { starter: parent.starter } : {}),
      ...(resolved.demo ? {} : parent.demo ? { demo: parent.demo } : {}),
      ...(resolved.levels ? {} : parent.levels ? { levels: parent.levels } : {}),
    };
    parentId = parent.parent;
  }
  return resolved;
}

/** What a template brings, counted over every organization, with nothing of any one of them. */
export interface TemplateValue {
  launched: number;
  /** Projects of the template whose production answers. */
  live: number;
  /** Median minutes from the launch to the first dev server started; null before any. */
  minutesToPreview: number | null;
}

export async function templateValues(pool: Pool): Promise<Map<string, TemplateValue>> {
  const { rows } = await pool.query<{
    template: string;
    launched: string;
    live: string;
    minutes_to_preview: string | null;
  }>('SELECT template, launched, live, minutes_to_preview FROM template_values()');
  return new Map(
    rows.map((r) => [
      r.template,
      {
        launched: Number(r.launched),
        live: Number(r.live),
        minutesToPreview: r.minutes_to_preview === null ? null : Number(r.minutes_to_preview),
      },
    ]),
  );
}

/** The gallery: templates and variants, resolved, with their value; ordered by category. */
export async function templateGallery(pool: Pool, templates: Template[]) {
  const values = await templateValues(pool).catch(() => new Map<string, TemplateValue>());
  const none: TemplateValue = { launched: 0, live: 0, minutesToPreview: null };
  return templates
    .map((t) => ({ ...resolveTemplate(templates, t.id)!, value: values.get(t.id) ?? none }))
    .sort(
      (a, b) =>
        CATEGORIES.indexOf(a.category as Category) - CATEGORIES.indexOf(b.category as Category) ||
        Number(Boolean(a.parent)) - Number(Boolean(b.parent)) ||
        b.value.live - a.value.live ||
        a.id.localeCompare(b.id),
    );
}

// --- Validation of what an organization or the operator brings ---

const entryName = z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/);
const words = z.object({ fr: z.string().min(1).max(300), en: z.string().min(1).max(300) });

export const templateInput = z.strictObject({
  id: entryName,
  category: z.enum(CATEGORIES),
  parent: entryName.optional(),
  levels: z
    .array(z.enum(['guided', 'choosing', 'expert']))
    .min(1)
    .max(3)
    .optional(),
  needs: z.array(z.enum(TEMPLATE_NEEDS)).max(5).optional(),
  name: words,
  description: words,
  stack: z.array(z.string().min(1).max(40)).max(12),
  skills: z.array(entryName).max(30),
  starter: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .optional(),
});

export const skillInput = z.strictObject({
  name: z.string().max(64).regex(SKILL_NAME),
  family: z.enum(['safety', 'opinion', 'design']),
  description: z.string().min(10).max(1024),
  body: z.string().min(20).max(40_000),
  files: z
    .record(z.string().regex(SKILL_FILE), z.string().max(100_000))
    .refine((f) => Object.keys(f).length <= 40, 'At most 40 files.')
    .optional(),
  license: z.string().max(200).optional(),
  compatibility: z.string().max(500).optional(),
  descriptionFr: z.string().max(1024).optional(),
});

interface EntryRow {
  id: string;
  organization_id: string | null;
  kind: 'template' | 'skill';
  name: string;
  body: Template | Skill;
  sharing: Exclude<Scope, 'pono'>;
}

/**
 * The catalog an organization sees: Pono's files, then the operator's official entries, the shared
 * ones, and its own. Its own private entries never take the name of an official one.
 */
export async function catalogFor(
  pool: Pool,
  base: Catalog,
  organizationId: string,
): Promise<Catalog> {
  const { rows, locks } = await withOrganization(pool, organizationId, async (client) => ({
    rows: (
      await client.query<EntryRow>(
        "SELECT id, organization_id, kind, name, body, sharing FROM catalog_entries WHERE sharing <> 'refused' OR organization_id = pono_current_organization() ORDER BY sharing = 'official' DESC, name",
      )
    ).rows,
    locks: await skillLocks(client),
  }));
  const templates = new Map(base.templates.map((t) => [t.id, t]));
  const skills = new Map(base.skills.map((s) => [s.name, s]));
  for (const row of rows) {
    const visible = row.organization_id === organizationId || row.sharing !== 'refused';
    if (!visible) continue;
    if (row.kind === 'template') {
      const t = row.body as Template;
      if (!templates.has(t.id) || row.sharing === 'official')
        templates.set(t.id, { ...t, scope: row.sharing });
    } else {
      const s = row.body as Skill;
      const base = skills.get(s.name);
      if (!base || row.sharing === 'official') skills.set(s.name, { ...s, scope: row.sharing });
      // 114: the person's own version of a base skill replaces it for them, unless it is locked.
      else if (row.organization_id === organizationId && canVersion(base, locks))
        skills.set(s.name, { ...s, scope: row.sharing, basedOn: base.scope ?? 'pono' });
    }
  }
  return { templates: [...templates.values()], skills: [...skills.values()] };
}

export interface CatalogDeps {
  pool: Pool;
  catalog: Catalog;
  /** 114: to read a skill from the person's GitHub, with their own connection. */
  sealer?: Sealer;
  adapters?: { codeHosts: CodeHost[] };
  /** 118: how Pono reaches the public skills directory (a fake one in tests). */
  directoryFetch?: DirectoryFetch;
}

/** 114: the base skills the operator locked, and every safety skill, whatever the list says. */
export async function skillLocks(client: Client): Promise<Set<string>> {
  const raw = (await client.query<{ v: string | null }>('SELECT platform_skill_locks() AS v'))
    .rows[0]?.v;
  try {
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Whether the person may make their own version of this base skill (114). */
export const canVersion = (base: Skill, locks: Set<string>): boolean =>
  base.family !== 'safety' && !locks.has(base.name);

export interface SkillVersion {
  id: string;
  savedAt: string;
  savedBy: string | null;
}

/** The saves of the organization's own skill, newest first (114). */
export async function skillVersions(
  deps: CatalogDeps,
  actor: Actor,
  name: string,
): Promise<SkillVersion[]> {
  return withOrganization(deps.pool, actor.organizationId, async (client) =>
    (
      await client.query<{ id: string; saved_at: Date; login: string | null }>(
        `SELECT v.id, v.saved_at, v.saved_by_login AS login FROM catalog_versions v
         WHERE v.kind = 'skill' AND v.name = $1 ORDER BY v.saved_at DESC LIMIT 50`,
        [name],
      )
    ).rows.map((r) => ({ id: r.id, savedAt: r.saved_at.toISOString(), savedBy: r.login })),
  );
}

/** One earlier save of the skill, whole (114). */
export async function skillVersion(
  deps: CatalogDeps,
  actor: Actor,
  name: string,
  id: string,
): Promise<Skill> {
  const row = await withOrganization(deps.pool, actor.organizationId, async (client) =>
    z.string().uuid().safeParse(id).success
      ? (
          await client.query<{ body: Skill }>(
            "SELECT body FROM catalog_versions WHERE id = $1 AND kind = 'skill' AND name = $2",
            [id, name],
          )
        ).rows[0]
      : undefined,
  );
  if (!row) throw new AppError('catalog.not_found', 404, 'No such version.');
  return row.body;
}

/** Goes back to an earlier save: it becomes the newest one, the others stay (114). */
export async function restoreSkill(
  deps: CatalogDeps,
  actor: Actor,
  name: string,
  id: string,
): Promise<Skill> {
  const body = await skillVersion(deps, actor, name, id);
  const input = skillInput.safeParse(body);
  if (!input.success) throw new AppError('catalog.unreadable', 422, 'This version does not read.');
  return createSkill(deps, actor, input.data);
}

export interface ImportResult {
  imported: string[];
  problems: { path: string; message: string }[];
}

/**
 * Skills from a folder, a zip or a repository (114): every SKILL.md found starts a skill, its
 * folder's other files (references, scripts, assets…) come with it. What does not read is said,
 * by path; the rest is kept as the person's own skills.
 */
export async function importSkills(
  deps: CatalogDeps,
  actor: Actor,
  files: Record<string, string>,
): Promise<ImportResult> {
  const paths = Object.keys(files).map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
  const all = Object.fromEntries(Object.values(files).map((c, i) => [paths[i]!, c]));
  const roots = paths
    .filter((p) => p === 'SKILL.md' || p.endsWith('/SKILL.md'))
    .map((p) => p.slice(0, -'SKILL.md'.length))
    .slice(0, 30);
  const out: ImportResult = { imported: [], problems: [] };
  if (roots.length === 0)
    out.problems.push({ path: '', message: 'No SKILL.md: a skill is a folder with its SKILL.md.' });
  for (const root of roots) {
    try {
      const skill = parseSkillFile(all[`${root}SKILL.md`]!);
      const extra: Record<string, string> = {};
      for (const p of paths)
        if (p.startsWith(root) && p !== `${root}SKILL.md`) {
          const inner = p.slice(root.length);
          // A nested skill's files belong to it, not to this one.
          if (roots.some((r) => r !== root && r.startsWith(root) && p.startsWith(r))) continue;
          if (SKILL_FILE.test(inner) && all[p]!.length <= 100_000) extra[inner] = all[p]!;
        }
      const input = skillInput.safeParse({
        ...skill,
        ...(Object.keys(extra).length
          ? { files: Object.fromEntries(Object.entries(extra).slice(0, 40)) }
          : {}),
      });
      if (!input.success)
        throw new Error(
          input.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        );
      await createSkill(deps, actor, input.data);
      out.imported.push(skill.name);
    } catch (error) {
      out.problems.push({
        path: `${root}SKILL.md`,
        message: error instanceof AppError ? error.code : (error as Error).message,
      });
    }
  }
  return out;
}

/** « github.com/owner/repo », with « /tree/ref/path » or not (114). */
export function readGitHubLink(
  link: string,
): { fullName: string; ref: string | null; path: string } | null {
  const m =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([\w./-]+?))?\/?$/.exec(
      link.trim(),
    );
  if (!m) return null;
  const [owner, repo, rest] = [m[1]!, m[2]!, m[3]];
  if (!rest) return { fullName: `${owner}/${repo}`, ref: null, path: '' };
  const [ref, ...path] = rest.split('/');
  return {
    fullName: `${owner}/${repo}`,
    ref: ref!,
    path: path.join('/').replace(/\/SKILL\.md$/, ''),
  };
}

/**
 * Skills from a GitHub link, read with the person's own GitHub connection (114): the folder named
 * by the link when it holds a SKILL.md, else each of its folders that does.
 */
export async function importFromGitHub(
  deps: CatalogDeps,
  actor: Actor,
  link: string,
): Promise<ImportResult> {
  return importSkills(deps, actor, (await collectFromGitHub(deps, actor, link)).files);
}

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * The catalog's skills that fit a task (118), not on yet: each word of three letters or more found
 * in a skill's name counts three, in its descriptions one. At most three, the best first.
 */
export function suggestSkills<T extends Skill>(skills: T[], task: string, exclude: string[]): T[] {
  const words = [
    ...new Set(
      fold(task)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3),
    ),
  ];
  if (!words.length) return [];
  return skills
    .filter((s) => !exclude.includes(s.name) && s.family !== 'safety')
    .map((s) => {
      const name = fold(s.name);
      const text = fold(`${s.description} ${s.descriptionFr ?? ''}`);
      const score = words.reduce(
        (n, w) => n + (name.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0),
        0,
      );
      return { s, score };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.s);
}

/** What a skill would bring, read before importing it (118): nothing is saved, nothing runs. */
export interface SkillPreview {
  path: string;
  name: string | null;
  description: string | null;
  body: string | null;
  files: string[];
  /** Files under scripts/: Pono never runs them; the person reads them first. */
  scripts: string[];
  license: boolean;
  problem: string | null;
}

/** The skills found in a set of files, as they would be imported (118). */
export function previewSkills(files: Record<string, string>): SkillPreview[] {
  const paths = Object.keys(files);
  const roots = paths
    .filter((p) => p === 'SKILL.md' || p.endsWith('/SKILL.md'))
    .map((p) => p.slice(0, -'SKILL.md'.length))
    .slice(0, 30);
  return roots.map((root) => {
    const own = paths
      .filter((p) => p.startsWith(root) && p !== `${root}SKILL.md`)
      .filter((p) => !roots.some((r) => r !== root && r.startsWith(root) && p.startsWith(r)))
      .map((p) => p.slice(root.length))
      .sort();
    const base = {
      path: `${root}SKILL.md`,
      files: own,
      scripts: own.filter((f) => f.startsWith('scripts/')),
      license: own.some((f) => /^LICEN[CS]E(\.(md|txt))?$/i.test(f)),
    };
    try {
      const skill = parseSkillFile(files[`${root}SKILL.md`]!);
      return {
        ...base,
        name: skill.name,
        description: skill.description,
        body: skill.body.slice(0, 20_000),
        license: base.license || Boolean(skill.license),
        problem: null,
      };
    } catch (error) {
      return {
        ...base,
        name: null,
        description: null,
        body: null,
        problem: (error as Error).message,
      };
    }
  });
}

/** A GitHub link's skills, to read before importing (118). */
export async function previewFromGitHub(
  deps: CatalogDeps,
  actor: Actor,
  link: string,
): Promise<{ link: string; skills: SkillPreview[] }> {
  const { files, repositoryLicense } = await collectFromGitHub(deps, actor, link);
  return {
    link,
    skills: previewSkills(files).map((s) => ({ ...s, license: s.license || repositoryLicense })),
  };
}

/**
 * A directory skill's files, found in its repository (118): the directory names the repository
 * and the skill, so Pono looks in the usual folders until a SKILL.md answers.
 */
export async function previewFromDirectory(
  deps: CatalogDeps,
  actor: Actor,
  source: string,
  skill: string,
): Promise<{ link: string; skills: SkillPreview[] }> {
  const { host, credential } = await gitHubOf(deps, actor);
  const repository = await host.repository(credential, source);
  if (!repository) throw new AppError('project.repository_not_found', 404, 'No such repository.');
  for (const folder of skillFolders(skill)) {
    const path = folder ? `${folder}/SKILL.md` : 'SKILL.md';
    const text = await host
      .fileAt(credential, repository.fullName, path, repository.defaultBranch)
      .catch(() => null);
    if (!text) continue;
    if (!folder && !new RegExp(`^name:\\s*['"]?${skill}['"]?\\s*$`, 'm').test(text)) continue;
    const link = `https://github.com/${repository.fullName}${folder ? `/tree/${repository.defaultBranch}/${folder}` : ''}`;
    return previewFromGitHub(deps, actor, link);
  }
  throw new AppError('catalog.skill_not_found_in_repository', 404, 'No SKILL.md for this skill.');
}

async function gitHubOf(deps: CatalogDeps, actor: Actor) {
  if (!deps.sealer || !deps.adapters)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  const sealer = deps.sealer;
  const creds = await withOrganization(deps.pool, actor.organizationId, (client) =>
    activeCredentials(client, sealer, 'code_host'),
  );
  const host = deps.adapters.codeHosts.find((h) => creds.some((x) => x.provider === h.id));
  const credential = creds.find((x) => x.provider === host?.id)?.credential;
  if (!host || !credential)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  return { host, credential };
}

/** The files of the skills a GitHub link names (114), read with the person's connection. */
async function collectFromGitHub(
  deps: CatalogDeps,
  actor: Actor,
  link: string,
): Promise<{ files: Record<string, string>; repositoryLicense: boolean }> {
  const where = readGitHubLink(link);
  if (!where) throw new AppError('catalog.bad_link', 400, 'Expected a github.com link.');
  const { host, credential } = await gitHubOf(deps, actor);
  const repository = await host.repository(credential, where.fullName);
  if (!repository) throw new AppError('project.repository_not_found', 404, 'No such repository.');
  const ref = where.ref ?? repository.defaultBranch;
  const at = (p: string) => host.fileAt(credential, repository.fullName, p, ref).catch(() => null);
  const list = (p: string) =>
    host.listDirectory(credential, repository.fullName, p, ref).catch(() => [] as string[]);
  const folders = (p: string) =>
    host.listFolders(credential, repository.fullName, p, ref).catch(() => [] as string[]);
  const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
  const files: Record<string, string> = {};
  const take = async (root: string, prefix: string) => {
    const main = await at(join(root, 'SKILL.md'));
    if (!main) return false;
    files[join(prefix, 'SKILL.md')] = main;
    for (const top of ['references', 'scripts', 'assets', 'examples'])
      for (const f of (await list(join(root, top))).slice(0, 40)) {
        const content = await at(join(root, `${top}/${f}`));
        if (content !== null && content.length <= 100_000)
          files[join(prefix, `${top}/${f}`)] = content;
      }
    for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
      const content = await at(join(root, f));
      if (content) files[join(prefix, f)] = content;
    }
    return true;
  };
  if (!(await take(where.path, '')))
    for (const d of (await folders(where.path)).slice(0, 30)) await take(join(where.path, d), d);
  // 118: a skill often lives in a repository licensed at its root.
  let repositoryLicense = false;
  for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt'])
    if (!repositoryLicense && (await at(f))) repositoryLicense = true;
  return { files, repositoryLicense };
}

/** A private skill of the organization: opinion or design; safety stays Pono's. */
export async function createSkill(
  deps: CatalogDeps,
  actor: Actor,
  input: z.infer<typeof skillInput>,
): Promise<Skill> {
  if (input.family === 'safety')
    throw new AppError('catalog.safety_reserved', 403, 'Safety skills are Pono’s own.');
  const visible = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const existing = visible.skills.find((s) => s.name === input.name);
  const mine = existing && ['private', 'proposed', 'refused'].includes(existing.scope ?? '');
  if (existing && !mine && !existing.basedOn) {
    // 114: « Créer ma version » of a base skill, when it is not locked.
    const locks = await withOrganization(deps.pool, actor.organizationId, skillLocks);
    if (!canVersion(existing, locks))
      throw new AppError('catalog.locked', 403, 'This base skill is locked: it cannot be changed.');
  }
  await save(deps, actor, 'skill', input.name, input);
  return { ...input, scope: 'private' };
}

/** A private template; its skills must exist in what the organization sees. */
export async function createTemplate(
  deps: CatalogDeps,
  actor: Actor,
  input: z.infer<typeof templateInput>,
): Promise<Template> {
  const visible = await catalogFor(deps.pool, deps.catalog, actor.organizationId);
  const known = new Set(visible.skills.map((s) => s.name));
  const missing = input.skills.filter((s) => !known.has(s));
  if (missing.length)
    throw new AppError('skill.not_found', 404, 'No such skill.', { skills: missing });
  const existing = visible.templates.find((t) => t.id === input.id);
  if (existing && existing.scope !== 'private' && existing.scope !== 'refused')
    throw new AppError('catalog.name_taken', 409, 'A template of that name exists.');
  await save(deps, actor, 'template', input.id, input);
  const { starter, ...rest } = input;
  return { ...rest, ...(starter ? { starter } : {}), scope: 'private' };
}

async function save(
  deps: CatalogDeps,
  actor: Actor,
  kind: 'template' | 'skill',
  name: string,
  body: unknown,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `INSERT INTO catalog_entries (organization_id, kind, name, body, sharing, created_by)
       VALUES ($1, $2, $3, $4, 'private', $5)
       ON CONFLICT (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, name)
       DO UPDATE SET body = excluded.body, sharing = 'private', updated_at = now()`,
      [actor.organizationId, kind, name, JSON.stringify(body), actor.personId],
    );
    // 114: every save is kept, to read it again and go back to it.
    await client.query(
      `INSERT INTO catalog_versions (organization_id, kind, name, body, saved_by, saved_by_login)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [actor.organizationId, kind, name, JSON.stringify(body), actor.personId, actor.login],
    );
    await record(client, {
      organizationId: actor.organizationId,
      action: `catalog.${kind}_saved`,
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { name },
    });
  });
}

/** Asks the operator to share an entry with everyone; it stays private until approved. */
export async function proposeSharing(
  deps: CatalogDeps,
  actor: Actor,
  kind: 'template' | 'skill',
  name: string,
): Promise<void> {
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const updated = await client.query(
      "UPDATE catalog_entries SET sharing = 'proposed', updated_at = now() WHERE organization_id = $1 AND kind = $2 AND name = $3 AND sharing IN ('private', 'refused')",
      [actor.organizationId, kind, name],
    );
    if (!updated.rowCount) throw new AppError('catalog.not_found', 404, 'No such private entry.');
    await record(client, {
      organizationId: actor.organizationId,
      action: 'catalog.sharing_proposed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { kind, name },
    });
  });
}

async function remove(
  deps: CatalogDeps,
  actor: Actor,
  kind: 'template' | 'skill',
  name: string,
): Promise<void> {
  const deleted = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const gone = await client.query(
      'DELETE FROM catalog_entries WHERE organization_id = $1 AND kind = $2 AND name = $3',
      [actor.organizationId, kind, name],
    );
    // 114: its saves go with it; a new version starts a new history.
    if (gone.rowCount)
      await client.query(
        'DELETE FROM catalog_versions WHERE organization_id = $1 AND kind = $2 AND name = $3',
        [actor.organizationId, kind, name],
      );
    return gone;
  });
  if (!deleted.rowCount) throw new AppError('catalog.not_found', 404, 'No such private entry.');
}

/** A template repository's description: `pono-template.yaml` and `.pono/skills/*.md`. */
export function readTemplateRepository(
  repository: string,
  templateFile: string,
  skillFiles: string[],
): { template: z.infer<typeof templateInput>; skills: Skill[] } {
  let raw: unknown;
  try {
    raw = parseYaml(templateFile);
  } catch {
    throw new AppError('catalog.unreadable', 422, 'pono-template.yaml is not YAML.');
  }
  const parsed = templateInput.safeParse({ ...(raw as object), starter: repository });
  if (!parsed.success)
    throw new AppError('catalog.unreadable', 422, 'pono-template.yaml does not read.', {
      problems: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  const skills = skillFiles.flatMap((content) => {
    try {
      return content.trimStart().startsWith('---')
        ? [parseSkillFile(content)]
        : parseSkills(content);
    } catch (error) {
      throw new AppError('catalog.unreadable', 422, (error as Error).message);
    }
  });
  for (const s of skills) {
    const ok = skillInput.safeParse(s);
    if (!ok.success)
      throw new AppError('catalog.unreadable', 422, `Skill ${s.name} does not read.`, {
        problems: ok.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
  }
  return { template: parsed.data, skills };
}

const kindOf = (raw: string): 'template' | 'skill' => {
  if (raw === 'templates') return 'template';
  if (raw === 'skills') return 'skill';
  throw new AppError('route.not_found', 404, 'No such route.');
};

const card = ({ name, family, description, descriptionFr, scope, files, basedOn }: Skill) => ({
  name,
  family,
  description,
  ...(descriptionFr ? { descriptionFr } : {}),
  scope,
  ...(basedOn ? { basedOn } : {}),
  files: Object.keys(files ?? {}),
});

/** `/v1/catalog/*`: the same catalog for the console and the agents. */
export function catalogRoutes(deps: CatalogDeps): Hono<AppEnv> {
  const of = (actor: Actor) => catalogFor(deps.pool, deps.catalog, actor.organizationId);
  return (
    new Hono<AppEnv>()
      .get('/templates', async (c) =>
        c.json({
          categories: CATEGORIES,
          templates: await templateGallery(deps.pool, (await of(c.var.actor)).templates),
        }),
      )
      .get('/skills', async (c) => c.json({ skills: (await of(c.var.actor)).skills.map(card) }))
      // 118: before « /skills/:name », or « directory » would be read as a skill's name.
      .get('/skills/directory', async (c) => {
        const q = c.req.query('q') ?? '';
        try {
          const results = await searchDirectory(deps.directoryFetch ?? fetch, q);
          return c.json({ results, available: true });
        } catch {
          // An outage of the directory is said; the other ways to import still work.
          return c.json({ results: [], available: false });
        }
      })
      .get('/skills/:name', async (c) => {
        const skill = (await of(c.var.actor)).skills.find((s) => s.name === c.req.param('name'));
        if (!skill) throw new AppError('skill.not_found', 404, 'No such skill.');
        // 114: whether it is the person's own, and whether a base one may get their version.
        const mine = ['private', 'proposed', 'refused'].includes(skill.scope ?? '');
        const locks = await withOrganization(deps.pool, c.var.actor.organizationId, skillLocks);
        const base = deps.catalog.skills.find((b) => b.name === skill.name);
        return c.json({
          skill,
          mine,
          locked: !mine && !canVersion(skill, locks),
          hasBase: Boolean(base),
        });
      })
      .get('/skills/:name/versions', async (c) =>
        c.json({ versions: await skillVersions(deps, c.var.actor, c.req.param('name')) }),
      )
      .get('/skills/:name/versions/:id', async (c) =>
        c.json({
          skill: await skillVersion(deps, c.var.actor, c.req.param('name'), c.req.param('id')),
        }),
      )
      .post('/skills/:name/restore', async (c) => {
        const body = z
          .object({ id: z.string().uuid() })
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a version id.');
        return c.json({
          skill: await restoreSkill(deps, c.var.actor, c.req.param('name'), body.data.id),
        });
      })
      .post('/skills/import', async (c) => {
        const body = z
          .object({
            files: z
              .record(z.string().max(300), z.string().max(100_000))
              .refine((f) => Object.keys(f).length <= 400, 'At most 400 files.'),
          })
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected files by path.');
        return c.json(await importSkills(deps, c.var.actor, body.data.files));
      })
      .post('/skills/preview', async (c) => {
        const body = z
          .union([
            z.object({ link: z.string().min(10).max(400) }),
            z.object({
              source: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
              skill: z.string().regex(/^[\w.-]+$/),
            }),
          ])
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success)
          throw new AppError(
            'request.invalid',
            400,
            'Expected a GitHub link or a directory skill.',
          );
        return c.json(
          'link' in body.data
            ? await previewFromGitHub(deps, c.var.actor, body.data.link)
            : await previewFromDirectory(deps, c.var.actor, body.data.source, body.data.skill),
        );
      })
      .post('/skills/import-github', async (c) => {
        const body = z
          .object({ link: z.string().min(10).max(400) })
          .safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a GitHub link.');
        return c.json(await importFromGitHub(deps, c.var.actor, body.data.link));
      })
      .post('/skills', async (c) => {
        const body = skillInput.safeParse(await c.req.json().catch(() => null));
        if (!body.success)
          throw new AppError('request.invalid', 400, 'Expected name, family, description, body.');
        return c.json({ skill: await createSkill(deps, c.var.actor, body.data) }, 201);
      })
      .post('/templates', async (c) => {
        const body = templateInput.safeParse(await c.req.json().catch(() => null));
        if (!body.success) throw new AppError('request.invalid', 400, 'Expected a template.');
        return c.json({ template: await createTemplate(deps, c.var.actor, body.data) }, 201);
      })
      .post('/:kind/:name/share', async (c) => {
        await proposeSharing(deps, c.var.actor, kindOf(c.req.param('kind')), c.req.param('name'));
        return c.body(null, 204);
      })
      .delete('/:kind/:name', async (c) => {
        await remove(deps, c.var.actor, kindOf(c.req.param('kind')), c.req.param('name'));
        return c.body(null, 204);
      })
  );
}
