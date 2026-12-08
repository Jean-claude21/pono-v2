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
  /** The first hour of the window in this column: where its name is written. */
  first: boolean;
}

/**
 * The week's grid: for each day (a column), the hours covered and by which window; and the rows,
 * the hours any window covers, in the order a column reads.
 */
export function weekHours(
  monday: string,
  windows: WindowLite[],
  timezone: string | null,
): { rows: number[]; cells: Map<string, HourCell> } {
  const cells = new Map<string, HourCell>();
  const order: number[] = [];
  const put = (day: string, hour: number, w: WindowLite, first: boolean) => {
    const key = `${day}@${hour}`;
    if (!cells.has(key)) cells.set(key, { window: w, first });
    if (!order.includes(hour)) order.push(hour);
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const weekly = windows
    .filter((w) => w.enabled && w.kind !== 'now')
    .sort((a, b) => (a.startHour ?? 0) - (b.startHour ?? 0));
  for (const w of weekly)
    for (const day of days)
      if (w.days.includes(weekday(day))) hoursOf(w).forEach((h, i) => put(day, h, w, i === 0));
  for (const w of windows.filter((x) => x.enabled && x.kind === 'now')) {
    if (!w.startsAt || !w.endsAt) continue;
    const start = new Date(w.startsAt).getTime();
    const end = new Date(w.endsAt).getTime();
    let first = true;
    for (let t = start; t < end && t - start < 8 * 86_400_000; t += 3_600_000) {
      const { day, hour } = localOf(new Date(t), timezone);
      if (days.includes(day)) put(day, hour, w, first);
      first = false;
    }
  }
  // The rows read from the earliest opening, wrapping past midnight.
  const startAt = Math.min(...weekly.map((w) => w.startHour ?? 24), 24);
  const rank = (h: number) => (startAt === 24 ? h : (h - startAt + 24) % 24);
  return { rows: [...order].sort((a, b) => rank(a) - rank(b)), cells };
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
