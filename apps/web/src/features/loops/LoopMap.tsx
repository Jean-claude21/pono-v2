import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/features/shell/ui';
import { ToolMark } from '@/features/shell/ToolMark';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import { nameOf } from '@/lib/providers';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { Segments } from '@/ui/kit';
import { NewLoop } from './NewLoop';
import { pathCondition, type LoopPathView } from './words';

type Level = 'observe' | 'propose' | 'act_window' | 'act_alone';
/** Where a loop reads: a kind of tool, or `pono` (its own records); open since 121. */
type Source = string;
type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';

interface Run {
  at: string;
  projectId: string | null;
  project: string | null;
  title: string;
  occurrences: number;
  resolved: boolean;
  task: number | null;
}

export interface LoopView {
  id: string;
  /** 121: the person's words for a loop they wrote; null for Pono's own. */
  name: string | null;
  custom: LoopPathView | null;
  ceiling: Level;
  source: Source;
  trigger: 'hourly' | 'daily' | 'webhook' | 'weekly';
  level: Level;
  threshold: { value: number; unit: 'percent' | 'count'; min: number; max: number } | null;
  action: 'task' | 'rollback';
  reversible: boolean;
  open: number;
  providers: string[];
  history: Run[];
  month: { fired: number; projects: number };
}

const NAME: Record<string, () => string> = {
  site_down: m.loop_name_site_down,
  deploy_failed: m.loop_name_deploy_failed,
  dependency: m.loop_name_dependency,
  visits_drop: m.loop_name_visits_drop,
  error: m.loop_name_error,
  ci_failed: m.loop_name_ci_failed,
  post_release: m.loop_name_post_release,
  no_sales: m.loop_name_no_sales,
  sales_drop: m.loop_name_sales_drop,
  sales_up: m.loop_name_sales_up,
  visits_week: m.loop_name_visits_week,
};

/** What the source says, for « Quand <tool> dit que … ». */
const SAYS: Record<string, (n: string) => string> = {
  site_down: () => m.loopmap_says_site_down(),
  deploy_failed: () => m.loopmap_says_deploy_failed(),
  dependency: () => m.loopmap_says_dependency(),
  visits_drop: (n) => m.loopmap_says_visits_drop({ n }),
  error: (n) => m.loopmap_says_error({ n }),
  ci_failed: () => m.loopmap_says_ci_failed(),
  post_release: () => m.loopmap_says_post_release(),
  no_sales: () => m.loopmap_says_no_sales(),
  sales_drop: () => m.loopmap_says_sales_drop(),
  sales_up: () => m.loopmap_says_sales_up(),
  visits_week: () => m.loopmap_says_visits_week(),
};

const TEST: Record<string, () => string> = {
  site_down: m.loopmap_test_site_down,
  deploy_failed: m.loopmap_test_deploy_failed,
  dependency: m.loopmap_test_dependency,
  visits_drop: m.loopmap_test_visits_drop,
  error: m.loopmap_test_error,
  ci_failed: m.loopmap_test_ci_failed,
  post_release: m.loopmap_test_post_release,
  no_sales: m.loopmap_test_no_sales,
  sales_drop: m.loopmap_test_sales_drop,
  sales_up: m.loopmap_test_sales_up,
  visits_week: m.loopmap_test_visits_week,
};

const SOURCE: Record<Source, () => string> = {
  hosting: m.loopmap_source_hosting,
  code_host: m.loopmap_source_code_host,
  analytics: m.loopmap_source_analytics,
  errors: m.loopmap_source_errors,
  sales: m.loopmap_source_sales,
  pono: m.loopmap_source_pono,
};
const sourceName = (s: Source) => SOURCE[s]?.() ?? s;

const SOURCE_ICON: Record<Source, IconName> = {
  hosting: 'globe',
  code_host: 'code',
  analytics: 'chart',
  errors: 'alert',
  sales: 'plug',
  pono: 'gauge',
};

/** A loop reads now when its tool is linked, or when it reads Pono's own records (121). */
const reads = (l: LoopView) => l.providers.length > 0 || l.source === 'pono';
/** Its name: the person's own words for a written loop. */
const loopName = (l: LoopView) => l.name ?? NAME[l.id]?.() ?? l.id;
const says = (l: LoopView, n: string) =>
  l.custom ? pathCondition(l.custom) : (SAYS[l.id]?.(n) ?? l.id);
const testOf = (l: LoopView) =>
  l.custom ? m.loop_path_test({ condition: pathCondition(l.custom) }) : (TEST[l.id]?.() ?? l.id);
const ORDER: Level[] = ['observe', 'propose', 'act_window', 'act_alone'];

const RHYTHM: Record<string, () => string> = {
  hourly: m.loopmap_rhythm_hourly,
  daily: m.loopmap_rhythm_daily,
  webhook: m.loopmap_rhythm_webhook,
  weekly: m.loopmap_rhythm_weekly,
};

const LEVEL: Record<Level, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
  act_alone: m.loops_level_act_alone,
};

const THEN: Record<Level, () => string> = {
  observe: m.loop_then_observe,
  propose: m.loop_then_propose,
  act_window: m.loop_then_act_window,
  act_alone: m.loop_then_act_alone,
};
const THEN_ROLLBACK: Record<Level, () => string> = {
  observe: m.loop_then_observe,
  propose: m.loop_then_propose_rollback,
  act_window: m.loop_then_act_window_rollback,
  act_alone: m.loop_then_act_alone_rollback,
};

const SOURCES: Source[] = ['hosting', 'code_host', 'errors', 'analytics', 'sales', 'pono'];
const BW = 196;
const BH = 66;
const X = { source: 10, loop: 330, all: 650 };

interface Block {
  id: string;
  x: number;
  y: number;
  name: string;
  kind: string;
  line: string;
  tone: Tone;
  ghost: boolean;
  mark: { tool: string } | { icon: IconName };
}
interface Link {
  from: string;
  to: string;
  text: string;
  kind: 'go' | 'hot' | 'off';
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const recent = (l: LoopView): boolean =>
  !!l.history[0] && Date.now() - new Date(l.history[0].at).getTime() < 30 * 86_400_000;

/** The map's blocks: the sources Pono reads, its loops, the projects they watch (validated mockup). */
function mapOf(all: LoopView[], projects: number) {
  // Known sources in their order, then any a newer tool brought.
  const used = [
    ...SOURCES.filter((s) => all.some((l) => l.source === s)),
    ...[...new Set(all.map((l) => l.source))].filter((s) => !SOURCES.includes(s)),
  ];
  // Grouped by source, so each source faces its loops and the links do not cross.
  const loops = used.flatMap((s) => all.filter((l) => l.source === s));
  const blocks: Block[] = [];
  const links: Link[] = [];
  const loopY = (i: number) => 20 + i * 86;
  const height = loopY(loops.length - 1) + BH;
  used.forEach((s) => {
    const providers = loops.find((l) => l.source === s)!.providers;
    const own = s === 'pono';
    const linked = providers.length > 0 || own;
    const mine = loops.flatMap((l, i) => (l.source === s ? [loopY(i)] : []));
    blocks.push({
      id: `source-${s}`,
      x: X.source,
      y: Math.round((mine[0]! + mine[mine.length - 1]!) / 2),
      name: own ? sourceName(s) : linked ? providers.map(nameOf).join(' · ') : sourceName(s),
      kind: '',
      line: own
        ? m.loopmap_source_pono_line()
        : linked
          ? `${sourceName(s)} · ${m.plan_legend_linked()}`
          : m.plan_legend_off(),
      tone: linked ? 'healthy' : 'idle',
      ghost: !linked,
      mark: providers[0] ? { tool: providers[0] } : { icon: SOURCE_ICON[s] ?? 'plug' },
    });
  });
  loops.forEach((l, i) => {
    const linked = reads(l);
    blocks.push({
      id: l.id,
      x: X.loop,
      y: loopY(i),
      name: loopName(l),
      kind: l.open ? m.loopmap_open_short({ n: l.open }) : '',
      line: linked
        ? `${LEVEL[l.level]()} · ${RHYTHM[l.trigger]?.() ?? l.trigger}`
        : m.loopmap_waiting_source(),
      tone: !linked ? 'idle' : l.open ? 'warning' : 'healthy',
      ghost: !linked,
      mark: { icon: 'gauge' },
    });
    links.push({
      from: `source-${l.source}`,
      to: l.id,
      text: '',
      kind: !linked ? 'off' : recent(l) ? 'hot' : 'go',
    });
    links.push({ from: l.id, to: 'all', text: '', kind: linked ? (l.open ? 'hot' : 'go') : 'off' });
  });
  blocks.push({
    id: 'all',
    x: X.all,
    y: Math.round(height / 2 - BH / 2),
    name: m.loopmap_all_projects(),
    kind: String(projects),
    line: m.loopmap_all_projects_line({ n: projects }),
    tone: 'healthy',
    ghost: false,
    mark: { icon: 'folder' },
  });
  return { blocks, links, width: X.all + BW + 20, height: height + 30 };
}

function Mark({ block }: Readonly<{ block: Block }>) {
  return 'tool' in block.mark ? (
    <ToolMark name={block.mark.tool} />
  ) : (
    <Icon name={block.mark.icon} />
  );
}

function BlockFace({ block }: Readonly<{ block: Block }>) {
  return (
    <>
      <span className="plan-row1">
        <span className="plan-mark">
          <Mark block={block} />
        </span>
        <span className="plan-name">{block.name}</span>
        {block.kind && <span className="plan-kind">{block.kind}</span>}
      </span>
      <span className="plan-row2">
        <span className={`plan-dot tone-${block.tone}`} aria-hidden="true" />
        <span>{block.line}</span>
      </span>
    </>
  );
}

/**
 * The loops map (119, the validated mockup): where Pono reads, the loops, the projects they watch.
 * A loop opens as its sentence (Quand, Alors, Jusqu'où, Sur), its circuit with the last run lit, and
 * its last 30 days.
 */
export function LoopMap() {
  const data = useApi<{
    loops: LoopView[];
    projects: number;
    rhythm: { floorMinutes: number; webhooksFirst: boolean };
  }>('/v1/loops');
  const [view, setView] = useState<'map' | 'list'>('map');
  // 122: « new » is the loop being written; the chat's link opens it filled in.
  const [open, setOpen] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    return q.get('new') ? 'new' : q.get('loop');
  });
  const [scale, setScale] = useState(1);
  const surface = useRef<HTMLDivElement>(null);
  const ok = data.result?.ok ? data.result.data : null;
  const map = ok ? mapOf(ok.loops, ok.projects) : null;

  useEffect(() => {
    const el = surface.current;
    if (!el || !map) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 24) / map.width));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [map?.width, view, open]);
  // The address follows what is open, so a validated loop does not reopen as « new » on reload.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (open === 'new') return;
    url.search = open ? `?loop=${open}` : '';
    window.history.replaceState(null, '', url);
  }, [open]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  if (!data.result) return null;
  if (!ok || !map)
    return <p className="notice">{label('error', data.result.ok ? '' : data.result.error.code)}</p>;
  const by = Object.fromEntries(map.blocks.map((b) => [b.id, b]));
  const watching = ok.loops.filter(reads).length;
  const waiting = ok.loops.filter((l) => !reads(l));
  const selected = ok.loops.find((l) => l.id === open) ?? null;
  const writing = open === 'new';
  const pick = (id: string) =>
    setOpen(open === id || !ok.loops.some((l) => l.id === id) ? null : id);

  return (
    <>
      <section className="plan loopmap" aria-label={m.nav_loops()}>
        <div className="plan-status">
          <div className="plan-live">
            {m.loopmap_status({
              n: ok.loops.length,
              watching,
              waiting: waiting.length,
            })}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm loopmap-write"
            aria-pressed={writing}
            onClick={() => setOpen(writing ? null : 'new')}
          >
            <Icon name="plus" /> {m.loop_new_write()}
          </button>
          <div className="seg" role="group" aria-label={m.plan_view()}>
            <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>
              {m.loopmap_view_map()}
            </button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
              {m.plan_view_list()}
            </button>
          </div>
          {waiting[0] && (
            <div className="plan-next tone-warning">
              <span>
                {m.loopmap_next({
                  source: sourceName(waiting[0].source),
                  loop: loopName(waiting[0]),
                })}
              </span>
              <a className="btn btn-primary btn-sm" href="/connections">
                {m.loopmap_link_source()}
              </a>
            </div>
          )}
        </div>
        <div className={`plan-work${selected || writing ? ' with-sheet wide-sheet' : ''}`}>
          {view === 'map' && (
            <div className="plan-surface" ref={surface} style={{ height: map.height * scale + 70 }}>
              <div className="loopmap-cols" aria-hidden="true" style={{ fontSize: 11 }}>
                <span style={{ left: 12 + X.source * scale }}>{m.loopmap_col_sources()}</span>
                <span style={{ left: 12 + X.loop * scale }}>{m.loopmap_col_loops()}</span>
                <span style={{ left: 12 + X.all * scale }}>{m.loopmap_col_projects()}</span>
              </div>
              <div
                className="plan-canvas"
                style={{
                  width: map.width,
                  height: map.height,
                  transform: `scale(${scale})`,
                  marginTop: 22,
                }}
              >
                <svg
                  className="plan-links"
                  width={map.width}
                  height={map.height}
                  aria-hidden="true"
                >
                  {map.links.map((l) => {
                    const a = by[l.from];
                    const b = by[l.to];
                    if (!a || !b) return null;
                    const [x1, y1] = [a.x + BW, a.y + BH / 2];
                    const [x2, y2] = [b.x, b.y + BH / 2];
                    return (
                      <g key={`${l.from}-${l.to}`} className={`plan-link ${l.kind}`}>
                        <path
                          d={`M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`}
                        />
                        <rect
                          className="plan-port"
                          x={x1 - 3.5}
                          y={y1 - 3.5}
                          width={7}
                          height={7}
                        />
                        <rect
                          className="plan-port"
                          x={x2 - 3.5}
                          y={y2 - 3.5}
                          width={7}
                          height={7}
                        />
                        {l.text && (
                          <text x={x2 - 46} y={y2 - 8} textAnchor="middle">
                            {l.text}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
                {map.blocks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`plan-block${b.ghost ? ' ghost' : ''}${open === b.id ? ' sel' : ''}`}
                    style={{ left: b.x, top: b.y, width: BW, height: BH }}
                    aria-pressed={open === b.id}
                    onClick={() => pick(b.id)}
                  >
                    <BlockFace block={b} />
                  </button>
                ))}
              </div>
              <div className="plan-legend" aria-hidden="true">
                <span className="go">{m.plan_legend_linked()}</span>
                <span className="hot">{m.loopmap_legend_hot()}</span>
                <span className="off">{m.plan_legend_off()}</span>
              </div>
            </div>
          )}
          <ol
            className={`plan-stack${view === 'list' ? ' shown' : ''}`}
            aria-label={m.plan_view_list()}
          >
            {ok.loops.map((l) => {
              const b = by[l.id]!;
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    className={`plan-block${b.ghost ? ' ghost' : ''}${open === l.id ? ' sel' : ''}`}
                    aria-pressed={open === l.id}
                    onClick={() => pick(l.id)}
                  >
                    <BlockFace block={b} />
                  </button>
                </li>
              );
            })}
          </ol>
          {writing && (
            <NewLoop
              projects={ok.projects}
              onClose={() => setOpen(null)}
              onCreated={(id) => {
                data.reload();
                setOpen(id);
              }}
            />
          )}
          {selected && (
            <LoopSheet
              loop={selected}
              projects={ok.projects}
              onClose={() => setOpen(null)}
              onChange={data.reload}
            />
          )}
        </div>
        <p className="loopmap-limits small mute">
          {m.loopmap_limits({ minutes: ok.rhythm.floorMinutes })}
        </p>
      </section>
      <LoopTemplates loops={ok.loops} onApplied={data.reload} />
    </>
  );
}

interface Template {
  id: string;
  name: { fr: string; en: string };
  description: { fr: string; en: string };
  loops: Record<string, { level: Level; threshold: number | null }>;
}

/**
 * Loop templates (120): files that set several loops at once. Each says what it would change on
 * this account before it is applied; the account's own settings export as the same kind of file.
 */
function LoopTemplates({
  loops,
  onApplied,
}: Readonly<{ loops: LoopView[]; onApplied: () => void }>) {
  const data = useApi<{ templates: Template[] }>('/v1/loops/templates');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [asked] = useState(() =>
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('template'),
  );
  const locale = getLocale() === 'en' ? 'en' : 'fr';
  useEffect(() => {
    if (asked && data.result?.ok)
      document.getElementById(`template-${asked}`)?.scrollIntoView({ block: 'center' });
  }, [asked, data.result?.ok]);
  const done = (r: Awaited<ReturnType<typeof api<{ applied: number }>>>) => {
    setBusy(false);
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.looptpl_applied({ n: r.data.applied }));
    onApplied();
  };
  const apply = async (id: string) => {
    setBusy(true);
    done(await api<{ applied: number }>(`/v1/loops/templates/${id}/apply`, { method: 'POST' }));
  };
  const fromFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    done(
      await api<{ applied: number }>('/v1/loops/import', {
        method: 'POST',
        body: { text: await file.text() },
      }),
    );
  };
  if (!data.result?.ok) return null;
  const now = new Map(loops.map((l) => [l.id, l]));
  return (
    <section className="card loop-templates" aria-labelledby="loop-templates-title">
      <div className="spread">
        <h2 id="loop-templates-title" className="card-title-text">
          {m.looptpl_title()}
        </h2>
        <div className="row">
          <a className="btn btn-ghost btn-sm" href="/v1/loops/export" download="pono-loops.yaml">
            {m.looptpl_export()}
          </a>
          <label className="btn btn-ghost btn-sm">
            {m.looptpl_import()}
            <input
              type="file"
              accept=".yaml,.yml,text/yaml"
              hidden
              onChange={(e) => void fromFile(e.target.files?.[0])}
            />
          </label>
        </div>
      </div>
      <p className="small soft mt-sm">{m.looptpl_lead()}</p>
      <ul className="loop-template-list">
        {data.result.data.templates.map((t) => {
          const changes = Object.entries(t.loops).filter(([id, s]) => {
            const c = now.get(id);
            return (
              c &&
              (c.level !== s.level || (s.threshold !== null && s.threshold !== c.threshold?.value))
            );
          });
          return (
            <li key={t.id} id={`template-${t.id}`} className={asked === t.id ? 'asked' : ''}>
              <div className="spread">
                <strong>{t.name[locale]}</strong>
                {asked === t.id && <span className="tag tag-warn">{m.looptpl_asked()}</span>}
              </div>
              <p className="small soft">{t.description[locale]}</p>
              {changes.length ? (
                <ul className="loop-template-changes tiny">
                  {changes.map(([id, s]) => (
                    <li key={id}>
                      <b>{NAME[id]?.() ?? id}</b> {LEVEL[now.get(id)!.level]()} → {LEVEL[s.level]()}
                      {s.threshold !== null && ` (${s.threshold})`}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="tiny mute">{m.looptpl_same()}</p>
              )}
              <div>
                <button
                  type="button"
                  className={`btn btn-sm ${asked === t.id ? 'btn-primary' : 'btn-ghost'}`}
                  disabled={busy || changes.length === 0}
                  onClick={() => void apply(t.id)}
                >
                  {m.looptpl_apply()}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One loop, opened: its sentence, how far it may go, its circuit, its last 30 days. */
function LoopSheet({
  loop,
  projects,
  onClose,
  onChange,
}: Readonly<{ loop: LoopView; projects: number; onClose: () => void; onChange: () => void }>) {
  const toast = useToast();
  const [threshold, setThreshold] = useState(loop.threshold ? String(loop.threshold.value) : '');
  useEffect(() => setThreshold(loop.threshold ? String(loop.threshold.value) : ''), [loop]);
  const save = async (level: Level, value: number | null = loop.threshold?.value ?? null) => {
    const r = await api(`/v1/loops/${loop.id}`, {
      method: 'PUT',
      body: { level, ...(loop.threshold ? { threshold: value } : {}) },
    });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.loops_saved());
    onChange();
  };
  // As far as the loop may go: « act alone » only where it can be undone, « propose » through an aggregator.
  const levels = ORDER.slice(0, ORDER.indexOf(loop.ceiling) + 1);
  const linked = reads(loop);
  const tool = loop.providers.length
    ? loop.providers.map(nameOf).join(', ')
    : sourceName(loop.source);
  const remove = async () => {
    if (!window.confirm(m.loop_path_delete_confirm({ name: loopName(loop) }))) return;
    const r = await api(`/v1/loops/paths/${loop.id}`, { method: 'DELETE' });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.loop_path_deleted());
    onClose();
    onChange();
  };
  const last = loop.history[0];
  const lit = !!last && recent(loop);
  const n = threshold || String(loop.threshold?.value ?? '');
  // The circuit, as in the plan: source, test, action, the person, the effect; the last run lit.
  const steps: { name: string; kind: string; line: string; on: boolean; tone: Tone }[] = [
    {
      name: tool,
      kind: m.loopmap_kind_source(),
      line: linked ? (RHYTHM[loop.trigger]?.() ?? loop.trigger) : m.plan_legend_off(),
      on: lit,
      tone: linked ? 'healthy' : 'idle',
    },
    {
      name: testOf(loop),
      kind: m.loopmap_kind_test(),
      line: last ? m.loopmap_test_last({ day: when(last.at) }) : m.loopmap_test_never(),
      on: lit,
      tone: lit ? 'active' : 'healthy',
    },
    {
      name: loop.action === 'rollback' ? m.loopmap_action_rollback() : m.loopmap_action_task(),
      kind: m.loopmap_kind_action(),
      line: loop.level === 'observe' ? m.loopmap_action_observe() : LEVEL[loop.level](),
      on: lit && loop.level !== 'observe',
      tone: lit && loop.level !== 'observe' ? 'active' : 'idle',
    },
    {
      name: loop.level === 'propose' ? m.nav_decide() : m.loopmap_you_journal(),
      kind: m.loopmap_kind_you(),
      line: loop.level === 'propose' ? m.loopmap_you_decide() : m.loopmap_you_see(),
      on: lit,
      tone: lit ? 'active' : 'idle',
    },
    {
      name: m.loopmap_effect(),
      kind: '',
      line: last ? (last.resolved ? m.loopmap_effect_done() : m.loopmap_effect_open()) : '—',
      on: lit && !!last?.resolved,
      tone: last ? (last.resolved ? 'healthy' : 'warning') : 'idle',
    },
  ];
  return (
    <aside className="plan-sheet loop-sheet" aria-label={loopName(loop)} role="dialog">
      <div className="plan-sheet-head">
        <span className="plan-mark">
          <Icon name="gauge" />
        </span>
        <div>
          <h3>{loopName(loop)}</h3>
          <p>
            <span className={`plan-dot tone-${linked ? 'healthy' : 'idle'}`} aria-hidden="true" />
            {last
              ? m.loopmap_last_run({ day: when(last.at) })
              : linked
                ? m.loopmap_never()
                : m.loopmap_waiting_source()}
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label={m.plan_close()} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="plan-sheet-body">
        <dl className="loop-sentence-grid">
          <dt>{m.loopmap_when()}</dt>
          <dd>
            <em>{tool}</em> {m.loopmap_says()} {says(loop, n)}
          </dd>
          <dt>{m.loopmap_then()}</dt>
          <dd>{(loop.action === 'rollback' ? THEN_ROLLBACK : THEN)[loop.level]()}</dd>
          <dt>{m.loopmap_how_far()}</dt>
          <dd>
            <Segments<Level>
              value={loop.level}
              onChange={(v) => void save(v)}
              label={m.loops_level()}
              items={levels.map((v) => ({ value: v, label: LEVEL[v]() }))}
            />
            {loop.threshold && (
              <label className="loop-threshold small mt-sm">
                <span>
                  {loop.threshold.unit === 'percent' ? m.loops_percent() : m.loops_count()}
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={loop.threshold.min}
                  max={loop.threshold.max}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                />
                {threshold !== String(loop.threshold.value) && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void save(loop.level, Number(threshold))}
                  >
                    {m.catalog_save()}
                  </button>
                )}
              </label>
            )}
          </dd>
          <dt>{m.loopmap_on()}</dt>
          <dd>
            {loop.custom?.projects
              ? m.loop_path_scope({ n: loop.custom.projects.length })
              : m.loopmap_all_projects_line({ n: projects })}
          </dd>
        </dl>
        <p className="h4 loop-h">{m.loopmap_circuit()}</p>
        <ol className="loop-circuit">
          {steps.map((s) => (
            <li key={s.kind + s.name} className={s.on ? 'on' : ''}>
              <span className="loop-circuit-name">
                <span className={`plan-dot tone-${s.tone}`} aria-hidden="true" />
                {s.name}
                {s.kind && <span className="plan-kind">{s.kind}</span>}
              </span>
              <span className="loop-circuit-line">{s.line}</span>
            </li>
          ))}
        </ol>
        <p className="h4 loop-h">{m.loopmap_history()}</p>
        <p>
          {loop.month.fired
            ? m.loopmap_month({ n: loop.month.fired, projects: loop.month.projects })
            : m.loopmap_month_none()}
        </p>
        {loop.history.length > 0 && (
          <ul className="loop-history">
            {loop.history.map((h) => (
              <li key={h.at + h.title}>
                <span className="mono tiny">{when(h.at)}</span>
                <span>
                  {h.project && <b>{h.project}</b>}{' '}
                  {loop.trigger === 'weekly' && !loop.custom
                    ? (SAYS[loop.id]?.('') ?? h.title)
                    : h.title}
                  {h.occurrences > 1 && ` · ${m.loopmap_times({ n: h.occurrences })}`}
                </span>
                <span className={`tag ${h.resolved ? 'tag-good' : 'tag-warn'}`}>
                  {h.resolved ? m.loopmap_effect_done() : m.loopmap_effect_open()}
                </span>
              </li>
            ))}
          </ul>
        )}
        {loop.custom && (
          <p className="loop-path-foot">
            <span className="tiny mute">{m.loop_path_mine()}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove()}>
              {m.loop_path_delete()}
            </button>
          </p>
        )}
      </div>
    </aside>
  );
}
