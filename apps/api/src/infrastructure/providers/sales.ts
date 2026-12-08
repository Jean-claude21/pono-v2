import type { SalesPeriod, SalesReader } from '../../features/business/ports.js';
import type { Connectable } from '../../features/connections/ports.js';
import { fetchJson, type Fetch } from '../../platform/http.js';

/** Currencies Stripe counts in their main unit (no cents). */
const ZERO_DECIMAL = new Set(
  'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF'.split(' '),
);

const add = (totals: Map<string, number>, currency: string, amount: number) =>
  totals.set(currency, (totals.get(currency) ?? 0) + amount);
const period = (count: number, totals: Map<string, number>): SalesPeriod => ({
  count,
  totals: [...totals].map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100,
  })),
});
/** At most this many pages a week: a week bigger than that is counted up to here. */
const MAX_PAGES = 20;

/**
 * Stripe (084): the person's own account, read only. A restricted key allowed to read charges; the
 * week's succeeded charges, refunds left out.
 */
export function stripeSales(fetchImpl: Fetch): SalesReader & Connectable {
  const ID = 'stripe';
  const call = <T>(key: string, path: string) =>
    fetchJson<T>(fetchImpl, {
      provider: ID,
      url: `https://api.stripe.com/v1${path}`,
      headers: { authorization: `Bearer ${key}` },
    });
  interface Charge {
    id: string;
    amount: number;
    amount_refunded: number;
    currency: string;
    status: string;
    paid: boolean;
  }
  return {
    id: ID,
    kind: 'sales',
    fields: ['token'],
    keyUrl: 'https://dashboard.stripe.com/apikeys/create',
    keyScopes: 'A restricted key, Charges: Read',
    async verify(fields) {
      const key = fields.token ?? '';
      await call<{ data: unknown[] }>(key, '/charges?limit=1');
      return { account: 'Stripe', credential: key };
    },
    async sales(credential, range) {
      const totals = new Map<string, number>();
      let count = 0;
      let after: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const q = new URLSearchParams({
          limit: '100',
          'created[gte]': String(Math.floor(range.from.getTime() / 1000)),
          'created[lt]': String(Math.floor(range.to.getTime() / 1000)),
        });
        if (after) q.set('starting_after', after);
        const answer = await call<{ data: Charge[]; has_more: boolean }>(
          credential,
          `/charges?${q}`,
        );
        for (const c of answer.data) {
          if (c.status !== 'succeeded' || !c.paid) continue;
          const currency = c.currency.toUpperCase();
          const net = c.amount - c.amount_refunded;
          if (net <= 0) continue;
          count++;
          add(totals, currency, ZERO_DECIMAL.has(currency) ? net : net / 100);
        }
        if (!answer.has_more || !answer.data.length) break;
        after = answer.data.at(-1)!.id;
      }
      return period(count, totals);
    },
  };
}

/**
 * Chariow (084): the person's own store (not Pono's licences, D-041). A key with the `store.read` and
 * `sales.read` scopes; the week's completed or settled sales, after discount.
 */
export function chariowSales(fetchImpl: Fetch): SalesReader & Connectable {
  const ID = 'chariow';
  const call = <T>(key: string, path: string) =>
    fetchJson<T>(fetchImpl, {
      provider: ID,
      url: `https://api.chariow.com/v1${path}`,
      headers: { authorization: `Bearer ${key}` },
    });
  interface Sale {
    status: string;
    amount: { value: number; currency: string } | null;
  }
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return {
    id: ID,
    kind: 'sales',
    fields: ['token'],
    keyUrl: 'https://app.chariow.com',
    keyScopes: 'An API key with store.read and sales.read',
    async verify(fields) {
      const key = fields.token ?? '';
      const store = await call<{ data: { name?: string } }>(key, '/store');
      return { account: store.data.name ?? 'Chariow', credential: key };
    },
    async sales(credential, range) {
      const totals = new Map<string, number>();
      let count = 0;
      let cursor: string | null = null;
      // `to` is a day and counts whole: the last day of the range is the one before `to`.
      const last = new Date(range.to.getTime() - 1);
      for (let page = 0; page < MAX_PAGES; page++) {
        const q = new URLSearchParams({ from: day(range.from), to: day(last), per_page: '100' });
        if (cursor) q.set('cursor', cursor);
        const answer = await call<{
          data: Sale[];
          pagination?: { next_cursor?: string | null; has_more_pages?: boolean };
        }>(credential, `/sales?${q}`);
        for (const s of answer.data) {
          if (!['completed', 'settled'].includes(s.status) || !s.amount) continue;
          count++;
          add(totals, s.amount.currency.toUpperCase(), s.amount.value);
        }
        cursor = answer.pagination?.has_more_pages ? (answer.pagination.next_cursor ?? null) : null;
        if (!cursor) break;
      }
      return period(count, totals);
    },
  };
}
