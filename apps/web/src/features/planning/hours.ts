import { addDays, weekday, type WindowLite } from './days';

/**
 * The windows by the hour (098): which hours of a week the agent may work alone. A weekly window
 * belongs to the day it opens, so a night reads down one column (Monday 23 h to Tuesday 7 h is
 * Monday's). A one-off window (« now ») is placed by its own instants, in the person's time zone.
 */

/** The hours a weekly window spans, in order from its opening: 23, 0 … 6 for a night. */
export function hoursOf(w: Pick<WindowLite, 'startHour' | 'endHour'>): number[] {
  if (w.startHour === null || w.endHour === null) return [];
  const start = w.startHour;
  const span = (w.endHour - start + 24) % 24 || 24;
  return Array.from({ length: span }, (_, i) => (start + i) % 24);
}

/** The day and hour an instant falls on in a time zone. */
export function localOf(
  iso: string | Date,
  timezone: string | null,
): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 };
}

export interface HourCell {
  window: WindowLite;
  /** Where a stretch of this window starts in the column: where its name is written. */
  first: boolean;
}

/** The whole day, every week: 0 h to 23 h (099). */
export const DAY_HOURS = Array.from({ length: 24 }, (_, h) => h);

/**
 * The week's grid (098, 099): for each day and each hour of 0 to 23, the window open then, on the
 * calendar as it is: a night from Monday 23 h shows 23 h on Monday and 0 h to 6 h on Tuesday.
 */
export function weekHours(
  monday: string,
  windows: WindowLite[],
  timezone: string | null,
): { rows: number[]; cells: Map<string, HourCell> } {
  const cells = new Map<string, HourCell>();
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const oneOff = new Map<string, WindowLite>();
  for (const w of windows.filter((x) => x.enabled && x.kind === 'now')) {
    if (!w.startsAt || !w.endsAt) continue;
    const start = new Date(w.startsAt).getTime();
    const end = new Date(w.endsAt).getTime();
    for (let t = start; t < end && t - start < 8 * 86_400_000; t += 3_600_000) {
      const { day, hour } = localOf(new Date(t), timezone);
      if (!oneOff.has(`${day}@${hour}`)) oneOff.set(`${day}@${hour}`, w);
    }
  }
  const weekly = windows.filter((w) => w.enabled && w.kind !== 'now');
  for (const day of days) {
    let previous: WindowLite | null = null;
    for (const hour of DAY_HOURS) {
      const key = `${day}@${hour}`;
      const w = oneOff.get(key) ?? weekly.find((x) => openAt(x, day, hour, 0)) ?? null;
      if (w) cells.set(key, { window: w, first: w !== previous });
      previous = w;
    }
  }
  return { rows: DAY_HOURS, cells };
}

/** Whether a weekly or one-off window is open at this local day and hour. */
function openAt(w: WindowLite, day: string, hour: number, at: number): boolean {
  if (!w.enabled) return false;
  if (w.kind === 'now')
    return (
      !!w.startsAt &&
      !!w.endsAt &&
      new Date(w.startsAt).getTime() <= at &&
      at < new Date(w.endsAt).getTime()
    );
  if (!hoursOf(w).includes(hour)) return false;
  // Hours after midnight belong to the night that opened the day before.
  const wrapped = w.startHour !== null && hour < w.startHour;
  return w.days.includes(weekday(wrapped ? addDays(day, -1) : day));
}

/**
 * When the agent may next work alone: now (with the window), or the first hour a window opens in
 * the coming eight days; null when no window is on.
 */
export function nextOpening(
  windows: WindowLite[],
  timezone: string | null,
  now: Date = new Date(),
): { at: Date; window: WindowLite; open: boolean } | null {
  const start = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  for (let i = 0; i < 8 * 24; i++) {
    const t = i === 0 ? now.getTime() : start + i * 3_600_000;
    const { day, hour } = localOf(new Date(t), timezone);
    const w = windows.find((x) => openAt(x, day, hour, t));
    if (w) return { at: new Date(t), window: w, open: i === 0 };
  }
  return null;
}
