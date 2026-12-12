import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

/** What fires a loop (123): a value, a change against the windows before, an event, or all of several. */
export type Condition =
  | { kind: 'value'; measure?: string; op: Op; value: number }
  | {
      kind: 'change';
      measure?: string;
      direction: 'down' | 'up';
      percent: number;
      compare: number;
      min: number;
    }
  | { kind: 'event'; signal: string; count: number }
  | { kind: 'all'; of: Condition[] };
export type Op = 'eq' | 'lt' | 'lte' | 'gt' | 'gte';

/** What every loop reads and when it fires: Pono's own and the person's alike (123). */
export interface LoopPathView {
  measure: string;
  windowed: boolean;
  windowDays: number;
  condition: Condition;
  projects: string[] | null;
  rhythm: 'hourly' | 'daily' | 'weekly' | 'event';
}

export type Words = { fr: string; en: string };
/** The text in the console's language. */
export const say = (w: Words): string => (getLocale() === 'en' ? w.en : w.fr);

const MEASURE: Record<string, () => string> = {
  'sales.count': m.measure_sales_count,
  'visits.count': m.measure_visits_count,
  'visitors.count': m.measure_visitors_count,
  'errors.count': m.measure_errors_count,
  'site.down': m.measure_site_down,
  'deploys.failed': m.measure_deploys_failed,
  'ci.failed': m.measure_ci_failed,
  'dependencies.flaws': m.measure_dependencies_flaws,
  'releases.broken': m.measure_releases_broken,
  'tasks.to_decide': m.measure_tasks_to_decide,
};

const OP: Record<Op, () => string> = {
  eq: m.loop_op_eq,
  lt: m.loop_op_lt,
  lte: m.loop_op_lte,
  gt: m.loop_op_gt,
  gte: m.loop_op_gte,
};

/** A measure's name; a measure a newer tool brings shows its id until the console knows it. */
export const measureName = (id: string): string => MEASURE[id]?.() ?? id;

/** A condition in words, from the path alone: the same sentence for every loop. */
export function conditionWords(
  c: Condition,
  own: string,
  windowDays: number,
  windowed: boolean,
): string {
  if (c.kind === 'all')
    return c.of.map((x) => conditionWords(x, own, windowDays, windowed)).join(m.loop_cond_and());
  if (c.kind === 'event')
    return c.count > 1
      ? m.loop_cond_event_times({ measure: measureName(own), n: c.count })
      : m.loop_cond_event({ measure: measureName(own) });
  const measure = measureName(c.measure ?? own);
  if (c.kind === 'value') {
    const condition = m.loop_path_condition({ measure, op: OP[c.op](), value: String(c.value) });
    return windowed ? m.loop_path_window({ condition, n: windowDays }) : condition;
  }
  const against = c.compare === 1 ? m.loop_cond_before() : m.loop_cond_before_avg({ n: c.compare });
  return (c.direction === 'down' ? m.loop_cond_down : m.loop_cond_up)({
    measure,
    n: c.percent,
    days: windowDays,
    against,
  });
}

export const pathCondition = (p: LoopPathView): string =>
  conditionWords(p.condition, p.measure, p.windowDays, p.windowed);
