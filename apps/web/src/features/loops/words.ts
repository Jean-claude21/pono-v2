import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { useApi } from '@/lib/api';
import { rememberKind } from '@/lib/labels';
import { rememberTool } from '@/features/shell/ToolMark';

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

const OP: Record<Op, () => string> = {
  eq: m.loop_op_eq,
  lt: m.loop_op_lt,
  lte: m.loop_op_lte,
  gt: m.loop_op_gt,
  gte: m.loop_op_gte,
};

/**
 * Measure names come from Pono's catalogue (124): the built-in ones and those each declared tool
 * brings. The console keeps no list of its own; until the catalogue is read, a measure shows its id.
 */
const known = new Map<string, Words>();
export interface MeasureView {
  id: string;
  name: Words;
  source: string;
  windowed: boolean;
  available: boolean;
  /** The one tool that brings it, for a declared tool's measure (124). */
  tool: string | null;
}
export interface MeasureEvent {
  signal: string;
  measure: string;
}
/** The catalogue, read once a page: the names it gives are remembered for every sentence. */
export function useMeasures(): { measures: MeasureView[]; events: MeasureEvent[] } {
  const data = useApi<{
    measures: MeasureView[];
    events: MeasureEvent[];
    tools: (Parameters<typeof rememberTool>[0] & { kind: string; kindName: Words })[];
  }>('/v1/measures');
  const got = data.result?.ok ? data.result.data : { measures: [], events: [], tools: [] };
  for (const x of got.measures) known.set(x.id, x.name);
  for (const t of got.tools) {
    rememberTool(t);
    rememberKind(t.kind, t.kindName);
  }
  return got;
}
export const measureName = (id: string): string => {
  const w = known.get(id);
  return w ? say(w) : id;
};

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

/** What a loop that calls a tool does, by level (125). */
export function callThen(level: string, call: { server: string; tool: string }): string | null {
  if (level === 'propose') return m.loop_then_propose_call(call);
  if (level === 'act_window') return m.loop_then_act_window_call(call);
  return null;
}

export const pathCondition = (p: LoopPathView): string =>
  conditionWords(p.condition, p.measure, p.windowDays, p.windowed);
