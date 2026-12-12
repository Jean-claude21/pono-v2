import { useState } from 'react';
import { Card } from '@/features/shell/ui';
import { useToast } from '@/features/shell/toast';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Button, Segments } from '@/ui/kit';
import { pathCondition, type LoopPathView } from './words';

type Level = 'observe' | 'propose' | 'act_window' | 'act_alone';

interface LoopView {
  id: string;
  name: string | null;
  custom: LoopPathView | null;
  ceiling: Level;
  level: Level;
  threshold: { value: number; unit: 'percent' | 'count'; min: number; max: number } | null;
  action: 'task' | 'rollback';
  reversible: boolean;
  open: number;
}

/** « When … » for each loop: where it reads and when, with its threshold in the sentence. */
const WHEN: Record<string, (n: string) => string> = {
  site_down: () => m.loop_when_site_down(),
  deploy_failed: () => m.loop_when_deploy_failed(),
  dependency: () => m.loop_when_dependency(),
  visits_drop: (n) => m.loop_when_visits_drop({ n }),
  error: (n) => m.loop_when_error({ n }),
  ci_failed: () => m.loop_when_ci_failed(),
  post_release: () => m.loop_when_post_release(),
  no_sales: () => m.loop_when_no_sales(),
  sales_drop: () => m.loop_when_sales_drop(),
  sales_up: () => m.loop_when_sales_up(),
  visits_week: () => m.loop_when_visits_week(),
};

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
        {loop.custom
          ? m.loop_path_when({
              condition: pathCondition(loop.custom),
              rhythm: RHYTHM[loop.custom.rhythm](),
            })
          : (WHEN[loop.id]?.(threshold || String(loop.threshold?.value ?? '')) ?? loop.id)}
        {', '}
        <strong>{(loop.action === 'rollback' ? THEN_ROLLBACK : THEN)[loop.level]()}</strong>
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
            <span>{loop.threshold.unit === 'percent' ? m.loops_percent() : m.loops_count()}</span>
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
};

const LEVEL: Record<Level, () => string> = {
  observe: m.loops_level_observe,
  propose: m.loops_level_propose,
  act_window: m.loops_level_act_window,
  act_alone: m.loops_level_act_alone,
};
