import type { Issue } from '../projects/ports.js';
import type { TaskState } from './states.js';

/**
 * Planning a task (075, D-081), the pure part: when the agent may take it, and in which order.
 * Dates are the person's local days (YYYY-MM-DD), compared as strings.
 */

export interface TaskPlan {
  /** Not given to the agent before this day. */
  notBefore: string | null;
  /** The span it should be done in; it comes first while the span runs. */
  periodStart: string | null;
  periodEnd: string | null;
  /** By when (« pour le »): Pono's own, over the milestone's. */
  due: string | null;
  /** Tasks of the same project to finish first. */
  after: number[];
  /** Only in this window. */
  windowId: string | null;
  /** The person's own order, 1 first. */
  position: number | null;
}

export const EMPTY_PLAN: TaskPlan = {
  notBefore: null,
  periodStart: null,
  periodEnd: null,
  due: null,
  after: [],
  windowId: null,
  position: null,
};

export function isEmpty(plan: TaskPlan): boolean {
  return (
    !plan.notBefore &&
    !plan.periodStart &&
    !plan.periodEnd &&
    !plan.due &&
    plan.after.length === 0 &&
    !plan.windowId &&
    plan.position === null
  );
}

export type Waiting = 'not_before' | 'period' | 'after' | 'window';

/**
 * Whether the agent may take the task now, or what it waits for. A task it depends on is finished
 * once its issue is closed or the person accepted it.
 */
export function waitsFor(
  plan: TaskPlan,
  input: {
    today: string;
    open: Set<number>;
    states: Map<number, TaskState>;
    windowId: string | null;
  },
): Waiting | null {
  if (plan.notBefore && input.today < plan.notBefore) return 'not_before';
  if (plan.periodStart && input.today < plan.periodStart) return 'period';
  if (plan.after.some((n) => input.open.has(n) && input.states.get(n) !== 'accepted'))
    return 'after';
  if (plan.windowId && plan.windowId !== input.windowId) return 'window';
  return null;
}

const dayOf = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/**
 * The order (075): the span running now first, then the nearest due (Pono's, else the
 * milestone's), then the milestone, then the person's order, then the oldest.
 */
export function comparePlanned(
  a: { issue: Issue; plan: TaskPlan },
  b: { issue: Issue; plan: TaskPlan },
  today: string,
): number {
  const running = (p: TaskPlan) =>
    p.periodStart !== null && p.periodStart <= today && (!p.periodEnd || today <= p.periodEnd)
      ? 0
      : 1;
  const far = '9999-12-31';
  const due = (x: { issue: Issue; plan: TaskPlan }) => x.plan.due ?? dayOf(x.issue.due) ?? far;
  const milestone = (x: { issue: Issue }) => dayOf(x.issue.due) ?? far;
  const position = (p: TaskPlan) => p.position ?? Number.MAX_SAFE_INTEGER;
  return (
    running(a.plan) - running(b.plan) ||
    due(a).localeCompare(due(b)) ||
    milestone(a).localeCompare(milestone(b)) ||
    position(a.plan) - position(b.plan) ||
    a.issue.createdAt.getTime() - b.issue.createdAt.getTime() ||
    a.issue.number - b.issue.number
  );
}

/** A dependency that would loop back to the task itself, directly or through others. */
export function makesCycle(number: number, after: number[], plans: Map<number, TaskPlan>): boolean {
  const seen = new Set<number>();
  const stack = [...after];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === number) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(plans.get(n)?.after ?? []));
  }
  return false;
}

const FR_DAY = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

/** The plan in one line, written on the issue so the person reads it where the task lives. */
export function planLine(plan: TaskPlan, windowName: string | null): string {
  if (isEmpty(plan)) return 'Pono · planning retiré. Planning cleared.';
  const parts: string[] = [];
  if (plan.notBefore) parts.push(`pas avant le ${FR_DAY(plan.notBefore)}`);
  if (plan.periodStart || plan.periodEnd)
    parts.push(
      `période ${plan.periodStart ? `du ${FR_DAY(plan.periodStart)}` : ''}${
        plan.periodEnd ? ` au ${FR_DAY(plan.periodEnd)}` : ''
      }`.replace('période  au', 'période jusqu’au'),
    );
  if (plan.due) parts.push(`pour le ${FR_DAY(plan.due)}`);
  if (plan.after.length) parts.push(`après ${plan.after.map((n) => `#${n}`).join(', ')}`);
  if (plan.windowId) parts.push(`créneau ${windowName ?? 'choisi'}`);
  if (plan.position !== null) parts.push(`rang ${plan.position}`);
  return `Pono · planning : ${parts.join(' · ')}.`;
}

/** A local day N days after another (YYYY-MM-DD). */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
