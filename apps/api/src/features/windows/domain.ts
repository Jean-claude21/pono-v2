/**
 * Windows and pauses (071), the pure part: when a window is open in the person's time zone, and
 * whether a pause covers it. Whole hours only: the hourly cycle opens and closes them on the hour.
 */
export type WindowKind = 'night' | 'weekend' | 'now' | 'custom';
export type Reach = 'pr' | 'preview';

export interface WindowSpec {
  kind: WindowKind;
  days: number[];
  startHour: number | null;
  endHour: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

export interface Pause {
  projectId: string | null;
  startsOn: string;
  endsOn: string;
}

export const PRESETS = {
  night: { name: 'Nuit', days: [0, 1, 2, 3, 4, 5, 6], startHour: 23, endHour: 7 },
  weekend: { name: 'Week-end', days: [6, 0], startHour: 9, endHour: 19 },
} as const;

/** The default stretch of « now »: two hours, ending on a whole hour. */
export const NOW_HOURS = 2;

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The local date (YYYY-MM-DD), weekday and hour of a moment; UTC when the zone is unknown. */
export function localParts(
  now: Date,
  timezone: string | null,
): { date: string; weekday: number; hour: number } {
  const read = (zone: string) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short',
        hour: 'numeric',
        hourCycle: 'h23',
      })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    );
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      weekday: WEEKDAYS[parts.weekday!] ?? 0,
      hour: Number(parts.hour),
    };
  };
  try {
    return read(timezone ?? 'UTC');
  } catch {
    return read('UTC');
  }
}

/** The day before a local date. */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** How many hours a recurring window lasts; an end at or before the start runs past midnight. */
export function hoursLong(startHour: number, endHour: number): number {
  return (endHour - startHour + 24) % 24 || 24;
}

/**
 * Whether the window is open at `now`, and the local date its current stretch started on (a night
 * window opened Thursday at 23 h started on Thursday, even at 3 h on Friday).
 */
export function openAt(
  w: WindowSpec,
  now: Date,
  timezone: string | null,
): { open: boolean; startedOn: string | null } {
  if (w.kind === 'now') {
    const open = !!w.startsAt && !!w.endsAt && w.startsAt <= now && now < w.endsAt;
    return { open, startedOn: open ? localParts(w.startsAt!, timezone).date : null };
  }
  if (w.startHour === null || w.endHour === null) return { open: false, startedOn: null };
  const here = localParts(now, timezone);
  const long = hoursLong(w.startHour, w.endHour);
  for (const back of [0, 1]) {
    const weekday = (here.weekday - back + 7) % 7;
    const elapsed = here.hour - w.startHour + 24 * back;
    if (w.days.includes(weekday) && elapsed >= 0 && elapsed < long)
      return { open: true, startedOn: back ? dayBefore(here.date) : here.date };
  }
  return { open: false, startedOn: null };
}

/** Whether a pause covers that local date, for the whole account or for this project. */
export function pausedOn(pauses: Pause[], date: string, projectId?: string): boolean {
  return pauses.some(
    (p) =>
      (p.projectId === null || p.projectId === projectId) && p.startsOn <= date && date <= p.endsOn,
  );
}

/** « Now for n hours », ending on the next whole hour after now + n hours. */
export function nowStretch(now: Date, hours = NOW_HOURS): { startsAt: Date; endsAt: Date } {
  const end = new Date(now.getTime() + hours * 3_600_000);
  if (end.getUTCMinutes() || end.getUTCSeconds() || end.getUTCMilliseconds())
    end.setUTCHours(end.getUTCHours() + 1, 0, 0, 0);
  return { startsAt: now, endsAt: end };
}
