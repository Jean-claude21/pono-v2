import { readdirSync, readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  ACTIONS,
  maxLevelOf,
  measureOf,
  OPS,
  type LoopAction,
  type PathOp,
} from '../measures/catalog.js';

/**
 * Loops as data (123, D-128). A loop is a path: a measure, a condition, a window, a rhythm, an
 * action. Pono's own loops are files in `catalog/paths/`; the person's are rows of `loop_paths`.
 * Both go through the same engine and the same levels. This file imports no feature: the loops,
 * the engine and the chat cards all read it.
 */

export type LoopLevel = 'observe' | 'propose' | 'act_window' | 'act_alone';
export const LEVELS: readonly LoopLevel[] = ['observe', 'propose', 'act_window', 'act_alone'];

/** What fires a loop: a value, a change against the windows before, an event, or all of several. */
export type Condition =
  | { kind: 'value'; measure?: string | undefined; op: PathOp; value: number }
  | {
      kind: 'change';
      measure?: string | undefined;
      direction: 'down' | 'up';
      /** By how much, in percent of the average of the windows before. */
      percent: number;
      /** How many windows before make the average (7: the week before yesterday). */
      compare: number;
      /** Under this average, a change is noise. */
      min: number;
    }
  | { kind: 'event'; signal: string; count: number }
  | { kind: 'all'; of: Condition[] };

const simple = z.union([
  z.object({
    kind: z.literal('value'),
    measure: z.string().optional(),
    op: z.enum(OPS as [PathOp, ...PathOp[]]),
    value: z.number().finite(),
  }),
  z.object({
    kind: z.literal('change'),
    measure: z.string().optional(),
    direction: z.enum(['down', 'up']),
    percent: z.number().positive().max(10_000),
    compare: z.number().int().min(1).max(12).default(1),
    min: z.number().min(0).default(0),
  }),
  z.object({
    kind: z.literal('event'),
    signal: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/u),
    count: z.number().int().min(1).max(10_000).default(1),
  }),
]);
export const conditionSchema: z.ZodType<Condition> = z.union([
  simple,
  z.object({ kind: z.literal('all'), of: z.array(simple).min(2).max(4) }),
]) as z.ZodType<Condition>;

export type Rhythm = 'hourly' | 'daily' | 'weekly' | 'event';
type Words = { fr: string; en: string };

export interface Loop {
  id: string;
  /** Pono's own loop (a catalogue file), or one the person wrote. */
  builtin: boolean;
  name: Words;
  /** What the source says, for « Quand <outil> dit que … » ({n}: the threshold). */
  says: Words | null;
  test: Words | null;
  measure: string;
  windowDays: number;
  condition: Condition;
  /** The number the person may move: the condition's percent, count or value, and its bounds. */
  adjust?: { unit: 'percent' | 'count' | 'score'; min: number; max: number } | undefined;
  rhythm: Rhythm;
  /** When a daily or weekly loop reads (UTC), for the ones that read at a set hour. */
  at?: { hour?: number | undefined; weekday?: number | undefined } | undefined;
  /** Where it reads, as a kind of connection; `pono` for Pono's own records. */
  source: string;
  /** The signals it owns: the event it watches, or the one it raises. */
  kinds: string[];
  /** The kind it raises when the engine finds its condition true. */
  signal: string;
  /** The title of what it raises, in both languages, with the figures ({change}, {measured}, {<measure>}). */
  title?: Words | undefined;
  /** The weekly proposal kind it replaced (120), to read the proposals made before. */
  proposal?: string | undefined;
  /** Reads a project only where the person let its tool signal (052, the visits loop). */
  optIn?: boolean | undefined;
  action: LoopAction;
  /** 125: the tool it calls, when its action is `call`. */
  call?: ActionCall | undefined;
  reversible: boolean;
  maxLevel: LoopLevel;
  defaultLevel: LoopLevel;
  criteria: string[];
  projects: string[] | null;
}

const words = z.object({ fr: z.string().min(1).max(200), en: z.string().min(1).max(200) });

/**
 * A call to a tool of one of the person's MCP servers (125). Arguments may name `{project}`,
 * `{site}` (the production address) and `{title}` (what the loop raised).
 */
export const callSchema = z.object({
  server: z.string().trim().min(1).max(80),
  tool: z.string().trim().min(1).max(120),
  arguments: z.record(z.string(), z.unknown()).default({}),
});
export type ActionCall = z.infer<typeof callSchema>;

const fileSchema = z.object({
  order: z.number().int(),
  name: words,
  says: words,
  test: words,
  measure: z.string(),
  window: z.number().int().min(1).max(90).default(1),
  when: conditionSchema,
  adjust: z
    .object({ unit: z.enum(['percent', 'count', 'score']), min: z.number(), max: z.number() })
    .optional(),
  rhythm: z.enum(['hourly', 'daily', 'weekly', 'event']),
  at: z
    .object({
      hour: z.number().int().min(0).max(23).optional(),
      weekday: z.number().int().min(0).max(6).optional(),
    })
    .optional(),
  signal: z.string().optional(),
  title: z.object({ fr: z.string().max(200), en: z.string().max(200) }).optional(),
  proposal: z.string().optional(),
  opt_in: z.boolean().optional(),
  level: z.enum(LEVELS as [LoopLevel, ...LoopLevel[]]).default('observe'),
  action: z.enum(Object.keys(ACTIONS) as [LoopAction, ...LoopAction[]]),
  call: callSchema.optional(),
  criteria: z.array(z.string().min(1).max(200)).min(1).max(5),
});

/** Reads one catalogue file, checked: its measure exists, its action is known. */
export function readPathFile(id: string, text: string): Loop & { order: number } {
  const f = fileSchema.parse(parseYaml(text));
  const measure = measureOf(f.measure);
  if (!measure) throw new Error(`catalog/paths/${id}: no measure « ${f.measure} »`);
  return {
    order: f.order,
    id,
    builtin: true,
    name: f.name,
    says: f.says,
    test: f.test,
    measure: f.measure,
    windowDays: f.window,
    condition: f.when,
    adjust: f.adjust,
    rhythm: f.rhythm,
    at: f.at,
    source: measure.source,
    kinds: [f.when.kind === 'event' ? f.when.signal : (f.signal ?? `path:${id}`)],
    signal: f.when.kind === 'event' ? f.when.signal : (f.signal ?? `path:${id}`),
    title: f.title,
    proposal: f.proposal,
    optIn: f.opt_in,
    action: f.action,
    call: f.call,
    reversible: ACTIONS[f.action].reversible,
    maxLevel: maxLevelOf(measure.via, f.action),
    defaultLevel: f.level,
    criteria: f.criteria,
    projects: null,
  };
}

const DIR = new URL('../../../catalog/paths/', import.meta.url);
let catalogue: Loop[] | null = null;
/** Pono's own loops, read once from `catalog/paths`, in their order. */
export function catalogLoops(): Loop[] {
  catalogue ??= readdirSync(DIR)
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => readPathFile(f.slice(0, -'.yaml'.length), readFileSync(new URL(f, DIR), 'utf8')))
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...l }) => l);
  return catalogue;
}

/** The number a loop's threshold moves, read from its condition. */
export function thresholdOf(c: Condition): number | null {
  if (c.kind === 'change') return c.percent;
  if (c.kind === 'event') return c.count;
  if (c.kind === 'value') return c.value;
  return null;
}

/** The condition with the person's threshold in place of the file's. */
export function withThreshold(c: Condition, t: number | null): Condition {
  if (t === null) return c;
  if (c.kind === 'change') return { ...c, percent: t };
  if (c.kind === 'event') return { ...c, count: t };
  if (c.kind === 'value') return { ...c, value: t };
  return c;
}

/** The measures a condition reads (the loop's own, unless a part names another). */
export function measuresOf(c: Condition, own: string): string[] {
  if (c.kind === 'all') return [...new Set(c.of.flatMap((x) => measuresOf(x, own)))];
  if (c.kind === 'event') return [];
  return [c.measure ?? own];
}

export interface PathRow {
  id: string;
  name: string;
  measure: string;
  projects: string[] | null;
  window_days: number;
  op: PathOp;
  value: number;
  condition: Condition | null;
  rhythm: 'hourly' | 'daily' | 'weekly';
  action: string;
  call: ActionCall | null;
  criteria: string[];
  enabled: boolean;
}

export const PATH_COLUMNS = `id, name, measure, projects, window_days, op, value::float8 AS value,
  condition, rhythm, action, call, criteria, enabled`;

/** A path the person wrote, as a loop. */
export function pathLoop(r: PathRow): Loop {
  const measure = measureOf(r.measure);
  const action: LoopAction =
    r.action === 'call' && r.call
      ? 'call'
      : r.action in ACTIONS
        ? (r.action as LoopAction)
        : 'task';
  const condition: Condition = r.condition ?? { kind: 'value', op: r.op, value: r.value };
  const signal = condition.kind === 'event' ? condition.signal : `path:${r.id}`;
  return {
    id: r.id,
    builtin: false,
    name: { fr: r.name, en: r.name },
    says: null,
    test: null,
    measure: r.measure,
    windowDays: r.window_days,
    condition,
    rhythm: condition.kind === 'event' ? 'event' : r.rhythm,
    source: measure?.source ?? 'pono',
    kinds: [signal],
    signal,
    action,
    call: r.call ?? undefined,
    reversible: ACTIONS[action].reversible,
    maxLevel: maxLevelOf(measure?.via ?? 'pono', action),
    defaultLevel: 'propose',
    criteria: r.criteria.length ? r.criteria : [`« ${r.name} » no longer holds`],
    projects: r.projects,
  };
}

/** Fills a title's figures: {change}, {measured}, and any {<measure id>}. */
export function fill(template: string, figures: Record<string, number>): string {
  return template.replace(/\{([a-z_.]+)\}/gu, (all, key: string) =>
    key in figures ? String(Math.round(figures[key]! * 10) / 10) : all,
  );
}
