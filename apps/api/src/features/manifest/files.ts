import { parse as parseYaml, stringify } from 'yaml';
import { z } from 'zod';
import type { Manifest } from './domain.js';

/**
 * The project's files Pono reads (115, D-119): what the project is (`pono.yaml`), where it goes
 * (`.pono/plan.yaml`), who it is for (`PRODUCT.md`) and how an agent works in it (`AGENTS.md`).
 * They live in the person's repository; Pono reads them when asked and proposes every change in a
 * pull request, never on the production branch.
 */

export const PLAN_PATH = '.pono/plan.yaml';
export const BRIEF_PATH = 'PRODUCT.md';
export const AGENTS_PATH = 'AGENTS.md';
export const PLAN_SCHEMA_URL = 'https://pono.kete.digital/v1/schema/plan-1.json';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A day, as YYYY-MM-DD.');
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/, 'Lowercase letters, digits and dashes.');

const task = z.strictObject({
  id,
  title: z.string().min(1).max(200),
  /** The use case of the brief this task serves (124: the build follows the brief). */
  use_case: z.string().min(1).max(200).optional(),
  criteria: z.array(z.string().min(1).max(300)).max(20).optional(),
  not_before: day.optional(),
  due: day.optional(),
  /** Tasks of the same plan that must be done first. */
  after: z.array(id).max(20).optional(),
  /** The ticket where the work is discussed (the issue number). */
  issue: z.number().int().positive().optional(),
});

const phase = z.strictObject({
  id,
  title: z.string().min(1).max(120),
  /** 132: what changes for the person once this phase is done. */
  outcome: z.string().min(1).max(500).optional(),
  /** 132: what the app does, one sentence each (« Quand … alors l'app … »). */
  features: z.array(z.string().min(1).max(300)).max(40).optional(),
  /** 132: measurable criteria checked before moving to the next phase. */
  exit: z.array(z.string().min(1).max(300)).max(20).optional(),
  /** 132: the services to link during this phase. */
  tools: z.array(z.string().min(1).max(80)).max(20).optional(),
  milestone: day.optional(),
  tasks: z.array(task).max(200).optional(),
});

export const planSchema = z.strictObject({
  version: z.literal(1),
  goal: z.string().min(1).max(300).optional(),
  /** 132: the phase running now; its tasks are open, the later ones only planned. */
  current: id.optional(),
  phases: z.array(phase).max(30),
});

export type Plan = z.infer<typeof planSchema>;

/** A problem in a file: its place, a message for agents, and a code the console says in words. */
export interface FileProblem {
  path: string;
  message: string;
  code?:
    | 'file.not_yaml'
    | 'plan.twice'
    | 'plan.unknown_task'
    | 'plan.waits_itself'
    | 'plan.due_before_start';
  task?: string;
}

export type FileReading<T> = { ok: true; value: T } | { ok: false; problems: FileProblem[] };

/**
 * Reads `.pono/plan.yaml`: the schema, then what a schema cannot say — every id once, every `after`
 * names a task of the plan, no two tasks waiting for each other.
 */
export function readPlan(content: string): FileReading<Plan> {
  let raw: unknown;
  try {
    raw = parseYaml(content);
  } catch (error) {
    return {
      ok: false,
      problems: [
        {
          path: '',
          message: `Not YAML: ${(error as Error).message.split('\n')[0]}`,
          code: 'file.not_yaml',
        },
      ],
    };
  }
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      problems: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  const problems: FileProblem[] = [];
  const tasks = parsed.data.phases.flatMap((p, pi) =>
    (p.tasks ?? []).map((t, ti) => ({ t, at: `phases.${pi}.tasks.${ti}` })),
  );
  const ids = new Set<string>();
  for (const { t, at } of tasks) {
    if (ids.has(t.id))
      problems.push({
        path: `${at}.id`,
        message: `« ${t.id} » is used twice.`,
        code: 'plan.twice',
        task: t.id,
      });
    ids.add(t.id);
    if (t.not_before && t.due && t.due < t.not_before)
      problems.push({
        path: `${at}.due`,
        message: 'Due before it may start.',
        code: 'plan.due_before_start',
        task: t.id,
      });
  }
  for (const { t, at } of tasks)
    for (const a of t.after ?? [])
      if (!ids.has(a))
        problems.push({
          path: `${at}.after`,
          message: `No task « ${a} » here.`,
          code: 'plan.unknown_task',
          task: a,
        });
  const waits = new Map(tasks.map(({ t }) => [t.id, t.after ?? []]));
  const cycle = (start: string): boolean => {
    const seen = new Set<string>();
    const walk = (x: string): boolean =>
      (waits.get(x) ?? []).some((y) => y === start || (!seen.has(y) && (seen.add(y), walk(y))));
    return walk(start);
  };
  for (const { t, at } of tasks)
    if (cycle(t.id))
      problems.push({
        path: `${at}.after`,
        message: `« ${t.id} » waits for itself.`,
        code: 'plan.waits_itself',
        task: t.id,
      });
  return problems.length ? { ok: false, problems } : { ok: true, value: parsed.data };
}

export function writePlan(plan: Plan): string {
  return `# yaml-language-server: $schema=${PLAN_SCHEMA_URL}\n# The plan of this project: phases, tasks, dates. The work is discussed in the tickets.\n${stringify(planSchema.parse(plan), { lineWidth: 100 })}`;
}

export function planJsonSchema(): Record<string, unknown> {
  return {
    $id: PLAN_SCHEMA_URL,
    title: 'Pono plan (.pono/plan.yaml)',
    ...z.toJSONSchema(planSchema, { io: 'input' }),
  };
}

/** A first plan, for a project that has none: one phase to fill. */
export function starterPlan(goal?: string): Plan {
  return {
    version: 1,
    ...(goal ? { goal } : {}),
    phases: [{ id: 'first', title: 'First version', tasks: [] }],
  };
}

/** The sections of `PRODUCT.md`, by their headings, for the « Visuel » reading. */
export function readBrief(content: string): { title: string | null; sections: Section[] } {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let title: string | null = null;
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of lines) {
    const h1 = /^#\s+(.+)$/.exec(line);
    const h2 = /^#{2,3}\s+(.+)$/.exec(line);
    if (h1 && title === null && !current) title = h1[1]!.trim();
    else if (h2) {
      current = { heading: h2[1]!.trim(), body: '' };
      sections.push(current);
    } else if (current) current.body += `${line}\n`;
    else if (line.trim() && !line.startsWith('>')) {
      current = { heading: '', body: `${line}\n` };
      sections.push(current);
    }
  }
  return {
    title,
    sections: sections
      .map((s) => ({ ...s, body: s.body.trim() }))
      .filter((s) => s.body || s.heading),
  };
}

export interface Section {
  heading: string;
  body: string;
}

/** A first brief, with the questions it must answer (123 fills it from the conversation). */
export function starterBrief(name: string): string {
  return [
    `# ${name}`,
    '',
    '> The brief of this project: who it is for and what it must do. Agents read it before any change.',
    '',
    '## For whom',
    '',
    '## The problem',
    '',
    '## Use cases',
    '',
    '## Features',
    '',
    '- Must have:',
    '- Later:',
    '- Never:',
    '',
    '## Success',
    '',
    '## Limits',
    '',
  ].join('\n');
}

/**
 * The `AGENTS.md` Pono proposes (115): short, only what the repository does not already say —
 * where the truth lives, how to run it, the rules that are not visible in the code. Every coding
 * agent reads this file; `CLAUDE.md` may point to it.
 */
export function agentsFile(manifest: Manifest | null, name: string): string {
  const dev = manifest?.dev;
  const skills = manifest?.skills?.use ?? [];
  return [
    `# ${manifest?.name ?? name}`,
    '',
    'Instructions for coding agents (Claude Code, Codex, Gemini, Copilot…). Keep it short.',
    '',
    '## Where things are',
    '',
    `- \`${BRIEF_PATH}\`: who this project is for and what it must do. Read it first.`,
    `- \`${PLAN_PATH}\`: the plan — phases, tasks, criteria, dates. Work on the task you were given.`,
    '- `pono.yaml`: the project for Pono (environments, skills, release files). Identifiers only.',
    ...(manifest?.skills?.local
      ? [`- \`${manifest.skills.local}\`: this project's own skills.`]
      : []),
    '',
    '## How to run it',
    '',
    ...(dev
      ? [
          ...(dev.install ? [`- Install: \`${dev.install}\``] : []),
          `- Run: \`${dev.command}\` (port ${dev.port})`,
        ]
      : ['- See README.md.']),
    '',
    '## Rules',
    '',
    '- Never write a secret in a file, a commit or a message; keys live in the hosting variables.',
    '- One branch and one pull request per task; never push to the production branch.',
    '- A task is done when its criteria are met and shown (a test, a capture).',
    ...(skills.length
      ? [`- Follow the skills of this project, read through Pono: ${skills.join(', ')}.`]
      : []),
    '',
  ].join('\n');
}

/** What the person sees of `pono.yaml`, one sentence a section (« Visuel »). */
export type ManifestLine = { key: string; values: Record<string, string> };

export function manifestLines(m: Manifest): ManifestLine[] {
  const out: ManifestLine[] = [];
  out.push({
    key: 'identity',
    values: {
      name: m.name,
      template: m.template ?? '',
      agent: m.agent ?? '',
      stack: m.stack ?? '',
    },
  });
  const prod = m.environments?.production;
  if (prod)
    out.push({
      key: 'production',
      values: {
        branch: prod.branch ?? '',
        hosting: prod.hosting ?? '',
        url: prod.url ?? '',
      },
    });
  const dev = m.environments?.development;
  if (dev) out.push({ key: 'development', values: { branch: dev.branch ?? '' } });
  if (m.database)
    out.push({
      key: 'database',
      values: { provider: m.database.provider, project: m.database.project },
    });
  if (m.skills)
    out.push({
      key: 'skills',
      values: {
        use: String(m.skills.use?.length ?? 0),
        off: String(m.skills.off?.length ?? 0),
        local: m.skills.local ?? '',
      },
    });
  if (m.release)
    out.push({
      key: 'release',
      values: {
        migrations: String(m.release.migrations?.length ?? 0),
        destructions: String(m.release.declared_destructions?.length ?? 0),
        demo: m.release.demo ? 'yes' : '',
      },
    });
  if (m.rules?.release) out.push({ key: 'rules', values: { release: m.rules.release } });
  if (m.analytics)
    out.push({
      key: 'analytics',
      values: { provider: m.analytics.provider, site: m.analytics.website },
    });
  if (m.dev)
    out.push({
      key: 'dev',
      values: { command: m.dev.command, port: String(m.dev.port), install: m.dev.install ?? '' },
    });
  if (m.mcp?.length) out.push({ key: 'mcp', values: { list: m.mcp.join(', ') } });
  return out;
}
