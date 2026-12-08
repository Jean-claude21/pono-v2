import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

// What /v1/usage answers (apps/api/src/features/usage).
export interface Reading {
  provider: string;
  meter: string;
  subject: string;
  used: number | null;
  quota: number | null;
  unit: string;
  costMicros: number | null;
  source: string;
  reason: string | null;
  readAt: string;
}

export interface Alert {
  id: string;
  kind: string;
  level: string;
  detail: Record<string, string | number>;
}

export interface UsageView {
  /** Null for a person: only Pono's administrator sees amounts and meters (095). */
  total: { totalMicros: number; bySource: Record<string, number>; unavailable: number } | null;
  readings: Reading[];
  alerts: Alert[];
}

export function alertText(a: Alert): string {
  if (a.kind === 'plan')
    return m.alert_plan({
      plan: a.detail.plan === 'pro' ? m.plan_pro() : m.plan_solo(),
      date: new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'long' }).format(
        new Date(String(a.detail.until)),
      ),
    });
  return m.alert_quota({
    meter: label('meter', String(a.detail.meter)),
    subject: String(a.detail.subject ?? ''),
    percent: String(Math.round(Number(a.detail.ratio) * 100)),
  });
}
