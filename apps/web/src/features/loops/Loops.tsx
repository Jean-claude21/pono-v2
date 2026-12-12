import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, Segments } from '@/ui/kit';
import { callThen, pathCondition, say, useMeasures, type LoopPathView, type Words } from './words';

type Level = 'observe' | 'propose' | 'act_window' | 'act_alone';

interface LoopView {
  id: string;
  name: Words;
  says: Words | null;
  path: LoopPathView;
  ceiling: Level;
  level: Level;
  threshold: {
    value: number;
    unit: 'percent' | 'count' | 'score';
    min: number;
    max: number;
  } | null;
  action: 'task' | 'rollback' | 'call';
  call: { server: string; tool: string } | null;
  reversible: boolean;
  open: number;
}

const THEN: Record<Level, () => string> = {
  observe: m.loop_then_observe,
  propose: m.loop_then_propose,
  act_window: m.loop_then_act_window,
  act_alone: m.loop_then_act_alone,
};

/** The same levels for the loop whose answer is a rollback (083), not a task. */
const THEN_ROLLBACK: Record<Level, () => string> = {
  observe: m.loop_then_observe,
  propose: m.loop_then_propose_rollback,
  act_window: m.loop_then_act_window_rollback,
  act_alone: m.loop_then_act_alone_rollback,
};

/**
 * The loops (081, D-087): one sentence per thing Pono watches, and how far it may go. Observing is
 * what Pono did before; « act alone » is offered only where the action can be undone.
 */
export function Loops() {
  // The measures' names, for every loop's sentence (124).
  useMeasures();
  const data = useApi<{ loops: LoopView[] }>('/v1/loops');
  if (!data.result?.ok) return null;
  return (
    <Card title={m.loops_title()} icon="gauge" foot={m.loops_foot()}>
      <p className="mute small mt-sm">{m.loops_lead()}</p>
      <ul className="loops">
        {data.result.data.loops.map((l) => (
          <LoopRow key={l.id} loop={l} onChange={data.reload} />
        ))}
      </ul>
    </Card>
  );
}

function LoopRow({ loop, onChange }: Readonly<{ loop: LoopView; onChange: () => void }>) {
  const toast = useToast();
  const [threshold, setThreshold] = useState(loop.threshold ? String(loop.threshold.value) : '');
  const save = async (level: Level, value: number | null = loop.threshold?.value ?? null) => {
    const r = await api(`/v1/loops/${loop.id}`, {
      method: 'PUT',
      body: { level, ...(loop.threshold ? { threshold: value } : {}) },
    });
    if (!r.ok) return toast(label('error', r.error.code));
    toast(m.loops_saved());
    onChange();
  };
  const dirty = loop.threshold !== null && threshold !== String(loop.threshold.value);
  const order: Level[] = ['observe', 'propose', 'act_window', 'act_alone'];
  const levels = order.slice(0, order.indexOf(loop.ceiling) + 1);
  return (
    <li className="loop-row">
      <p className="loop-sentence">
        {m.loop_path_when({
          condition: loop.says
            ? say(loop.says).replace('{n}', threshold || String(loop.threshold?.value ?? ''))
            : pathCondition(loop.path),
          rhythm: RHYTHM[loop.path.rhythm](),
        })}
        {', '}
        <strong>
          {(loop.call ? callThen(loop.level, loop.call) : null) ??
            (loop.action === 'rollback' ? THEN_ROLLBACK : THEN)[loop.level]()}
        </strong>
      </p>
      <div className="loop-controls">
        <Segments<Level>
          value={loop.level}
          onChange={(v) => void save(v)}
          label={m.loops_level()}
          items={levels.map((v) => ({ value: v, label: LEVEL[v]() }))}
        />
        {loop.threshold && (
          <label className="loop-threshold small">
            <span>
              {loop.threshold.unit === 'percent'
                ? m.loops_percent()
                : loop.threshold.unit === 'score'
                  ? m.loops_score()
                  : m.loops_count()}
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={loop.threshold.min}
              max={loop.threshold.max}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
            {dirty && (
              <Button size="sm" onClick={() => void save(loop.level, Number(threshold))}>
                {m.catalog_save()}
              </Button>
            )}
          </label>
        )}
        {loop.open > 0 && <span className="small soft">{m.loops_open({ n: loop.open })}</span>}
      </div>
    </li>
  );
}

const RHYTHM: Record<LoopPathView['rhythm'], () => string> = {
  hourly: m.loopmap_rhythm_hourly,
  daily: m.loopmap_rhythm_daily,
  weekly: m.loopmap_rhythm_weekly,
  event: m.loopmap_rhythm_webhook,
};

const LEVEL: Record<Level, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
  act_alone: m.loops_level_act_alone,
};
