import { useState, type FormEvent } from 'react';
import { Icon } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Segments } from '@/ui/kit';
import { measureName, pathCondition, type LoopPathView } from './words';

type Level = 'observe' | 'propose' | 'act_window';
type Op = LoopPathView['op'];
type Rhythm = LoopPathView['rhythm'];

interface Measure {
  id: string;
  source: string;
  windowed: boolean;
  available: boolean;
}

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
const READ: Record<Rhythm, () => string> = {
  hourly: m.loopmap_rhythm_hourly,
  daily: m.loopmap_rhythm_daily,
  weekly: m.loopmap_rhythm_weekly,
};
/** The tool each source asks for, in the notice when it is not linked yet. */
const NEEDS: Record<string, () => string> = {
  hosting: m.loop_new_needs_hosting,
  code_host: m.loop_new_needs_code_host,
  analytics: m.loop_new_needs_analytics,
  errors: m.loop_new_needs_errors,
  sales: m.loop_new_needs_sales,
};

/** What the chat's link carries (122): the loop the person's assistant drew, to check and validate. */
type Asked = Partial<{
  name: string;
  measure: string;
  op: Op;
  value: string;
  window: string;
  rhythm: Rhythm;
  level: Level;
  projects: string[];
  criteria: string;
}>;

function fromLink(): Asked | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  if (!q.get('new')) return null;
  const pick = <T extends string>(v: string | null, all: readonly T[]) =>
    v && (all as readonly string[]).includes(v) ? (v as T) : undefined;
  return {
    ...(q.get('name') ? { name: q.get('name')! } : {}),
    ...(q.get('measure') ? { measure: q.get('measure')! } : {}),
    ...(pick(q.get('op'), OPS) ? { op: pick(q.get('op'), OPS)! } : {}),
    ...(q.get('value') ? { value: q.get('value')! } : {}),
    ...(q.get('window') ? { window: q.get('window')! } : {}),
    ...(pick(q.get('rhythm'), ['hourly', 'daily', 'weekly'] as const)
      ? { rhythm: q.get('rhythm') as Rhythm }
      : {}),
    ...(pick(q.get('level'), ['observe', 'propose', 'act_window'] as const)
      ? { level: q.get('level') as Level }
      : {}),
    ...(q.get('projects') ? { projects: q.get('projects')!.split(',') } : {}),
    ...(q.getAll('criteria').length ? { criteria: q.getAll('criteria').join('\n') } : {}),
  };
}

/**
 * Writing a loop (122): the loop's sentence, word by word, in the same grid as a loop's sheet.
 * Pono says at once whether it can read the measure; nothing is stored before « Valider ».
 */
export function NewLoop({
  projects,
  onClose,
  onCreated,
}: Readonly<{ projects: number; onClose: () => void; onCreated: (id: string) => void }>) {
  const toast = useToast();
  const measures = useApi<{ measures: Measure[] }>('/v1/measures');
  const list = useApi<{ projects: { id: string; name: string }[] }>('/v1/projects');
  const [asked] = useState(fromLink);
  const [name, setName] = useState(asked?.name ?? '');
  const [measure, setMeasure] = useState(asked?.measure ?? '');
  const [op, setOp] = useState<Op>(asked?.op ?? 'gte');
  const [value, setValue] = useState(asked?.value ?? '1');
  const [days, setDays] = useState(asked?.window ?? '7');
  const [rhythm, setRhythm] = useState<Rhythm>(asked?.rhythm ?? 'daily');
  const [level, setLevel] = useState<Level>(asked?.level ?? 'propose');
  const [some, setSome] = useState<string[] | null>(asked?.projects ?? null);
  const [criteria, setCriteria] = useState(asked?.criteria ?? '');
  const [busy, setBusy] = useState(false);

  const all = measures.result?.ok ? measures.result.data.measures : [];
  const chosen = all.find((x) => x.id === measure) ?? null;
  const owned = list.result?.ok ? list.result.data.projects : [];
  const path: LoopPathView | null = chosen
    ? {
        name,
        measure: chosen.id,
        projects: some,
        windowDays: Number(days) || 1,
        windowed: chosen.windowed,
        op,
        value: Number(value),
        rhythm,
      }
    : null;
  const ready =
    !!path &&
    chosen!.available &&
    name.trim().length > 0 &&
    value.trim() !== '' &&
    Number.isFinite(Number(value)) &&
    (some === null || some.length > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const r = await api<{ id: string }>('/v1/loops/paths', {
      method: 'POST',
      body: {
        name: name.trim(),
        measure,
        op,
        value: Number(value),
        windowDays: Math.min(90, Math.max(1, Number(days) || 7)),
        rhythm,
        level,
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
          <dt>
            <label htmlFor="loop-new-measure">{m.loopmap_when()}</label>
          </dt>
          <dd className="loop-new-when">
            <select
              id="loop-new-measure"
              value={measure}
              onChange={(e) => setMeasure(e.target.value)}
            >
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
            {chosen?.windowed && (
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
            )}
          </dd>
          <dt>{m.loopmap_then()}</dt>
          <dd>{THEN[level]()}</dd>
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
        {chosen && !chosen.available && (
          <p className="loop-new-notice" role="status">
            <span>
              {m.loop_new_unreadable({
                measure: measureName(chosen.id),
                tool: NEEDS[chosen.source]?.() ?? chosen.source,
              })}
            </span>
            <a className="btn btn-ghost btn-sm" href="/connections">
              {m.loopmap_link_source()}
            </a>
          </p>
        )}
        {path && chosen?.available && (
          <p className="loop-new-read">
            <span className="tiny mute">{m.loop_new_reads()}</span>
            {m.loop_path_when({ condition: pathCondition(path), rhythm: READ[rhythm]() })},{' '}
            {THEN[level]()}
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
