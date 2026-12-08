import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import { Icon, PageHead, Loading } from '@/features/shell/ui';
import { AloneFacts, aloneSentence, HoursWeek } from './WindowsWeek';
import { useToast } from '@/features/shell/toast';
import { STATE, type TaskView } from '@/features/tasks/Tasks';
import { api, useApi } from '@/lib/api';
import { label, whenDay } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { projectHue } from '@/ui/hue';
import { ProjectMark, Segments } from '@/ui/kit';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/ui/parts';
import {
  addDays,
  addMonths,
  dayIn,
  daysBetween,
  mondayOf,
  monthOf,
  moveBody,
  pausesOn,
  placeOf,
  range,
  weekday,
  windowsOn,
  type Anchor,
  type PauseLite,
  type WindowLite,
} from './days';

interface Milestone {
  projectId: string;
  number: number;
  title: string;
  due: string | null;
  open: number;
  closed: number;
  url: string;
}
interface Release {
  projectId: string;
  number: number;
  title: string;
  at: string;
}
interface PlanningData {
  today: string;
  timezone: string | null;
  projects: { id: string; name: string; error: string | null }[];
  tasks: TaskView[];
  milestones: Milestone[];
  releases: Release[];
  windows: WindowLite[];
  pauses: PauseLite[];
}

type View = 'week' | 'month' | 'milestones';
type Placed = { task: TaskView; day: string; anchor: Anchor };

const DAY_NAMES: (() => string)[] = [
  m.day_sun,
  m.day_mon,
  m.day_tue,
  m.day_wed,
  m.day_thu,
  m.day_fri,
  m.day_sat,
];
/** « lundi », for a window's name and the empty-day menu. */
const weekdayLong = (day: string) =>
  new Intl.DateTimeFormat(getLocale(), { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );
const keyOf = (t: { projectId: string; number: number }) => `${t.projectId}-${t.number}`;
const hueStyle = (projectId: string) => ({ '--hue': projectHue(projectId) }) as CSSProperties;
const dayNumber = (day: string) => Number(day.slice(8, 10));
const monthName = (day: string, withYear = false) =>
  new Intl.DateTimeFormat(getLocale(), {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));

function noteOf(p: Placed): string {
  if (p.task.state === 'running') return STATE.running().toLocaleLowerCase();
  if (p.anchor === 'due') return m.planning_note_due();
  if (p.anchor === 'period') return m.planning_note_period();
  if (p.anchor === 'milestone') return m.planning_note_milestone();
  return m.planning_note_not_before();
}

function windowLabel(w: WindowLite): string {
  if (w.startHour !== null && w.endHour !== null)
    return m.planning_window_hours({
      name: w.name,
      from: String(w.startHour),
      to: String(w.endHour),
    });
  return w.name;
}

/**
 * Planning (076, D-082): the agent's calendar. Week, Month and Milestones; windows as bands,
 * pauses hatched, releases as markers. A task is dragged, or moved with Alt and the arrows, to
 * another day; an empty day offers a window or a pause. On a phone the week is a list by day.
 */
export function Planning({
  summaryHour,
  setup,
}: Readonly<{ summaryHour: number | null; setup?: ReactNode }>) {
  const data = useApi<PlanningData>('/v1/planning');
  const toast = useToast();
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const plan = data.result?.ok ? data.result.data : null;
  const today = plan?.today ?? new Date().toISOString().slice(0, 10);
  const cursor = anchor ?? today;

  const names = useMemo(
    () => new Map((plan?.projects ?? []).map((p) => [p.id, p.name])),
    [plan?.projects],
  );
  const placed = useMemo(() => {
    const on = new Map<string, Placed[]>();
    const undated: TaskView[] = [];
    for (const task of plan?.tasks ?? []) {
      if (task.state === 'accepted') continue;
      const place = placeOf(task.plan, task.due);
      if (!place) {
        undated.push(task);
        continue;
      }
      on.set(place.day, [...(on.get(place.day) ?? []), { task, ...place }]);
    }
    return { on, undated };
  }, [plan?.tasks]);
  const releasesOn = useMemo(() => {
    const on = new Map<string, Release[]>();
    for (const r of plan?.releases ?? []) {
      const day = dayIn(r.at, plan?.timezone ?? null);
      on.set(day, [...(on.get(day) ?? []), r]);
    }
    return on;
  }, [plan?.releases, plan?.timezone]);

  // After a move the chip lives in another day: keep the keyboard on it.
  useEffect(() => {
    if (!focusKey) return;
    document.querySelector<HTMLElement>(`[data-task="${focusKey}"]`)?.focus();
  }, [plan, focusKey]);

  const move = async (task: TaskView, to: string) => {
    const place = placeOf(task.plan, task.due);
    if (place?.day === to) return;
    const r = await api(`/v1/projects/${task.projectId}/tasks/${task.number}/plan`, {
      method: 'PUT',
      body: moveBody(task.plan, place, to),
    });
    if (!r.ok) {
      toast(label('error', r.error.code));
      return;
    }
    const said = m.planning_moved({ title: task.title, day: whenDay(to) });
    setAnnounce(said);
    toast(said);
    setFocusKey(keyOf(task));
    data.reload();
  };
  const byKey = (key: string) => plan?.tasks.find((t) => keyOf(t) === key);

  const addWindow = async (day: string) => {
    const r = await api('/v1/windows', {
      method: 'POST',
      body: {
        preset: 'custom',
        name: weekdayLong(day),
        days: [weekday(day)],
        startHour: 23,
        endHour: 7,
      },
    });
    if (!r.ok) {
      toast(label('error', r.error.code));
      return;
    }
    toast(m.planning_window_added());
    data.reload();
  };
  const addPause = async (day: string) => {
    const r = await api('/v1/pauses', { method: 'POST', body: { startsOn: day, endsOn: day } });
    if (!r.ok) {
      toast(label('error', r.error.code));
      return;
    }
    toast(m.windows_paused());
    data.reload();
  };

  const ctx: DayCtx = {
    today,
    placed: placed.on,
    releasesOn,
    names,
    windows: plan?.windows ?? [],
    pauses: plan?.pauses ?? [],
    timezone: plan?.timezone ?? null,
    move,
    byKey,
    addWindow,
    addPause,
  };

  const step =
    view === 'month' ? (n: number) => addMonths(cursor, n) : (n: number) => addDays(cursor, 7 * n);
  const monday = mondayOf(cursor);
  const heading =
    view === 'week'
      ? m.planning_week_range({ from: whenDay(monday), to: whenDay(addDays(monday, 6)) })
      : view === 'month'
        ? monthName(cursor, true)
        : m.planning_milestones_heading();
  const noCodeHost = plan?.projects.some((p) => p.error === 'connection.code_host_missing');
  const broken = plan?.projects.filter(
    (p) => p.error && p.error !== 'connection.code_host_missing',
  );

  return (
    <>
      <PageHead
        title={plan ? aloneSentence(plan.windows, plan.timezone) : m.nav_planning()}
        intro={
          summaryHour === null
            ? m.planning_intro()
            : m.planning_intro_summary({ hour: String(summaryHour) })
        }
        actions={
          <>
            <Segments<View>
              value={view}
              onChange={setView}
              label={m.planning_view_label()}
              items={[
                { value: 'week', label: m.planning_week() },
                { value: 'month', label: m.planning_month() },
                { value: 'milestones', label: m.planning_milestones() },
              ]}
            />
            <a className="btn btn-secondary" href="/windows">
              {m.planning_change_windows()}
            </a>
          </>
        }
      />
      {plan && <AloneFacts windows={plan.windows} timezone={plan.timezone} />}
      {setup}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {!data.result && <Loading shape="rows" />}
      {data.result && !data.result.ok && (
        <p className="notice">{label('error', data.result.error.code)}</p>
      )}
      {noCodeHost && (
        <p className="notice">
          {m.planning_no_code_host()}{' '}
          <a className="link" href="/connections">
            {m.nav_tools()}
          </a>
        </p>
      )}
      {groupByError(broken ?? []).map(([code, names]) => (
        <p key={code} className="notice">
          {m.planning_project_error({
            project:
              names.length > 3
                ? m.names_and_more({
                    names: names.slice(0, 3).join(', '),
                    count: String(names.length - 3),
                  })
                : names.join(', '),
            error: label('error', code),
          })}
        </p>
      ))}
      {plan && plan.projects.length === 0 && <p className="notice">{m.planning_empty()}</p>}
      {plan && (
        <>
          {view !== 'milestones' && (
            <div className="cal-nav">
              <button
                type="button"
                className="ibtn"
                aria-label={view === 'week' ? m.planning_prev_week() : m.planning_prev_month()}
                onClick={() => setAnchor(step(-1))}
              >
                <span className="flip">
                  <Icon name="chevron" />
                </span>
              </button>
              <button
                type="button"
                className="ibtn"
                aria-label={view === 'week' ? m.planning_next_week() : m.planning_next_month()}
                onClick={() => setAnchor(step(1))}
              >
                <Icon name="chevron" />
              </button>
              <h2>{heading}</h2>
              {cursor !== today && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setAnchor(null)}
                >
                  {m.planning_today()}
                </button>
              )}
            </div>
          )}
          {view !== 'milestones' && placed.undated.length > 0 && (
            <Undated tasks={placed.undated} names={names} />
          )}
          {view === 'week' && (
            <HoursWeek
              monday={monday}
              today={today}
              windows={plan.windows}
              timezone={plan.timezone}
            />
          )}
          {view === 'week' && <Week monday={monday} ctx={ctx} />}
          {view === 'month' && <Month first={monthOf(cursor)} ctx={ctx} />}
          {view === 'milestones' && (
            <Milestones today={today} milestones={plan.milestones} projects={plan.projects} />
          )}
          {view !== 'milestones' && (
            <div className="legend">
              <span>
                <span className="band">{m.planning_legend_window_tag()}</span>{' '}
                {m.planning_legend_window()}
              </span>
              <span>
                <span className="band pause">{m.planning_legend_pause_tag()}</span>{' '}
                {m.planning_legend_pause()}
              </span>
              <span>
                <Icon name="rocket" /> {m.planning_legend_release()}
              </span>
              <span className="hide-m">{m.planning_keys()}</span>
            </div>
          )}
          <p className="faint small cal-foot">
            {m.planning_footnote({ count: String(plan.projects.length) })}
          </p>
        </>
      )}
    </>
  );
}

interface DayCtx {
  today: string;
  placed: Map<string, Placed[]>;
  releasesOn: Map<string, Release[]>;
  names: Map<string, string>;
  windows: WindowLite[];
  pauses: PauseLite[];
  timezone: string | null;
  move: (task: TaskView, to: string) => Promise<void>;
  byKey: (key: string) => TaskView | undefined;
  addWindow: (day: string) => Promise<void>;
  addPause: (day: string) => Promise<void>;
}

const DRAG = 'application/x-pono-task';

/** A task on the calendar: opens its drawer, drags, and moves with Alt and the arrows. */
function Chip({ p, ctx, compact }: Readonly<{ p: Placed; ctx: DayCtx; compact?: boolean }>) {
  const key = keyOf(p.task);
  const shift: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  return (
    <a
      className={compact ? 'chip compact' : 'chip'}
      style={hueStyle(p.task.projectId)}
      href={`?tache=${key}`}
      data-task={key}
      draggable
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, key);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onKeyDown={(e) => {
        const n = shift[e.key];
        if (!e.altKey || n === undefined) return;
        e.preventDefault();
        void ctx.move(p.task, addDays(p.day, n));
      }}
    >
      {compact ? (
        <>
          <ProjectMark name={p.task.project} hue={projectHue(p.task.projectId)} small />
          <span className="chip-title">{p.task.title}</span>
        </>
      ) : (
        <>
          <span className="p">
            <ProjectMark name={p.task.project} hue={projectHue(p.task.projectId)} small />
            {ctx.names.get(p.task.projectId) ?? p.task.project} · {noteOf(p)}
          </span>
          <span className="chip-title">{p.task.title}</span>
        </>
      )}
    </a>
  );
}

function ReleaseMark({ r, ctx }: Readonly<{ r: Release; ctx: DayCtx }>) {
  return (
    <a className="chip release" href={`/projects/${r.projectId}#releases`}>
      <span className="p">
        <Icon name="rocket" />
        {ctx.names.get(r.projectId)} · {m.planning_release()}
      </span>
      <span className="chip-title">{r.title}</span>
    </a>
  );
}

/** Drop target and « + » for one day: the empty part of a day offers a window or a pause. */
function useDrop(day: string, ctx: DayCtx) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false);
        const task = ctx.byKey(e.dataTransfer.getData(DRAG));
        if (task) {
          e.preventDefault();
          void ctx.move(task, day);
        }
      },
    },
  };
}

function AddMenu({
  day,
  ctx,
  className,
}: Readonly<{ day: string; ctx: DayCtx; className: string }>) {
  return (
    <Menu>
      <MenuTrigger className={className} aria-label={m.planning_day_add({ day: whenDay(day) })}>
        <Icon name="plus" />
      </MenuTrigger>
      <MenuContent>
        <MenuItem value="window" onSelect={() => void ctx.addWindow(day)}>
          <Icon name="moon" /> {m.planning_add_window({ day: weekdayLong(day) })}
        </MenuItem>
        <MenuItem value="pause" onSelect={() => void ctx.addPause(day)}>
          <Icon name="lock" /> {m.planning_add_pause()}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Pauses, and the windows as bands (the week draws its windows by the hour instead, 098). */
function Bands({
  day,
  ctx,
  windowsShown = true,
}: Readonly<{ day: string; ctx: DayCtx; windowsShown?: boolean }>) {
  const pauses = pausesOn(day, ctx.pauses);
  const windows = windowsOn(day, ctx.windows, ctx.timezone);
  return (
    <>
      {pauses.map((p) => (
        <div key={p.id} className="band pause">
          {p.projectId
            ? m.planning_pause_project({ project: ctx.names.get(p.projectId) ?? '' })
            : m.planning_pause()}
          {p.note ? ` · ${p.note}` : ''}
        </div>
      ))}
      {windowsShown &&
        pauses.every((p) => p.projectId) &&
        windows.map((w) => (
          <div key={w.id} className="band">
            <Icon name="moon" /> {windowLabel(w)}
          </div>
        ))}
    </>
  );
}

function Week({ monday, ctx }: Readonly<{ monday: string; ctx: DayCtx }>) {
  return (
    <div className="week" role="list">
      {range(monday, 7).map((day) => (
        <WeekDay key={day} day={day} ctx={ctx} />
      ))}
    </div>
  );
}

function WeekDay({ day, ctx }: Readonly<{ day: string; ctx: DayCtx }>) {
  const drop = useDrop(day, ctx);
  const items = ctx.placed.get(day) ?? [];
  const releases = ctx.releasesOn.get(day) ?? [];
  const cls = [
    'day',
    day === ctx.today ? 'today' : '',
    day < ctx.today ? 'past' : '',
    drop.over ? 'over' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} role="listitem" {...drop.handlers}>
      <div className="dh">
        <span>{DAY_NAMES[weekday(day)]!()}</span>
        <b>{dayNumber(day)}</b>
        <span className="dh-full">{whenDay(day)}</span>
      </div>
      <div className="db">
        {releases.map((r) => (
          <ReleaseMark key={`${r.projectId}-${r.number}`} r={r} ctx={ctx} />
        ))}
        {items.map((p) => (
          <Chip key={keyOf(p.task)} p={p} ctx={ctx} />
        ))}
        <AddMenu day={day} ctx={ctx} className="day-add" />
        <Bands day={day} ctx={ctx} windowsShown={false} />
      </div>
    </div>
  );
}

const MONTH_SHOWN = 3;

function Month({ first, ctx }: Readonly<{ first: string; ctx: DayCtx }>) {
  const start = mondayOf(first);
  const last = addDays(addMonths(first, 1), -1);
  const weeks = Math.ceil((daysBetween(start, last) + 1) / 7);
  const days = range(start, weeks * 7);
  const busy = range(first, daysBetween(first, last) + 1).filter(
    (d) =>
      (ctx.placed.get(d)?.length ?? 0) + (ctx.releasesOn.get(d)?.length ?? 0) > 0 ||
      pausesOn(d, ctx.pauses).length > 0,
  );
  return (
    <>
      <div className="month" role="grid" aria-label={monthName(first, true)}>
        <div className="month-head" role="row">
          {range(start, 7).map((d) => (
            <span key={d} role="columnheader">
              {DAY_NAMES[weekday(d)]!()}
            </span>
          ))}
        </div>
        {Array.from({ length: weeks }, (_, w) => (
          <div key={w} className="month-row" role="row">
            {days.slice(w * 7, w * 7 + 7).map((d) => (
              <MonthDay key={d} day={d} inMonth={d.slice(0, 7) === first.slice(0, 7)} ctx={ctx} />
            ))}
          </div>
        ))}
      </div>
      <div className="month-list">
        {busy.length === 0 && <p className="mute">{m.planning_month_empty()}</p>}
        {busy.map((d) => (
          <WeekDay key={d} day={d} ctx={ctx} />
        ))}
      </div>
    </>
  );
}

function MonthDay({ day, inMonth, ctx }: Readonly<{ day: string; inMonth: boolean; ctx: DayCtx }>) {
  const drop = useDrop(day, ctx);
  const items = ctx.placed.get(day) ?? [];
  const releases = ctx.releasesOn.get(day) ?? [];
  const paused = pausesOn(day, ctx.pauses).some((p) => !p.projectId);
  const cls = [
    'mday',
    inMonth ? '' : 'out',
    day === ctx.today ? 'today' : '',
    paused ? 'paused' : '',
    drop.over ? 'over' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const rest = items.length - MONTH_SHOWN;
  return (
    <div className={cls} role="gridcell" {...drop.handlers}>
      <span className="mday-n">
        {dayNumber(day)}
        {releases.length > 0 && (
          <span className="mday-rel" title={releases.map((r) => r.title).join(', ')}>
            <Icon name="rocket" />
          </span>
        )}
      </span>
      {items.slice(0, MONTH_SHOWN).map((p) => (
        <Chip key={keyOf(p.task)} p={p} ctx={ctx} compact />
      ))}
      {rest > 0 && <span className="mday-more">{m.planning_more({ count: String(rest) })}</span>}
      <AddMenu day={day} ctx={ctx} className="day-add" />
    </div>
  );
}

function Undated({ tasks, names }: Readonly<{ tasks: TaskView[]; names: Map<string, string> }>) {
  return (
    <section className="undated" aria-label={m.planning_undated()}>
      <h3>
        {m.planning_undated()} <span className="mute small">{m.planning_undated_hint()}</span>
      </h3>
      <div className="undated-list">
        {tasks.map((t) => (
          <a
            key={keyOf(t)}
            className="chip compact"
            style={hueStyle(t.projectId)}
            href={`?tache=${keyOf(t)}`}
            data-task={keyOf(t)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG, keyOf(t));
              e.dataTransfer.effectAllowed = 'move';
            }}
          >
            <ProjectMark name={t.project} hue={projectHue(t.projectId)} small />
            <span className="chip-title">
              {names.get(t.projectId) ?? t.project} · {t.title}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

const SPAN_MONTHS = 4;

/**
 * Milestones (076): one line each, from the previous milestone of its project (or the left edge)
 * to its date, with the share of its issues closed. GitHub's milestones carry only an end.
 */
function Milestones({
  today,
  milestones,
  projects,
}: Readonly<{
  today: string;
  milestones: Milestone[];
  projects: { id: string; name: string }[];
}>) {
  const start = monthOf(today);
  const end = addMonths(start, SPAN_MONTHS);
  const total = daysBetween(start, end);
  const pct = (day: string) => Math.min(100, Math.max(0, (daysBetween(start, day) / total) * 100));
  const rows = projects.flatMap((p) => {
    const own = milestones
      .filter((x) => x.projectId === p.id && x.due && x.open + x.closed > 0)
      .filter((x) => x.open > 0 || x.due! >= start)
      .sort((a, b) => a.due!.localeCompare(b.due!));
    return own
      .filter((x) => x.due! < end)
      .map((x, i) => {
        const from = i === 0 ? start : own[i - 1]!.due! > start ? own[i - 1]!.due! : start;
        const left = pct(from);
        const width = Math.max(18, pct(x.due!) - left);
        return { p, x, left: Math.min(left, 100 - width), width, first: i === 0 };
      });
  });
  const undated = milestones.filter((x) => !x.due && x.open > 0);
  if (rows.length === 0 && undated.length === 0)
    return <p className="notice">{m.planning_milestones_empty()}</p>;
  return (
    <section className="card miles-card">
      <div className="months" aria-hidden="true">
        <div />
        <div>
          {Array.from({ length: SPAN_MONTHS }, (_, i) => (
            <span key={i}>{monthName(addMonths(start, i))}</span>
          ))}
        </div>
      </div>
      <ul className="miles">
        {rows.map(({ p, x, left, width, first }) => {
          const done = Math.round((x.closed / (x.open + x.closed)) * 100);
          const late = x.open !== 0 && today.localeCompare(x.due!) > 0;
          return (
            <li key={`${p.id}-${x.number}`} className="mile-row">
              <div className="who">
                {first && (
                  <>
                    <ProjectMark name={p.name} hue={projectHue(p.id)} small />
                    {p.name}
                  </>
                )}
              </div>
              <div className="mile-track" style={hueStyle(p.id)}>
                <span className="today-line" style={{ left: `${pct(today)}%` }} />
                <a
                  className={late ? 'mile late' : 'mile'}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  href={x.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <b>{x.title}</b>
                  <span className="mute">
                    {late
                      ? m.planning_milestone_late({ day: whenDay(x.due!) })
                      : m.planning_milestone_progress({
                          percent: String(done),
                          day: whenDay(x.due!),
                        })}
                  </span>
                  <span className="prog" style={{ width: `${done}%` }} />
                </a>
              </div>
            </li>
          );
        })}
      </ul>
      {undated.length > 0 && (
        <p className="small mute miles-undated">
          {m.planning_milestones_undated({ list: undated.map((x) => x.title).join(', ') })}
        </p>
      )}
    </section>
  );
}

/** One notice per reason, naming its projects (091): sixteen lost repositories make one line. */
function groupByError(projects: { name: string; error: string | null }[]): [string, string[]][] {
  const by = new Map<string, string[]>();
  for (const p of projects) if (p.error) by.set(p.error, [...(by.get(p.error) ?? []), p.name]);
  return [...by];
}
