import { useState, type KeyboardEvent } from 'react';
import { useApi } from '@/lib/api';
import { ToolMark, toolName } from '@/features/shell/ToolMark';
import { ago, label, money } from '@/lib/labels';
import { Card } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

type StepId = 'ai' | 'sandbox' | 'code' | 'rule' | 'hosting' | 'database';
type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';

interface Step {
  id: StepId;
  tone: Tone;
  service: string | null;
  state: string;
  facts: Record<string, string | number | boolean | null>;
}

interface PathView {
  steps: Step[];
  canRollBack: boolean;
  verdict:
    | 'release_waiting'
    | 'production_down'
    | 'release_not_live'
    | 'not_online'
    | 'not_checked'
    | 'all_good';
}

/** Where each step sits: its column, and its lane (the person's accounts above, Pono's below). */
const LAYOUT: Record<StepId, { col: number; lane: 'mine' | 'pono' }> = {
  ai: { col: 0, lane: 'mine' },
  sandbox: { col: 1, lane: 'pono' },
  code: { col: 2, lane: 'mine' },
  rule: { col: 3, lane: 'pono' },
  hosting: { col: 4, lane: 'mine' },
  database: { col: 5, lane: 'mine' },
};
const FLOW: StepId[] = ['ai', 'sandbox', 'code', 'rule', 'hosting'];
const ORDER: StepId[] = [...FLOW, 'database'];
const W = 156;
const H = 118;
const VW = 1000;
const VH = 430;
const colX = (c: number) => 12 + c * 164;
const laneY = (lane: 'mine' | 'pono') => (lane === 'mine' ? 44 : 262);

const ICONS: Record<StepId, string> = {
  ai: 'M3 5.5h18v11H9.5L5 20.5v-4H3z M7.5 10h9 M7.5 13h6',
  sandbox: 'M12 2.8l8.5 4.6v9.2L12 21.2l-8.5-4.6V7.4z M3.5 7.4L12 12l8.5-4.6 M12 12v9.2',
  code: 'M6.5 7.2v9.6 M17.5 10.2c0 4.6-11 2.8-11 6.6',
  rule: 'M12 2.8l7.5 3v5.6c0 4.8-3.2 8.2-7.5 9.9-4.3-1.7-7.5-5.1-7.5-9.9V5.8z M8.6 12.2l2.4 2.4 4.4-4.6',
  hosting:
    'M3.4 12h17.2 M12 3.4c3.2 3.2 3.2 14 0 17.2 M12 3.4c-3.2 3.2-3.2 14 0 17.2 M20.6 12a8.6 8.6 0 1 1-17.2 0a8.6 8.6 0 1 1 17.2 0',
  database:
    'M4.6 5.6c0-1.5 3.3-2.8 7.4-2.8s7.4 1.3 7.4 2.8-3.3 2.8-7.4 2.8-7.4-1.3-7.4-2.8z M4.6 5.6v12.6c0 1.6 3.3 2.9 7.4 2.9s7.4-1.3 7.4-2.9V5.6 M4.6 12c0 1.6 3.3 2.9 7.4 2.9s7.4-1.3 7.4-2.9',
};

const TITLE: Record<StepId, () => string> = {
  ai: m.path_ai,
  sandbox: m.path_sandbox,
  code: m.path_code,
  rule: m.path_rule,
  hosting: m.path_hosting,
  database: m.path_database,
};

const VERDICT: Record<PathView['verdict'], () => string> = {
  release_waiting: m.path_verdict_release_waiting,
  production_down: m.path_verdict_production_down,
  release_not_live: m.path_verdict_release_not_live,
  not_online: m.path_verdict_not_online,
  not_checked: m.path_verdict_not_checked,
  all_good: m.path_verdict_all_good,
};

/** The short facts a step shows under its name, in the person's language. */
function lines(s: Step): string[] {
  const f = s.facts;
  switch (s.id) {
    case 'ai':
      return s.state === 'none'
        ? [m.path_ai_none()]
        : [f.lastAt ? m.path_last_gesture({ when: ago(String(f.lastAt)) }) : m.path_ai_never()];
    case 'sandbox':
      return [
        s.state === 'none' ? m.path_sandbox_none() : label('serverStatus', s.state),
        typeof f.budgetMicros === 'number' ? m.path_budget({ amount: money(f.budgetMicros) }) : '',
      ].filter(Boolean);
    case 'code':
      return [m.path_branch({ branch: String(f.branch ?? 'dev') })];
    case 'rule':
      return [
        label('mode', String(f.mode ?? 'ask')),
        f.number
          ? `#${String(f.number)} · ${s.state === 'waiting' ? m.path_rule_waiting() : label('releaseStatus', s.state)}`
          : m.path_no_release(),
      ];
    case 'hosting':
      return s.state === 'none'
        ? [m.path_not_online()]
        : [String(f.url ?? '').replace(/^https?:\/\//u, ''), label('link', s.state)];
    case 'database':
      if (s.state !== 'none') return [label('found', s.state)];
      return f.connected === false ? [m.path_database_not_connected()] : [m.path_no_database()];
  }
}

const ELLIPSIS = '…';

/** A line cut to its box with an ellipsis (091): SVG text does not wrap nor clip by itself. */
function fit(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + ELLIPSIS;
}

/** One step: its box, its icon, its name, its service and its facts. */
function Node({
  step,
  selected,
  onSelect,
}: Readonly<{ step: Step; selected: boolean; onSelect: () => void }>) {
  const { col, lane } = LAYOUT[step.id];
  // The hosting and the database show their brand's mark (092).
  const branded = (step.id === 'hosting' || step.id === 'database') && !!step.service;
  const x = colX(col);
  const y = laneY(lane);
  const keys = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };
  return (
    <g
      className={`path-node tone-${step.tone}${lane === 'pono' ? ' pono' : ''}${selected ? ' selected' : ''}`}
      transform={`translate(${x} ${y})`}
      role="button"
      tabIndex={0}
      aria-label={`${TITLE[step.id]()} : ${lines(step).join(', ')}`}
      onClick={onSelect}
      onKeyDown={keys}
    >
      <rect className="path-halo" x={-6} y={-6} width={W + 12} height={H + 12} rx={12} />
      <rect className="path-box" width={W} height={H} rx={9} />
      <svg
        x={12}
        y={12}
        width={22}
        height={22}
        viewBox="0 0 24 24"
        className="path-icon"
        aria-hidden="true"
      >
        <path d={ICONS[step.id]} />
      </svg>
      <circle className="path-dot" cx={W - 15} cy={23} r={4.5} />
      <text className="path-title" x={42} y={29}>
        {TITLE[step.id]()}
      </text>
      {branded ? (
        <>
          <foreignObject x={12} y={44} width={16} height={16}>
            <ToolMark name={step.service!} size={16} />
          </foreignObject>
          <text className="path-service path-brand" x={34} y={56}>
            {fit(toolName(step.service!), 17)}
          </text>
        </>
      ) : (
        <text className="path-service" x={12} y={56}>
          {fit((step.service ?? '').split('/').at(-1) ?? '', 20)}
        </text>
      )}
      {lines(step)
        .slice(0, 2)
        .map((t, i) => (
          <text key={i} className="path-fact" x={12} y={78 + i * 17}>
            {fit(t, 21)}
          </text>
        ))}
    </g>
  );
}

/**
 * The project's path, live (036, the validated schema): the person's accounts on top, what Pono
 * holds below, the request crossing from one to the other, and the rule before production. Each
 * step shows its state now; a click shows what it means and where to act.
 */
export function ProjectPath({
  projectId,
  onOpen,
}: Readonly<{ projectId: string; onOpen: (tab: 'dev' | 'releases' | 'variables') => void }>) {
  const data = useApi<PathView>(`/v1/projects/${projectId}/path`);
  const [selected, setSelected] = useState<StepId | null>(null);
  if (!data.result?.ok) return null;
  const { steps, verdict } = data.result.data;
  const by = Object.fromEntries(steps.map((s) => [s.id, s])) as Record<StepId, Step>;
  const current = selected ? by[selected] : null;

  const edge = (from: StepId, to: StepId, n: number) => {
    const a = LAYOUT[from];
    const b = LAYOUT[to];
    const down = a.lane === 'mine';
    const x1 = colX(a.col) + W / 2;
    const y1 = down ? laneY('mine') + H : laneY('pono');
    const x2 = colX(b.col) + W / 2;
    const y2 = down ? laneY('pono') : laneY('mine') + H;
    const k = down ? 56 : -56;
    const tone = by[to]?.tone === 'warning' ? 'wait' : by[from]?.tone === 'active' ? 'live' : '';
    return (
      <g key={`${from}-${to}`}>
        <path
          className={`path-edge ${tone}`}
          d={`M${x1} ${y1} C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2}`}
        />
        <g transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})`}>
          <circle className="path-step" r={10} />
          <text className="path-step-n" y={4} textAnchor="middle">
            {n}
          </text>
        </g>
      </g>
    );
  };

  return (
    <Card title={m.path_title()} icon="chart">
      <p className={`path-verdict tone-${verdict === 'all_good' ? 'healthy' : 'warning'}`}>
        {VERDICT[verdict]()}
      </p>
      <div className="path-scroll">
        <svg className="path" viewBox={`0 0 ${VW} ${VH}`} role="group" aria-label={m.path_title()}>
          <rect className="path-lane" x={2} y={4} width={VW - 4} height={186} rx={12} />
          <text className="path-lane-label" x={18} y={30}>
            {m.path_lane_mine()}
          </text>
          <rect className="path-lane pono" x={2} y={222} width={VW - 4} height={204} rx={12} />
          <text className="path-lane-label" x={18} y={248}>
            {m.path_lane_pono()}
          </text>
          {FLOW.slice(0, -1).map((id, i) => edge(id, FLOW[i + 1]!, i + 1))}
          <path
            className="path-edge"
            d={`M${colX(4) + W} ${laneY('mine') + H / 2} L${colX(5)} ${laneY('mine') + H / 2}`}
          />
          {steps.map((s) => (
            <Node
              key={s.id}
              step={s}
              selected={s.id === selected}
              onSelect={() => setSelected(s.id === selected ? null : s.id)}
            />
          ))}
        </svg>
      </div>
      {/* On a phone the two lanes do not fit: the same steps, in the same order, as a list. */}
      <ol className="path-list" aria-label={m.path_title()}>
        {ORDER.map((id, i) => {
          const s = by[id];
          if (!s) return null;
          return (
            <li key={id} className={`tone-${s.tone}`}>
              <button
                type="button"
                aria-pressed={id === selected}
                onClick={() => setSelected(id === selected ? null : id)}
              >
                <span className="path-list-n">{i + 1}</span>
                <svg viewBox="0 0 24 24" className="path-icon" aria-hidden="true">
                  <path d={ICONS[id]} />
                </svg>
                <span className="path-list-text">
                  <strong>{TITLE[id]()}</strong>
                  <span>{[s.service, ...lines(s)].filter(Boolean).join(' · ')}</span>
                  <span className="path-list-lane">
                    {LAYOUT[id].lane === 'mine' ? m.path_lane_mine() : m.path_lane_pono()}
                  </span>
                </span>
                <span className="path-list-dot" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
      {current && (
        <div className="path-detail" aria-live="polite">
          <div>
            <h4>{TITLE[current.id]()}</h4>
            <p className="mute small">{lines(current).join(' · ')}</p>
          </div>
          <div className="row">
            {current.id === 'sandbox' && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen('dev')}>
                {m.path_open_dev()}
              </button>
            )}
            {current.id === 'rule' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onOpen('releases')}
              >
                {m.path_open_releases()}
              </button>
            )}
            {current.id === 'hosting' && typeof current.facts.url === 'string' && (
              <a
                className="btn btn-ghost btn-sm"
                href={current.facts.url}
                target="_blank"
                rel="noreferrer"
              >
                {m.project_open_production()}
              </a>
            )}
            {current.id === 'database' && current.facts.connected === false && (
              <a className="btn btn-primary btn-sm" href="/connections#kind-database">
                {m.path_connect_database()}
              </a>
            )}
            {current.id === 'database' && current.facts.connected !== false && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onOpen('variables')}
              >
                {m.path_open_variables()}
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
