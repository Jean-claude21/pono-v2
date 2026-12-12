/**
 * The measures catalogue (121, D-126): every number a loop can watch, declared once. A measure says
 * which kind of tool it reads (its source), how it reads it (via), and its unit. A loop the person
 * writes is a path over one measure; Pono checks here whether it can read it before storing it.
 *
 * This file imports nothing from the other features: the loops read it without a cycle. The measures
 * a declared tool brings (124) join the built-in ones here.
 */
import { declaredTools, type Reading } from './tools.js';

/** How Pono reads a measure: the tool's own MCP first, its API next, an aggregator last, or its own records. */
export type MeasureVia = 'mcp' | 'api' | 'aggregator' | 'pono';

export type LoopLevelCap = 'observe' | 'propose' | 'act_window' | 'act_alone';

export interface MeasureDef {
  id: string;
  /** The kind of connection it needs; `pono` needs none (Pono's own records). */
  source: string;
  via: MeasureVia;
  unit: 'count' | 'percent' | 'score';
  /** Whether it counts over the path's window (otherwise it is read as it is now). */
  windowed: boolean;
  name: { fr: string; en: string };
  /** A declared tool's measure (124): the tool that brings it, and how it is read. */
  provider?: string;
  read?: Reading;
}

/** The measures Pono reads itself or through its built-in connectors. */
export const MEASURES: readonly MeasureDef[] = [
  {
    id: 'sales.count',
    source: 'sales',
    via: 'api',
    unit: 'count',
    windowed: true,
    name: { fr: 'Ventes', en: 'Sales' },
  },
  {
    id: 'visits.count',
    source: 'analytics',
    via: 'api',
    unit: 'count',
    windowed: true,
    name: { fr: 'Visites', en: 'Visits' },
  },
  {
    id: 'visitors.count',
    source: 'analytics',
    via: 'api',
    unit: 'count',
    windowed: true,
    name: { fr: 'Visiteurs', en: 'Visitors' },
  },
  {
    id: 'errors.count',
    source: 'errors',
    via: 'pono',
    unit: 'count',
    windowed: true,
    name: { fr: 'Erreurs en production', en: 'Production errors' },
  },
  {
    id: 'site.down',
    source: 'hosting',
    via: 'pono',
    unit: 'count',
    windowed: false,
    name: { fr: 'Site injoignable', en: 'Site unreachable' },
  },
  {
    id: 'deploys.failed',
    source: 'hosting',
    via: 'pono',
    unit: 'count',
    windowed: true,
    name: { fr: 'Déploiements échoués', en: 'Failed deploys' },
  },
  {
    id: 'ci.failed',
    source: 'code_host',
    via: 'pono',
    unit: 'count',
    windowed: true,
    name: { fr: 'Vérifications échouées', en: 'Failed checks' },
  },
  {
    id: 'dependencies.flaws',
    source: 'code_host',
    via: 'pono',
    unit: 'count',
    windowed: false,
    name: { fr: 'Failles dans les dépendances', en: 'Dependency flaws' },
  },
  {
    id: 'releases.broken',
    source: 'hosting',
    via: 'pono',
    unit: 'count',
    windowed: true,
    name: { fr: 'Mises en ligne cassées', en: 'Broken releases' },
  },
  {
    id: 'tasks.to_decide',
    source: 'pono',
    via: 'pono',
    unit: 'count',
    windowed: false,
    name: { fr: 'Tâches à valider', en: 'Tasks to review' },
  },
];

/** Every measure: the built-in ones, then those each declared tool brings. */
export const allMeasures = (): MeasureDef[] => [
  ...MEASURES,
  ...declaredTools().flatMap((t) =>
    t.measures.map((m): MeasureDef => ({
      id: m.id,
      source: t.kind,
      via: 'mcp' in m.read ? 'mcp' : 'api',
      unit: m.unit,
      windowed: m.windowed,
      name: m.name,
      provider: t.id,
      read: m.read,
    })),
  ),
];

export const measureOf = (id: string): MeasureDef | undefined =>
  allMeasures().find((m) => m.id === id);

/**
 * What a loop may do (121): its action, whether it can be undone, and so how far it may go alone.
 * A path makes tasks; rolling back stays the release loop's own answer (083).
 */
export const ACTIONS = {
  task: { reversible: false },
  rollback: { reversible: true },
  // 125: a tool of one of the person's MCP servers; its server's right (read, propose, act) still applies.
  call: { reversible: false },
} as const;
export type LoopAction = keyof typeof ACTIONS;

/**
 * The highest level a loop may reach given how it reads (121, aggregator rule 3): what comes
 * through an aggregator is read through a third party, so Pono only proposes from it.
 */
export function maxLevelOf(via: MeasureVia, action: LoopAction): LoopLevelCap {
  if (via === 'aggregator') return 'propose';
  return ACTIONS[action].reversible ? 'act_alone' : 'act_window';
}

export type PathOp = 'eq' | 'lt' | 'lte' | 'gt' | 'gte';
export const OPS: readonly PathOp[] = ['eq', 'lt', 'lte', 'gt', 'gte'];

/** Whether a measured value fires the path's condition. */
export function fires(op: PathOp, measured: number, value: number): boolean {
  switch (op) {
    case 'eq':
      return measured === value;
    case 'lt':
      return measured < value;
    case 'lte':
      return measured <= value;
    case 'gt':
      return measured > value;
    case 'gte':
      return measured >= value;
  }
}

/** The milliseconds between two runs of a path at its rhythm (a little less, for the hourly job's drift). */
export const RHYTHM_MS = {
  hourly: 55 * 60_000,
  daily: 23 * 3_600_000,
  weekly: 7 * 24 * 3_600_000 - 3_600_000,
} as const;
export type PathRhythm = keyof typeof RHYTHM_MS;
