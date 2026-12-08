import { Card } from '@/features/shell/ui';
import { useApi } from '@/lib/api';
import { figure, label, money } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import type { MinutesView } from './Minutes';

interface PlanView {
  plan: string;
  plans: { id: string; priceMicros: number }[];
}

/**
 * The month in three lines (088): what Pono costs, the sandbox minutes, and the agent's tokens.
 * The agent's money is on the person's own AI account (D-073): Pono counts, never bills it.
 */
export function ThreeLines() {
  const plan = useApi<PlanView>('/v1/plan');
  const minutes = useApi<MinutesView>('/v1/minutes');
  if (!plan.result?.ok || !minutes.result?.ok) return null;
  const { plan: id, plans } = plan.result.data;
  const price = plans.find((p) => p.id === id)?.priceMicros ?? 0;
  const mins = minutes.result.data.minutes;
  const tokens = minutes.result.data.tokens;
  return (
    <Card title={m.usage_three_title()} icon="gauge">
      <ul className="lines three-lines">
        <li>
          <span className="name">{m.usage_three_pono()}</span>
          <span className="three-value">
            {price
              ? m.usage_three_pono_value({ plan: label('plan', id), price: money(price) })
              : label('plan', id)}
          </span>
        </li>
        <li>
          <span className="name">{m.usage_three_sandbox()}</span>
          <span className="three-value">
            {mins.limit !== null
              ? m.usage_three_minutes_of({
                  used: figure(mins.used),
                  limit: figure(mins.limit),
                })
              : m.usage_three_minutes({ used: figure(mins.used) })}
          </span>
        </li>
        <li>
          <span className="name">{m.usage_three_agent()}</span>
          <span className="three-value">
            {m.usage_three_tokens({ count: figure(tokens.used) })}
          </span>
        </li>
      </ul>
      <p className="tiny mute">{m.usage_three_foot()}</p>
    </Card>
  );
}
