import { ADD_EVENT } from '@/features/shell/Shell';
import { toolName } from '@/features/shell/ToolMark';
import { label, whenDay } from '@/lib/labels';
import type { TodoItem } from '@/lib/todo';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

/** Where each tool sells more than its free allowance (098): the person's own page there. */
const PLANS: Record<string, string> = {
  neon: 'https://console.neon.tech/app/billing',
  netlify: 'https://app.netlify.com/teams',
  cloudflare: 'https://dash.cloudflare.com/?to=/:account/workers/plans',
  github: 'https://github.com/settings/billing',
};

const num = (v: unknown) => (typeof v === 'number' ? v : null);
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
const figure = (v: number | null) =>
  v === null ? '' : new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(v);

/** The figures of a tool's allowance, in words: what is used, of what, and when it fills. */
export function quotaFacts(item: TodoItem): string {
  const d = item.detail;
  const parts = [
    label('meter', String(d.meter ?? '')),
    m.quota_used({
      used: figure(num(d.used)),
      quota: figure(num(d.quota)),
      unit: String(d.unit ?? ''),
    }),
  ];
  const full = text(d.fullBy);
  const reset = text(d.resetAt);
  if (full) parts.push(m.quota_full_by({ day: whenDay(full) }));
  else if (reset) parts.push(m.quota_reset({ day: whenDay(reset) }));
  return parts.join(' · ');
}

/** The allowance as a bar: filled up to what is used, red past 95 %. */
export function QuotaBar({ item }: Readonly<{ item: TodoItem }>) {
  const ratio = Math.min(1, Math.max(0, num(item.detail.ratio) ?? 0));
  return (
    <span
      className={`quota-bar${item.detail.level === 'bad' ? ' is-bad' : ''}`}
      role="img"
      aria-label={m.quota_bar({ percent: String(Math.round(ratio * 100)) })}
    >
      <span style={{ width: `${ratio * 100}%` }} />
    </span>
  );
}

/** The choices for a tool near its free allowance: a plan at the tool, or a task that uses less. */
export function QuotaChoices({ item }: Readonly<{ item: TodoItem }>) {
  const provider = String(item.detail.provider ?? '');
  const plans = PLANS[provider];
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {plans && (
        <a className="btn btn-primary" href={plans} target="_blank" rel="noreferrer">
          {m.quota_plans({ tool: toolName(provider) })}
        </a>
      )}
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => window.dispatchEvent(new Event(ADD_EVENT))}
      >
        {m.quota_ask_less()}
      </button>
    </div>
  );
}
