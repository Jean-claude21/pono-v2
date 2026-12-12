import * as m from '@/paraglide/messages.js';

/** A loop the person wrote (121, D-126): one measure, a condition, a window, a rhythm. */
export interface LoopPathView {
  name: string;
  measure: string;
  projects: string[] | null;
  windowDays: number;
  windowed: boolean;
  op: 'eq' | 'lt' | 'lte' | 'gt' | 'gte';
  value: number;
  rhythm: 'hourly' | 'daily' | 'weekly';
}

const MEASURE: Record<string, () => string> = {
  'sales.count': m.measure_sales_count,
  'visits.count': m.measure_visits_count,
  'errors.count': m.measure_errors_count,
  'site.down': m.measure_site_down,
  'deploys.failed': m.measure_deploys_failed,
  'ci.failed': m.measure_ci_failed,
  'dependencies.flaws': m.measure_dependencies_flaws,
  'tasks.to_decide': m.measure_tasks_to_decide,
};

const OP: Record<LoopPathView['op'], () => string> = {
  eq: m.loop_op_eq,
  lt: m.loop_op_lt,
  lte: m.loop_op_lte,
  gt: m.loop_op_gt,
  gte: m.loop_op_gte,
};

/** A measure's name; a measure a newer tool brings shows its id until the console knows it. */
export const measureName = (id: string): string => MEASURE[id]?.() ?? id;

/** « Failles dans les dépendances » atteint 1, sur 7 jours where it counts over a window. */
export function pathCondition(p: LoopPathView): string {
  const condition = m.loop_path_condition({
    measure: measureName(p.measure),
    op: OP[p.op](),
    value: String(p.value),
  });
  return p.windowed ? m.loop_path_window({ condition, n: p.windowDays }) : condition;
}
