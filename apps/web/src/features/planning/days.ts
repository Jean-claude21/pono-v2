import type { TaskPlan } from '@/features/tasks/PlanTask';

/** Days as YYYY-MM-DD, read at noon UTC so no time zone shifts them (076). */
const at = (day: string) => new Date(`${day}T12:00:00Z`);

export const addDays = (day: string, n: number): string => {
  const d = at(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const addMonths = (day: string, n: number): string => {
  const d = at(`${day.slice(0, 8)}01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
/** 0 is Sunday, as the windows count them. */
export const weekday = (day: string): number => at(day).getUTCDay();
export const mondayOf = (day: string): string => addDays(day, -((weekday(day) + 6) % 7));
export const monthOf = (day: string): string => `${day.slice(0, 8)}01`;
export const daysBetween = (a: string, b: string): number =>
  Math.round((at(b).getTime() - at(a).getTime()) / 86_400_000);
export const range = (from: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => addDays(from, i));

/** The day an instant falls on in the person's time zone. */
export function dayIn(iso: string, timezone: string | null): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

/** Which date puts a task on the calendar: the first day the agent may take it, else its due. */
export type Anchor = 'not_before' | 'period' | 'due' | 'milestone';

export function placeOf(
  plan: TaskPlan | undefined,
  milestoneDue: string | null,
): { day: string; anchor: Anchor } | null {
  if (plan?.notBefore) return { day: plan.notBefore, anchor: 'not_before' };
  if (plan?.periodStart) return { day: plan.periodStart, anchor: 'period' };
  if (plan?.due) return { day: plan.due, anchor: 'due' };
  if (milestoneDue) return { day: milestoneDue.slice(0, 10), anchor: 'milestone' };
  return null;
}

/**
 * The plan change that moves a task to `to`: the date that placed it moves, a span keeps its
 * length, and a task placed by nothing (or by its milestone) gets a « not before ».
 */
export function moveBody(
  plan: TaskPlan | undefined,
  place: { day: string; anchor: Anchor } | null,
  to: string,
): Partial<TaskPlan> {
  if (place?.anchor === 'period' && plan?.periodStart) {
    const shift = daysBetween(plan.periodStart, to);
    return {
      periodStart: to,
      periodEnd: plan.periodEnd ? addDays(plan.periodEnd, shift) : null,
    };
  }
  if (place?.anchor === 'due') return { due: to };
  return { notBefore: to };
}

export interface WindowLite {
  id: string;
  name: string;
  kind: string;
  days: number[];
  startHour: number | null;
  endHour: number | null;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
}
export interface PauseLite {
  id: string;
  projectId: string | null;
  startsOn: string;
  endsOn: string;
  note: string | null;
}

/** The windows that open on a day: by weekday, or a one-off stretch that covers it. */
export function windowsOn(day: string, windows: WindowLite[], timezone: string | null) {
  return windows.filter((w) => {
    if (!w.enabled) return false;
    if (w.kind === 'now')
      return (
        !!w.startsAt &&
        !!w.endsAt &&
        dayIn(w.startsAt, timezone) <= day &&
        day <= dayIn(w.endsAt, timezone)
      );
    return w.days.includes(weekday(day));
  });
}

export const pausesOn = (day: string, pauses: PauseLite[]) =>
  pauses.filter((p) => p.startsOn <= day && day <= p.endsOn);
