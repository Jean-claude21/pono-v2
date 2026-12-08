import { useMemo } from 'react';
import { useApi } from '@/lib/api';
import { whenDay } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { addDays, range, weekday, type WindowLite } from './days';
import { localOf, nextOpening, weekHours } from './hours';

const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
const WORKWEEK = [1, 2, 3, 4, 5];
const same = (a: number[], b: number[]) =>
  a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/** One window in the person's words: « la nuit, en semaine », « le week-end »… */
function phrase(w: WindowLite, timezone: string | null): string {
  if (w.kind === 'now' && w.endsAt)
    return m.alone_now({ until: pad(localOf(w.endsAt, timezone).hour) });
  if (w.kind === 'night')
    return same(w.days, WORKWEEK)
      ? m.alone_night_week()
      : w.days.length === 7
        ? m.alone_night_every()
        : m.alone_night();
  if (w.kind === 'weekend') return m.alone_weekend();
  return m.alone_custom({ name: w.name });
}

/** The page's sentence (098): when the agent works alone, from the windows that are on. */
export function aloneSentence(windows: WindowLite[], timezone: string | null): string {
  const on = windows.filter((w) => w.enabled);
  if (on.length === 0) return m.alone_never();
  const parts = [...new Set(on.map((w) => phrase(w, timezone)))];
  const list = new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(parts);
  return m.alone_sentence({ when: list });
}

/** When the next window opens, said as a person says it: « ce soir 23:00 », « jeudi 09:00 ». */
function nextSaid(
  windows: WindowLite[],
  timezone: string | null,
): { when: string; name: string; open: boolean } {
  const next = nextOpening(windows, timezone);
  if (!next) return { when: m.alone_next_none(), name: '', open: false };
  const local = localOf(next.at, timezone);
  const today = localOf(new Date(), timezone).day;
  const when = next.open
    ? m.alone_next_open()
    : local.day === today
      ? local.hour >= 18
        ? m.alone_next_tonight({ hour: pad(local.hour) })
        : m.alone_next_today({ hour: pad(local.hour) })
      : local.day === addDays(today, 1)
        ? m.alone_next_tomorrow({ hour: pad(local.hour) })
        : m.alone_next_day({ day: whenDay(local.day), hour: pad(local.hour) });
  return { when, name: next.window.name, open: next.open };
}

/** Three facts under the sentence: the month's minutes, its ceiling, the next window. */
export function AloneFacts({
  windows,
  timezone,
}: Readonly<{ windows: WindowLite[]; timezone: string | null }>) {
  const desk = useApi<{ minutes: { used: number; limit: number | null } }>('/v1/desk');
  const minutes = desk.result?.ok ? desk.result.data.minutes : null;
  const next = nextSaid(windows, timezone);
  return (
    <dl className="alone-facts">
      <div>
        <dt>
          <span className="figures">
            {m.alone_minutes({ count: String(minutes?.used ?? '…') })}
          </span>
          <span className="src">{m.source_measured()}</span>
        </dt>
        <dd>{m.alone_minutes_body()}</dd>
      </div>
      <div>
        <dt className="figures">
          {minutes?.limit != null
            ? m.alone_minutes({ count: String(minutes.limit) })
            : m.alone_no_limit()}
        </dt>
        <dd>{m.alone_limit_body()}</dd>
      </div>
      <div>
        <dt className="figures">{next.when}</dt>
        <dd>
          {next.open
            ? m.alone_open_body({ name: next.name })
            : next.name
              ? m.alone_next_body({ name: next.name })
              : m.alone_next_none_body()}
        </dd>
      </div>
    </dl>
  );
}

const DAY_SHORT: (() => string)[] = [
  m.day_sun,
  m.day_mon,
  m.day_tue,
  m.day_wed,
  m.day_thu,
  m.day_fri,
  m.day_sat,
];

/**
 * The week by the hour (098, 099): every hour of 0 to 23, the hours a window covers filled, each
 * stretch named, the open hour marked. Nothing when no window is on.
 */
export function HoursWeek({
  monday,
  today,
  windows,
  timezone,
}: Readonly<{ monday: string; today: string; windows: WindowLite[]; timezone: string | null }>) {
  const { rows, cells } = useMemo(
    () => weekHours(monday, windows, timezone),
    [monday, windows, timezone],
  );
  if (cells.size === 0) return null;
  const days = range(monday, 7);
  const now = localOf(new Date(), timezone);
  const nowKey = cells.has(`${now.day}@${now.hour}`) ? `${now.day}@${now.hour}` : null;
  return (
    <div className="hours-wrap">
      <table className="hours">
        <caption className="sr-only">{m.hours_caption()}</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">{m.hours_hour()}</span>
            </th>
            {days.map((d) => (
              <th key={d} scope="col" className={d === today ? 'today' : undefined}>
                {DAY_SHORT[weekday(d)]!()} {Number(d.slice(8))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((h) => (
            <tr key={h}>
              <th scope="row" className="figures">
                {pad(h)}
              </th>
              {days.map((d) => {
                const key = `${d}@${h}`;
                const cell = cells.get(key);
                const live = key === nowKey;
                return (
                  <td key={key} className={cell ? (live ? 'on now' : 'on') : undefined}>
                    {cell?.first && !live && <span>{cell.window.name}</span>}
                    {live && <span>{m.hours_now({ name: cell?.window.name ?? '' })}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small soft">{m.hours_note()}</p>
    </div>
  );
}
