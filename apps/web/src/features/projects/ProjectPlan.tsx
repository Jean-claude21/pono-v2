import { assistantId } from '@/features/shell/ToolMark';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/lib/api';
import { ago, label } from '@/lib/labels';
import { ToolMark, toolName } from '@/features/shell/ToolMark';
import { ReleaseCompare } from '@/features/home/ReleaseCompare';
import { Icon, type IconName } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';
import { say, useMeasures, type Words } from '@/features/loops/words';

type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';
type StepId = 'ai' | 'sandbox' | 'code' | 'rule' | 'hosting' | 'database';
type Verdict =
  | 'release_waiting'
  | 'production_down'
  | 'release_not_live'
  | 'not_online'
  | 'not_checked'
  | 'all_good';

interface Step {
  id: StepId;
  tone: Tone;
  service: string | null;
  state: string;
  facts: Record<string, string | number | boolean | null>;
}

export interface PlanView {
  steps: Step[];
  canRollBack: boolean;
  verdict: Verdict;
  codingAgents: { agent: string; method: string | null }[];
  /** 128: the tools in force and those the loops really read, each with the loops it feeds. */
  tools: {
    usage: string;
    label: string | null;
    provider: string | null;
    linked: boolean;
    feeds: { id: string; name: Words }[];
  }[];
  loops: {
    count: number;
    levels: Record<string, number>;
    open: number;
    list: { id: string; name: Words; level: string }[];
  };
  goals: {
    measure: string;
    target: number;
    dueOn: string;
    progress: number | null;
    status: string;
  }[];
}

/** Where the person goes from a block: a part of this page, or another page. */
export type PlanPart = 'sandbox' | 'releases' | 'settings' | 'tasks' | 'visits';

interface Block {
  id: string;
  x: number;
  y: number;
  /** The tool's own mark, or Pono's icon. */
  mark: { tool: string } | { icon: IconName };
  name: string;
  kind: string;
  tone: Tone;
  line: string;
  ghost?: boolean;
  /** What the side panel says and offers. */
  facts: string[];
  actions: {
    text: string;
    primary?: boolean;
    part?: PlanPart;
    href?: string;
    external?: boolean;
  }[];
}

type LinkKind = 'go' | 'hot' | 'off';
interface Link {
  from: string;
  fromSide: 'r' | 'b';
  to: string;
  toSide: 'l' | 't';
  text: string;
  kind: LinkKind;
}

const BW = 186;
const BH = 66;
const COL = [20, 300, 580, 860];
const ROW = [30, 195, 360, 525];

const USE: Record<string, () => string> = {
  tasks: m.plan_use_tasks,
  errors: m.plan_use_errors,
  mail: m.plan_use_mail,
  payments: m.plan_use_payments,
  visits: m.plan_use_visits,
  marketing: m.plan_use_marketing,
};

const VERDICT: Record<Verdict, () => string> = {
  release_waiting: m.path_verdict_release_waiting,
  production_down: m.path_verdict_production_down,
  release_not_live: m.path_verdict_release_not_live,
  not_online: m.path_verdict_not_online,
  not_checked: m.path_verdict_not_checked,
  all_good: m.path_verdict_all_good,
};

const LEVEL: Record<string, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
  act_alone: m.loops_level_act_alone,
};

const AGENT_NAME: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex' };

/** The project's plan as blocks and named links (110), from the path and what surrounds it. */
export function planBlocks(view: PlanView): { blocks: Block[]; links: Link[] } {
  const by = Object.fromEntries(view.steps.map((s) => [s.id, s])) as Record<StepId, Step>;
  const blocks: Block[] = [];
  const links: Link[] = [];
  const agent = view.codingAgents[0];
  const ai = by.ai;
  const rule = by.rule;
  const hosting = by.hosting;
  const database = by.database;
  const sandbox = by.sandbox;
  const code = by.code;
  const waiting = rule?.state === 'waiting';
  const number = rule?.facts.number ? String(rule.facts.number) : null;

  blocks.push({
    id: 'agent',
    x: COL[0]!,
    y: ROW[0]!,
    mark: agent ? { tool: agent.agent } : { icon: 'bot' },
    name: agent ? (AGENT_NAME[agent.agent] ?? agent.agent) : m.plan_agent(),
    kind: m.plan_kind_agent(),
    tone: agent ? 'healthy' : 'idle',
    line: agent ? m.plan_agent_connected() : m.plan_agent_none(),
    ghost: !agent,
    facts: agent
      ? [
          m.plan_agent_fact(),
          ...view.codingAgents.slice(1).map((a) => AGENT_NAME[a.agent] ?? a.agent),
        ]
      : [m.plan_agent_none_fact()],
    actions: [
      {
        text: agent ? m.plan_open_agent() : m.plan_connect_agent(),
        primary: !agent,
        href: '/connections',
      },
    ],
  });
  if (sandbox)
    blocks.push({
      id: 'sandbox',
      x: COL[1]!,
      y: ROW[0]!,
      mark: { icon: 'server' },
      name: m.path_sandbox(),
      kind: m.plan_kind_dev(),
      tone: sandbox.tone,
      line: sandbox.state === 'none' ? m.path_sandbox_none() : label('serverStatus', sandbox.state),
      facts: [m.plan_sandbox_fact()],
      actions: [{ text: m.path_open_dev(), primary: true, part: 'sandbox' }],
    });
  if (code)
    blocks.push({
      id: 'code',
      x: COL[2]!,
      y: ROW[0]!,
      mark: { tool: 'github' },
      name:
        String(code.service ?? '')
          .split('/')
          .at(-1) || m.path_code(),
      kind: m.plan_kind_code(),
      tone: code.tone,
      line: m.path_branch({ branch: String(code.facts.branch ?? 'dev') }),
      facts: [
        String(code.service ?? ''),
        m.plan_code_fact({ production: String(code.facts.production ?? 'main') }),
      ],
      actions: [{ text: m.plan_open_tasks(), part: 'tasks' }],
    });
  if (rule)
    blocks.push({
      id: 'rule',
      x: COL[3]!,
      y: ROW[0]!,
      mark: { icon: 'shield' },
      name: m.path_rule(),
      kind: label('mode', String(rule.facts.mode ?? 'ask')),
      tone: rule.tone,
      line: number
        ? `#${number} · ${waiting ? m.path_rule_waiting() : label('releaseStatus', rule.state)}`
        : m.path_no_release(),
      facts: [
        ...(rule.facts.summary ? [String(rule.facts.summary)] : []),
        m.plan_rule_fact({ mode: label('mode', String(rule.facts.mode ?? 'ask')) }),
      ],
      actions: [
        {
          text: waiting ? m.plan_see_version({ n: number ?? '' }) : m.path_open_releases(),
          primary: waiting,
          part: 'releases',
        },
      ],
    });
  if (hosting) {
    const url = typeof hosting.facts.url === 'string' ? hosting.facts.url : null;
    blocks.push({
      id: 'hosting',
      x: COL[3]!,
      y: ROW[1]!,
      mark: hosting.service ? { tool: hosting.service } : { icon: 'globe' },
      name: hosting.service ? toolName(hosting.service) : m.path_hosting(),
      kind: m.plan_kind_online(),
      tone: hosting.tone,
      line: url ? url.replace(/^https?:\/\//u, '') : m.path_not_online(),
      ghost: !hosting.service,
      facts: [
        hosting.state === 'none' ? m.path_not_online() : label('link', hosting.state),
        ...(hosting.facts.lastDeployAt
          ? [m.plan_last_deploy({ when: ago(String(hosting.facts.lastDeployAt)) })]
          : []),
      ],
      actions: url
        ? [
            { text: m.project_open_production(), href: url, external: true },
            { text: m.path_open_releases(), part: 'releases' },
          ]
        : [{ text: m.path_open_releases(), primary: true, part: 'releases' }],
    });
  }
  if (database)
    blocks.push({
      id: 'database',
      x: COL[1]!,
      y: ROW[1]!,
      mark: database.service ? { tool: database.service } : { icon: 'server' },
      name: database.service ? toolName(database.service) : m.path_database(),
      kind: m.plan_kind_base(),
      tone: database.tone,
      line:
        database.state !== 'none'
          ? label('found', database.state)
          : database.facts.connected === false
            ? m.path_database_not_connected()
            : m.path_no_database(),
      ghost: database.state === 'none',
      facts: [m.plan_database_fact()],
      actions:
        database.facts.connected === false
          ? [{ text: m.path_connect_database(), primary: true, href: '/connections#kind-database' }]
          : [{ text: m.path_open_variables(), part: 'settings' }],
    });
  if (ai)
    blocks.push({
      id: 'ai',
      x: COL[0]!,
      y: ROW[1]!,
      // 111: the chat's real mark when its name tells which one it is.
      mark: assistantId(ai.service) ? { tool: assistantId(ai.service)! } : { icon: 'bot' },
      // The chat's token name is the person's own label (« chat agent »…): the block says « Ton IA ».
      name: m.path_ai(),
      kind: m.plan_kind_chat(),
      tone: ai.tone,
      line:
        ai.state === 'none'
          ? m.path_ai_none()
          : ai.facts.lastAt
            ? m.path_last_gesture({ when: ago(String(ai.facts.lastAt)) })
            : m.path_ai_never(),
      ghost: ai.state === 'none',
      facts: [m.plan_ai_fact()],
      actions: [{ text: m.plan_open_ais(), primary: ai.state === 'none', href: '/agents' }],
    });

  // The project's other tools (128): those the loops read stand nearest the loops and feed them;
  // the others follow. The canvas grows a row at a time when there are more.
  const feeding = view.tools.filter((t) => t.feeds.length > 0);
  const standing = view.tools.filter((t) => t.feeds.length === 0);
  const rowY = (r: number) => ROW[r] ?? ROW[0]! + r * (ROW[1]! - ROW[0]!);
  const spots: [number, number][] = [
    [COL[2]!, rowY(2)],
    [COL[2]!, rowY(3)],
    [COL[1]!, rowY(2)],
    [COL[1]!, rowY(3)],
    [COL[0]!, rowY(2)],
    [COL[0]!, rowY(3)],
    [COL[2]!, rowY(1)],
  ];
  for (let r = 4; spots.length < view.tools.length; r += 1)
    spots.push([COL[2]!, rowY(r)], [COL[1]!, rowY(r)], [COL[0]!, rowY(r)]);
  const feedNames = (t: PlanView['tools'][number]) => t.feeds.map((f) => say(f.name));
  const toolBlock = (t: PlanView['tools'][number], id: string, x: number, y: number): Block => {
    const name = t.provider ? toolName(t.provider) : label('kind', t.usage);
    return {
      id,
      x,
      y,
      mark: t.provider ? { tool: t.provider } : { icon: 'plug' },
      name,
      kind: USE[t.usage]?.() ?? t.label ?? label('kind', t.usage),
      tone: t.linked ? 'healthy' : 'idle',
      line: t.linked ? m.plan_tool_linked() : m.plan_tool_not_linked(),
      ghost: !t.linked,
      facts: [
        t.linked ? m.plan_tool_linked_fact() : m.plan_tool_named_fact(),
        ...(t.feeds.length ? [m.plan_tool_feeds({ loops: feedNames(t).join(', ') })] : []),
      ],
      actions: [
        {
          text: t.linked ? m.plan_open_tools() : m.plan_link_tool({ tool: name }),
          primary: !t.linked,
          href: t.linked ? '/connections' : `/connections#kind-${t.usage}`,
        },
      ],
    };
  };
  [...feeding, ...standing].forEach((t, i) => {
    const [x, y] = spots[i]!;
    const id = `tool-${i}`;
    blocks.push(toolBlock(t, id, x, y));
    if (t.feeds.length)
      links.push({
        from: id,
        fromSide: 'r',
        to: 'loops',
        toSide: 'l',
        text: t.linked ? m.plan_link_feeds() : m.plan_link_off(),
        kind: t.linked ? 'go' : 'off',
      });
  });

  blocks.push({
    id: 'loops',
    x: COL[3]!,
    y: ROW[2]!,
    mark: { icon: 'gauge' },
    name: m.nav_loops(),
    kind: String(view.loops.count),
    tone: view.loops.open > 0 ? 'warning' : 'healthy',
    line: m.plan_loops_line({ count: String(view.loops.count), open: String(view.loops.open) }),
    facts: [
      m.plan_loops_fact(),
      // 128: each loop by name, and the project's goals (126).
      ...view.loops.list.map(
        (l) => `${say(l.name)} · ${(LEVEL[l.level] ?? m.loops_level_observe)()}`,
      ),
      ...(view.goals.length
        ? [
            m.plan_goals_fact({
              count: String(view.goals.length),
              reached: String(view.goals.filter((g) => g.status === 'reached').length),
            }),
          ]
        : []),
    ],
    actions: [
      { text: m.plan_open_loops(), href: '/rules' },
      ...(view.goals.length ? [{ text: m.plan_open_goals(), part: 'visits' as const }] : []),
    ],
  });

  const has = (id: string) => blocks.some((b) => b.id === id);
  const push = (l: Link) => has(l.from) && has(l.to) && links.push(l);
  push({
    from: 'agent',
    fromSide: 'r',
    to: 'sandbox',
    toSide: 'l',
    text: agent ? m.plan_link_codes_in() : m.plan_link_off(),
    kind: agent ? 'go' : 'off',
  });
  push({
    from: 'sandbox',
    fromSide: 'r',
    to: 'code',
    toSide: 'l',
    text: m.plan_link_pushes(),
    kind: 'go',
  });
  push({
    from: 'code',
    fromSide: 'r',
    to: 'rule',
    toSide: 'l',
    text: waiting && number ? m.plan_link_proposes_n({ n: number }) : m.plan_link_proposes(),
    kind: waiting ? 'hot' : 'go',
  });
  push({
    from: 'rule',
    fromSide: 'b',
    to: 'hosting',
    toSide: 't',
    text: m.plan_link_releases(),
    kind: hosting?.service ? 'go' : 'off',
  });
  push({
    from: 'hosting',
    fromSide: 'b',
    to: 'loops',
    toSide: 't',
    text: m.plan_link_reads(),
    kind: 'go',
  });
  // The chat hands whole tasks to the agent (063).
  push({
    from: 'agent',
    fromSide: 'b',
    to: 'ai',
    toSide: 't',
    text: m.plan_link_chat(),
    kind: ai && ai.state !== 'none' ? 'go' : 'off',
  });
  // The base serves the site: from the base to the hosting.
  if (has('database') && database?.state !== 'none')
    links.push({
      from: 'database',
      fromSide: 'r',
      to: 'hosting',
      toSide: 'l',
      text: m.plan_link_data(),
      kind: 'go',
    });
  return { blocks, links };
}

function port(b: Block, side: 'r' | 'l' | 't' | 'b'): [number, number] {
  if (side === 'r') return [b.x + BW, b.y + BH / 2];
  if (side === 'l') return [b.x, b.y + BH / 2];
  if (side === 'b') return [b.x + BW / 2, b.y + BH];
  return [b.x + BW / 2, b.y];
}

function BlockMark({ block, size = 18 }: Readonly<{ block: Block; size?: number }>) {
  return 'tool' in block.mark ? (
    <ToolMark name={block.mark.tool} size={size} />
  ) : (
    <Icon name={block.mark.icon} />
  );
}

interface Decision {
  kind: string;
  projectId: string | null;
  projectName: string | null;
  detail: Record<string, unknown>;
}

/** The release that waits, as in À décider (094): two pictures, what moved, decided here. */
function WaitingRelease({
  projectId,
  onDone,
}: Readonly<{ projectId: string; onDone: () => void }>) {
  const data = useApi<{ decisions: Decision[] }>('/v1/decisions');
  const item = data.result?.ok
    ? data.result.data.decisions.find(
        (d) => d.kind === 'release_waiting' && d.projectId === projectId,
      )
    : undefined;
  if (!item) return null;
  const d = item.detail;
  return (
    <ReleaseCompare
      projectId={projectId}
      projectName={item.projectName ?? ''}
      number={Number(d.number ?? 0)}
      before={typeof d.before === 'string' ? d.before : null}
      after={typeof d.after === 'string' ? d.after : null}
      onDone={onDone}
      headless
    />
  );
}

/** The next step of the project, said and done from the plan's status line. */
function nextStep(verdict: Verdict): { part: PlanPart | null; block: string | null } {
  if (verdict === 'release_waiting' || verdict === 'release_not_live')
    return { part: null, block: 'rule' };
  if (verdict === 'production_down' || verdict === 'not_checked')
    return { part: null, block: 'hosting' };
  if (verdict === 'not_online') return { part: 'releases', block: null };
  return { part: null, block: null };
}

/**
 * The project's plan (110, the validated mockup): its blocks and the named links between them, the
 * one next step in the status line, every detail in a side panel. On a phone, the same blocks in
 * the same order, as a list with the link named between each.
 */
export function ProjectPlan({
  projectId,
  onPart,
  onAsk,
  status,
}: Readonly<{
  projectId: string;
  onPart: (part: PlanPart) => void;
  onAsk: () => void;
  status: ReactNode;
}>) {
  const data = useApi<PlanView>(`/v1/projects/${projectId}/path`);
  // 128: the declared tools' names and marks, and their kinds, for the blocks they bring.
  useMeasures();
  const [view, setView] = useState<'plan' | 'list'>('plan');
  const [open, setOpen] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const surface = useRef<HTMLDivElement>(null);
  const plan = data.result?.ok ? planBlocks(data.result.data) : null;
  const height = plan ? Math.max(...plan.blocks.map((b) => b.y + BH)) + 40 : 0;
  const width = COL[3]! + BW + 30;

  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 24) / width));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [width, view, plan !== null]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  if (!data.result) return null;
  if (!data.result.ok || !plan)
    return <p className="notice">{label('error', data.result.ok ? '' : data.result.error.code)}</p>;
  const { verdict } = data.result.data;
  const by = Object.fromEntries(plan.blocks.map((b) => [b.id, b]));
  const selected = open ? by[open] : null;
  const next = nextStep(verdict);
  const go = (a: Block['actions'][number]) => {
    if (a.part) {
      setOpen(null);
      onPart(a.part);
    } else if (a.href) {
      if (a.external) window.open(a.href, '_blank', 'noopener');
      else window.location.assign(a.href);
    }
  };
  const nextButton =
    verdict === 'all_good' ? (
      <button type="button" className="btn btn-primary btn-sm" onClick={onAsk}>
        {m.project_ask_change()}
      </button>
    ) : next.block || next.part ? (
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={() => (next.block ? setOpen(next.block) : next.part && onPart(next.part))}
      >
        {verdict === 'release_waiting' && by.rule?.line.startsWith('#')
          ? m.plan_see_version({ n: by.rule.line.slice(1).split(' ')[0] ?? '' })
          : m.plan_next_open()}
      </button>
    ) : null;

  // The list: the path's order, then the tools and the loops, each with the link that leaves it.
  const order = ['agent', 'sandbox', 'code', 'rule', 'hosting', 'loops', 'database', 'ai'];
  const listed = [
    ...order.map((id) => by[id]).filter((b): b is Block => !!b),
    ...plan.blocks.filter((b) => b.id.startsWith('tool-')),
  ];
  const leaving = (id: string) => plan.links.find((l) => l.from === id && l.text);

  return (
    <section className="plan" aria-label={m.nav_overview()}>
      <div className="plan-status">
        <div className="plan-live">{status}</div>
        <div className="seg" role="group" aria-label={m.plan_view()}>
          <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>
            {m.nav_overview()}
          </button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
            {m.plan_view_list()}
          </button>
        </div>
        <div className={`plan-next tone-${verdict === 'all_good' ? 'healthy' : 'warning'}`}>
          <span>
            <b>{m.plan_next()}</b> {VERDICT[verdict]()}
          </span>
          {nextButton}
        </div>
      </div>
      <div
        className={`plan-work${selected ? ' with-sheet' : ''}${selected?.id === 'rule' && verdict === 'release_waiting' ? ' wide-sheet' : ''}`}
      >
        {view === 'plan' && (
          <div className="plan-surface" ref={surface} style={{ height: height * scale + 60 }}>
            <div className="plan-canvas" style={{ width, height, transform: `scale(${scale})` }}>
              <svg className="plan-links" width={width} height={height} aria-hidden="true">
                {plan.links.map((l) => {
                  const a = by[l.from];
                  const b = by[l.to];
                  if (!a || !b) return null;
                  const [x1, y1] = port(a, l.fromSide);
                  const [x2, y2] = port(b, l.toSide);
                  const vertical = l.fromSide === 'b';
                  const d = vertical
                    ? `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}`
                    : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
                  const lx = vertical ? x1 + 10 : (x1 + x2) / 2;
                  const ly = vertical ? (y1 + y2) / 2 + 4 : y1 - 9;
                  return (
                    <g key={`${l.from}-${l.to}`} className={`plan-link ${l.kind}`}>
                      <path d={d} />
                      <rect className="plan-port" x={x1 - 3.5} y={y1 - 3.5} width={7} height={7} />
                      <rect className="plan-port" x={x2 - 3.5} y={y2 - 3.5} width={7} height={7} />
                      {l.text && (
                        <text x={lx} y={ly} textAnchor={vertical ? 'start' : 'middle'}>
                          {l.text}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              {plan.blocks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`plan-block${b.ghost ? ' ghost' : ''}${open === b.id ? ' sel' : ''}`}
                  style={{ left: b.x, top: b.y, width: BW, height: BH }}
                  aria-pressed={open === b.id}
                  onClick={() => setOpen(open === b.id ? null : b.id)}
                >
                  <span className="plan-row1">
                    <span className="plan-mark">
                      <BlockMark block={b} />
                    </span>
                    <span className="plan-name">{b.name}</span>
                    {b.kind && b.kind !== b.name && <span className="plan-kind">{b.kind}</span>}
                  </span>
                  <span className="plan-row2">
                    <span className={`plan-dot tone-${b.tone}`} aria-hidden="true" />
                    <span>{b.line}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="plan-legend" aria-hidden="true">
              <span className="go">{m.plan_legend_linked()}</span>
              <span className="hot">{m.plan_legend_hot()}</span>
              <span className="off">{m.plan_legend_off()}</span>
            </div>
          </div>
        )}
        <ol
          className={`plan-stack${view === 'list' ? ' shown' : ''}`}
          aria-label={m.plan_view_list()}
        >
          {listed.map((b) => {
            const out = leaving(b.id);
            return (
              <li key={b.id}>
                <button
                  type="button"
                  className={`plan-block${b.ghost ? ' ghost' : ''}${open === b.id ? ' sel' : ''}`}
                  aria-pressed={open === b.id}
                  onClick={() => setOpen(open === b.id ? null : b.id)}
                >
                  <span className="plan-row1">
                    <span className="plan-mark">
                      <BlockMark block={b} />
                    </span>
                    <span className="plan-name">{b.name}</span>
                    {b.kind && b.kind !== b.name && <span className="plan-kind">{b.kind}</span>}
                  </span>
                  <span className="plan-row2">
                    <span className={`plan-dot tone-${b.tone}`} aria-hidden="true" />
                    <span>{b.line}</span>
                  </span>
                </button>
                {out && <span className={`plan-stack-link ${out.kind}`}>{out.text}</span>}
              </li>
            );
          })}
        </ol>
        {selected && (
          <aside className="plan-sheet" aria-label={selected.name} role="dialog">
            <div className="plan-sheet-head">
              <span className="plan-mark">
                <BlockMark block={selected} size={20} />
              </span>
              <div>
                <h3>
                  {selected.name} <span className="plan-kind">{selected.kind}</span>
                </h3>
                <p>
                  <span className={`plan-dot tone-${selected.tone}`} aria-hidden="true" />{' '}
                  {selected.line}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={m.plan_close()}
                onClick={() => setOpen(null)}
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="plan-sheet-body">
              {selected.facts.filter(Boolean).map((f) => (
                <p key={f}>{f}</p>
              ))}
              {selected.id === 'rule' && verdict === 'release_waiting' && (
                <WaitingRelease
                  projectId={projectId}
                  onDone={() => {
                    setOpen(null);
                    data.reload();
                  }}
                />
              )}
              <p className="small mute">{m.plan_sheet_keys()}</p>
            </div>
            {/* The waiting release carries its own decision buttons (094): no second row. */}
            {!(selected.id === 'rule' && verdict === 'release_waiting') && (
              <div className="plan-sheet-foot">
                {selected.actions.map((a) => (
                  <button
                    key={a.text}
                    type="button"
                    className={`btn btn-sm ${a.primary ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => go(a)}
                  >
                    {a.text}
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
