import { useState, type FormEvent } from 'react';
import { Icon } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { Segments } from '@/ui/kit';
import { CallPicker, type LoopCall } from './CallPicker';
import {
  callThen,
  conditionWords,
  measureName,
  useMeasures,
  type Condition,
  type Op,
} from './words';

type Level = 'observe' | 'propose' | 'act_window';
type Rhythm = 'hourly' | 'daily' | 'weekly';
type Kind = Condition['kind'];

const OPS: Op[] = ['eq', 'lt', 'lte', 'gt', 'gte'];
const OP: Record<Op, () => string> = {
  eq: m.loop_op_eq,
  lt: m.loop_op_lt,
  lte: m.loop_op_lte,
  gt: m.loop_op_gt,
  gte: m.loop_op_gte,
};
const LEVEL: Record<Level, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
};
const THEN: Record<Level, () => string> = {
  observe: m.loop_then_observe,
  propose: m.loop_then_propose,
  act_window: m.loop_then_act_window,
};
const RHYTHM: Record<Rhythm, () => string> = {
  hourly: m.loop_rhythm_hourly,
  daily: m.loop_rhythm_daily,
  weekly: m.loop_rhythm_weekly,
};
/** The rhythm as the loop's sentence says it (« lu chaque jour »). */
const READ: Record<Rhythm | 'event', () => string> = {
  hourly: m.loopmap_rhythm_hourly,
  daily: m.loopmap_rhythm_daily,
  weekly: m.loopmap_rhythm_weekly,
  event: m.loopmap_rhythm_webhook,
};
/** The tool each source asks for, in the notice when it is not linked yet. */
const NEEDS: Record<string, () => string> = {
  hosting: m.loop_new_needs_hosting,
  code_host: m.loop_new_needs_code_host,
  analytics: m.loop_new_needs_analytics,
  errors: m.loop_new_needs_errors,
  sales: m.loop_new_needs_sales,
};

type Asked = Partial<{
  name: string;
  measure: string;
  op: Op;
  value: string;
  when: Condition;
  window: string;
  rhythm: Rhythm;
  level: Level;
  projects: string[];
  criteria: string;
  call: LoopCall;
}>;

const pick = <T extends string>(v: string | null, all: readonly T[]): T | undefined =>
  v && (all as readonly string[]).includes(v) ? (v as T) : undefined;

function parseWhen(raw: string | null): Condition | undefined {
  if (!raw) return undefined;
  try {
    const c = JSON.parse(raw) as Condition;
    return c && typeof c === 'object' && 'kind' in c ? c : undefined;
  } catch {
    return undefined;
  }
}

function parseCall(raw: string | null): LoopCall | undefined {
  if (!raw) return undefined;
  try {
    const c = JSON.parse(raw) as Partial<LoopCall>;
    return typeof c.server === 'string' && typeof c.tool === 'string'
      ? { server: c.server, tool: c.tool, arguments: c.arguments ?? {} }
      : undefined;
  } catch {
    return undefined;
  }
}

/** What the chat's link carries (122, 123): the loop the person's assistant drew, to check and validate. */
function fromLink(): Asked | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  if (!q.get('new')) return null;
  const out: Asked = {};
  const name = q.get('name');
  const measure = q.get('measure');
  const op = pick(q.get('op'), OPS);
  const value = q.get('value');
  const when = parseWhen(q.get('when'));
  const days = q.get('window');
  const rhythm = pick(q.get('rhythm'), ['hourly', 'daily', 'weekly'] as const);
  const level = pick(q.get('level'), ['observe', 'propose', 'act_window'] as const);
  const projects = q.get('projects');
  const criteria = q.getAll('criteria');
  if (name) out.name = name;
  if (measure) out.measure = measure;
  if (op) out.op = op;
  if (value) out.value = value;
  if (when) out.when = when;
  if (days) out.window = days;
  if (rhythm) out.rhythm = rhythm;
  if (level) out.level = level;
  if (projects) out.projects = projects.split(',');
  if (criteria.length) out.criteria = criteria.join('\n');
  const call = parseCall(q.get('call'));
  if (call) out.call = call;
  return out;
}

/** Every measure a condition reads; an event reads its own. */
const measuresIn = (c: Condition, own: string): string[] =>
  c.kind === 'all'
    ? c.of.flatMap((x) => measuresIn(x, own))
    : c.kind === 'event'
      ? [own]
      : [c.measure ?? own];

/**
 * Writing a loop (122, 123): the loop's sentence, word by word, in the same grid as a loop's sheet.
 * It fires on a value, on a change against the period before, or on an event a source raises; a
 * compound condition the chat proposed is kept as it came. Nothing is stored before « Valider ».
 */
export function NewLoop({
  projects,
  onClose,
  onCreated,
}: Readonly<{ projects: number; onClose: () => void; onCreated: (id: string) => void }>) {
  const toast = useToast();
  const { measures: all, events } = useMeasures();
  const list = useApi<{ projects: { id: string; name: string }[] }>('/v1/projects');
  const [asked] = useState(fromLink);
  const when = asked?.when;
  const [kind, setKind] = useState<Kind>(when?.kind ?? 'value');
  const [name, setName] = useState(asked?.name ?? '');
  const [measure, setMeasure] = useState(asked?.measure ?? '');
  const [op, setOp] = useState<Op>(when?.kind === 'value' ? when.op : (asked?.op ?? 'gte'));
  const [value, setValue] = useState(
    when?.kind === 'value' ? String(when.value) : (asked?.value ?? '1'),
  );
  const [direction, setDirection] = useState<'down' | 'up'>(
    when?.kind === 'change' ? when.direction : 'down',
  );
  const [percent, setPercent] = useState(when?.kind === 'change' ? String(when.percent) : '30');
  const [signal, setSignal] = useState(when?.kind === 'event' ? when.signal : '');
  const [count, setCount] = useState(when?.kind === 'event' ? String(when.count) : '1');
  const [days, setDays] = useState(asked?.window ?? '7');
  const [rhythm, setRhythm] = useState<Rhythm>(asked?.rhythm ?? 'daily');
  const [level, setLevel] = useState<Level>(asked?.level ?? 'propose');
  const [some, setSome] = useState<string[] | null>(asked?.projects ?? null);
  const [criteria, setCriteria] = useState(asked?.criteria ?? '');
  const [busy, setBusy] = useState(false);
  // 125: what Pono does when it fires: a task, or a tool of one of the person's MCP servers.
  const [action, setAction] = useState<'task' | 'call'>(asked?.call ? 'call' : 'task');
  const [call, setCall] = useState<LoopCall | null>(asked?.call ?? null);

  const owned = list.result?.ok ? list.result.data.projects : [];
  const own = kind === 'event' ? (events.find((e) => e.signal === signal)?.measure ?? '') : measure;
  const chosen = all.find((x) => x.id === own) ?? null;
  const condition = ((): Condition | null => {
    if (kind === 'all') return when ?? null;
    if (kind === 'value')
      return value.trim() !== '' && Number.isFinite(Number(value))
        ? { kind, op, value: Number(value) }
        : null;
    if (kind === 'change')
      return Number(percent) > 0
        ? { kind, direction, percent: Number(percent), compare: 1, min: 0 }
        : null;
    return signal && Number(count) >= 1 ? { kind, signal, count: Math.round(Number(count)) } : null;
  })();
  const unreadable = condition
    ? measuresIn(condition, own)
        .map((id) => all.find((x) => x.id === id))
        .find((x) => x && !x.available)
    : undefined;
  const ready =
    !!chosen &&
    !!condition &&
    !unreadable &&
    name.trim().length > 0 &&
    (action === 'task' || !!call) &&
    (some === null || some.length > 0);
  const then =
    action === 'call'
      ? call
        ? (callThen(level, call) ?? THEN[level]())
        : m.loop_new_pick_tool()
      : THEN[level]();
  const sentence =
    chosen && condition
      ? conditionWords(condition, chosen.id, Number(days) || 1, chosen.windowed)
      : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const r = await api<{ id: string }>('/v1/loops/paths', {
      method: 'POST',
      body: {
        name: name.trim(),
        measure: chosen.id,
        condition,
        windowDays: Math.min(90, Math.max(1, Number(days) || 7)),
        rhythm: kind === 'event' ? 'hourly' : rhythm,
        level,
        action,
        ...(action === 'call' && call ? { call } : {}),
        ...(some ? { projects: some } : {}),
        criteria: criteria
          .split('\n')
          .map((c) => c.trim())
          .filter(Boolean)
          .slice(0, 5),
      },
    });
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.loop_new_saved());
    onCreated(r.data.id);
  };

  const measureSelect = (
    <select id="loop-new-measure" value={measure} onChange={(e) => setMeasure(e.target.value)}>
      <option value="">{m.loop_new_pick_measure()}</option>
      <optgroup label={m.loop_new_readable()}>
        {all
          .filter((x) => x.available)
          .map((x) => (
            <option key={x.id} value={x.id}>
              {measureName(x.id)}
            </option>
          ))}
      </optgroup>
      <optgroup label={m.loop_new_to_link()}>
        {all
          .filter((x) => !x.available)
          .map((x) => (
            <option key={x.id} value={x.id}>
              {measureName(x.id)}
            </option>
          ))}
      </optgroup>
    </select>
  );
  const period = chosen?.windowed && (
    <label className="loop-new-days">
      <span>{m.loop_new_over()}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={90}
        value={days}
        onChange={(e) => setDays(e.target.value)}
      />
      <span>{m.loop_new_days()}</span>
    </label>
  );

  return (
    <aside className="plan-sheet loop-sheet" aria-label={m.loop_new_title()} role="dialog">
      <div className="plan-sheet-head">
        <span className="plan-mark">
          <Icon name="gauge" />
        </span>
        <div>
          <h3>{m.loop_new_title()}</h3>
          <p>{asked ? m.loop_new_from_chat() : m.loop_new_lead()}</p>
        </div>
        <button type="button" className="icon-btn" aria-label={m.plan_close()} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <form className="plan-sheet-body loop-new" onSubmit={(e) => void submit(e)}>
        <dl className="loop-sentence-grid">
          <dt>
            <label htmlFor="loop-new-name">{m.loop_new_name()}</label>
          </dt>
          <dd>
            <input
              id="loop-new-name"
              type="text"
              maxLength={80}
              value={name}
              placeholder={m.loop_new_name_hint()}
              onChange={(e) => setName(e.target.value)}
            />
          </dd>
          {kind !== 'all' && (
            <>
              <dt>{m.loop_new_kind()}</dt>
              <dd>
                <Segments<Kind>
                  value={kind}
                  onChange={setKind}
                  label={m.loop_new_kind()}
                  items={[
                    { value: 'value', label: m.loop_kind_value() },
                    { value: 'change', label: m.loop_kind_change() },
                    { value: 'event', label: m.loop_kind_event() },
                  ]}
                />
              </dd>
            </>
          )}
          <dt>
            <label htmlFor={kind === 'event' ? 'loop-new-event' : 'loop-new-measure'}>
              {m.loopmap_when()}
            </label>
          </dt>
          <dd className="loop-new-when">
            {kind === 'value' && (
              <>
                {measureSelect}
                <select
                  aria-label={m.loop_new_condition()}
                  value={op}
                  onChange={(e) => setOp(e.target.value as Op)}
                >
                  {OPS.map((o) => (
                    <option key={o} value={o}>
                      {OP[o]()}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={m.loop_new_value()}
                  type="number"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
                {period}
              </>
            )}
            {kind === 'change' && (
              <>
                {measureSelect}
                {period}
                <select
                  aria-label={m.loop_new_condition()}
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'down' | 'up')}
                >
                  <option value="down">{m.loop_new_down()}</option>
                  <option value="up">{m.loop_new_up()}</option>
                </select>
                <label className="loop-new-days">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000}
                    value={percent}
                    onChange={(e) => setPercent(e.target.value)}
                  />
                  <span>{m.loop_new_percent()}</span>
                </label>
                <span className="small soft">{m.loop_new_against()}</span>
              </>
            )}
            {kind === 'event' && (
              <>
                <select
                  id="loop-new-event"
                  value={signal}
                  onChange={(e) => setSignal(e.target.value)}
                >
                  <option value="">{m.loop_new_pick_event()}</option>
                  {events.map((ev) => (
                    <option key={ev.signal} value={ev.signal}>
                      {measureName(ev.measure)}
                    </option>
                  ))}
                </select>
                <label className="loop-new-days">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                  />
                  <span>{m.loop_new_times()}</span>
                </label>
              </>
            )}
            {kind === 'all' && (
              <p className="small">
                <span className="soft">{m.loop_new_compound()}</span> {sentence}
              </p>
            )}
          </dd>
          <dt>{m.loop_new_action()}</dt>
          <dd>
            <Segments<'task' | 'call'>
              value={action}
              onChange={setAction}
              label={m.loop_new_action()}
              items={[
                { value: 'task', label: m.loop_new_action_task() },
                { value: 'call', label: m.loop_new_action_call() },
              ]}
            />
            {action === 'call' && <CallPicker value={call} onChange={setCall} />}
          </dd>
          <dt>{m.loopmap_then()}</dt>
          <dd>{then}</dd>
          <dt>{m.loopmap_how_far()}</dt>
          <dd>
            <Segments<Level>
              value={level}
              onChange={setLevel}
              label={m.loops_level()}
              items={(['observe', 'propose', 'act_window'] as Level[]).map((v) => ({
                value: v,
                label: LEVEL[v](),
              }))}
            />
          </dd>
          <dt>{m.loopmap_on()}</dt>
          <dd>
            <Segments<'all' | 'some'>
              value={some ? 'some' : 'all'}
              onChange={(v) => setSome(v === 'all' ? null : (some ?? []))}
              label={m.loopmap_on()}
              items={[
                { value: 'all', label: m.loopmap_all_projects_line({ n: projects }) },
                { value: 'some', label: m.loop_new_some() },
              ]}
            />
            {some && (
              <ul className="loop-new-projects">
                {owned.map((p) => (
                  <li key={p.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={some.includes(p.id)}
                        onChange={(e) =>
                          setSome(
                            e.target.checked ? [...some, p.id] : some.filter((x) => x !== p.id),
                          )
                        }
                      />
                      {p.name}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </dd>
          {kind !== 'event' && (
            <>
              <dt>{m.loop_new_rhythm()}</dt>
              <dd>
                <Segments<Rhythm>
                  value={rhythm}
                  onChange={setRhythm}
                  label={m.loop_new_rhythm()}
                  items={(['hourly', 'daily', 'weekly'] as Rhythm[]).map((v) => ({
                    value: v,
                    label: RHYTHM[v](),
                  }))}
                />
              </dd>
            </>
          )}
          <dt>
            <label htmlFor="loop-new-done">{m.loop_new_done()}</label>
          </dt>
          <dd>
            <textarea
              id="loop-new-done"
              rows={2}
              value={criteria}
              placeholder={m.loop_new_done_hint()}
              onChange={(e) => setCriteria(e.target.value)}
            />
          </dd>
        </dl>
        {unreadable && (
          <p className="loop-new-notice" role="status">
            <span>
              {m.loop_new_unreadable({
                measure: measureName(unreadable.id),
                tool: unreadable.tool
                  ? nameOf(unreadable.tool)
                  : (NEEDS[unreadable.source]?.() ?? label('kind', unreadable.source)),
              })}
            </span>
            <a className="btn btn-ghost btn-sm" href="/connections">
              {m.loopmap_link_source()}
            </a>
          </p>
        )}
        {sentence && !unreadable && (action === 'task' || call) && (
          <p className="loop-new-read">
            <span className="tiny mute">{m.loop_new_reads()}</span>
            {m.loop_path_when({
              condition: sentence,
              rhythm: READ[kind === 'event' ? 'event' : rhythm](),
            })}
            , {then}
          </p>
        )}
        <div className="loop-new-actions">
          <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
            {m.loop_new_validate()}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {m.loop_new_cancel()}
          </button>
        </div>
      </form>
    </aside>
  );
}
