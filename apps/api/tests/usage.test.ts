import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { alertsFor, monthTotal, type Reading } from '../src/features/usage/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

const base = (over: Partial<Reading>): Reading => ({
  provider: 'host',
  meter: 'hosting.bandwidth',
  subject: '',
  used: 10,
  quota: 100,
  unit: 'GB',
  costMicros: 0,
  source: 'measured',
  reason: null,
  periodStart: null,
  periodEnd: null,
  ...over,
});

describe('usage rules (D-005)', () => {
  it('adds measured and estimated costs, by source, and counts what could not be read', () => {
    const total = monthTotal([
      base({ costMicros: 7_120_000, source: 'estimated' }),
      base({ costMicros: 4_000_000 }),
      base({ source: 'unavailable', used: null, costMicros: null }),
    ]);
    expect(total.bySource).toEqual({ estimated: 7_120_000, measured: 4_000_000 });
    expect(total.totalMicros).toBe(11_120_000);
    expect(total.unavailable).toBe(1);
  });

  it('opens a quota alert from 80 %, critical from 95 %', () => {
    const alerts = alertsFor([
      base({ used: 79 }),
      base({ meter: 'a', used: 80 }),
      base({ meter: 'b', used: 97 }),
      base({ meter: 'c', used: null, source: 'unavailable' }),
    ]);
    expect(alerts.map((a) => [a.key, a.level])).toEqual([
      ['quota:host:a:', 'warn'],
      ['quota:host:b:', 'bad'],
    ]);
  });
});

describe('usage through the API', () => {
  let t: TestApp;
  let cookie: string;
  beforeAll(async () => {
    t = testApp();
    const login = `u${randomUUID().slice(0, 8)}`;
    t.world.admins.push(login);
    cookie = await signIn(t, login);
    await call(t, cookie, '/v1/connections', {
      method: 'POST',
      body: { provider: 'host', fields: { token: 'good' } },
    });
  });
  afterAll(async () => t.pool.end());

  it('reads the provider, keeps the readings and opens an alert at 90 %', async () => {
    t.world.usage = [base({ used: 90 })];
    const res = await call(t, cookie, '/v1/usage/refresh', { method: 'POST' });
    expect(res.status).toBe(200);
    const usage = await (await call(t, cookie, '/v1/usage')).json();
    expect(usage.readings).toHaveLength(1);
    expect(usage.readings[0]).toMatchObject({ used: 90, quota: 100, source: 'measured' });
    expect(usage.alerts.map((a: { key: string; level: string }) => [a.key, a.level])).toEqual([
      ['quota:host:hosting.bandwidth:', 'warn'],
    ]);
  });

  it('resolves the alert when the meter goes back down, and does not open it twice', async () => {
    t.world.usage = [base({ used: 92 })];
    await call(t, cookie, '/v1/usage/refresh', { method: 'POST' });
    expect((await (await call(t, cookie, '/v1/usage')).json()).alerts).toHaveLength(1);
    t.world.usage = [base({ used: 20 })];
    await call(t, cookie, '/v1/usage/refresh', { method: 'POST' });
    expect((await (await call(t, cookie, '/v1/usage')).json()).alerts).toEqual([]);
  });

  it('writes an unreadable figure as unavailable, never as zero (SC-002)', async () => {
    t.world.usage = null;
    await call(t, cookie, '/v1/usage/refresh', { method: 'POST' });
    const usage = await (await call(t, cookie, '/v1/usage')).json();
    const account = usage.readings.find((r: Reading) => r.meter === 'account');
    expect(account).toMatchObject({ source: 'unavailable', reason: 'permission', used: null });
    expect(usage.total.unavailable).toBe(1);
  });

  it('no longer takes subscriptions declared by hand (047)', async () => {
    const res = await call(t, cookie, '/v1/subscriptions', {
      method: 'POST',
      body: { service: 'Claude Max', priceUsd: 100, cycle: 'month' },
    });
    expect(res.status).toBe(404);
    const usage = await (await call(t, cookie, '/v1/usage')).json();
    expect(usage.subscriptions).toBeUndefined();
    expect(usage.total.bySource).not.toHaveProperty('declared');
  });

  it('never shows a person an amount nor a meter, only alerts (095)', async () => {
    t.world.usage = [base({ used: 90 })];
    const person = await signIn(t, `v${randomUUID().slice(0, 8)}`);
    await call(t, person, '/v1/usage/refresh', { method: 'POST' });
    const usage = await (await call(t, person, '/v1/usage')).json();
    expect(usage.total).toBeNull();
    expect(usage.readings).toEqual([]);
    expect(Array.isArray(usage.alerts)).toBe(true);
    expect((await (await call(t, person, '/v1/desk')).json()).monthMicros).toBeNull();
    expect(typeof (await (await call(t, cookie, '/v1/desk')).json()).monthMicros).toBe('number');
  });
});
