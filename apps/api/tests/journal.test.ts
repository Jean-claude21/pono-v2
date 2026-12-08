import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 065: the organisation's journal, read by the console's Journal page.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

describe('journal (065)', () => {
  it('shows the organisation its own gestures, newest first, and nobody else', async () => {
    const mine = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    const other = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    await call(t, mine, '/v1/connections', {
      method: 'POST',
      body: { provider: 'code', fields: { token: 'good' } },
    });
    const { lines } = await (await call(t, mine, '/v1/journal')).json();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0].action).toMatch(/^connection\./);
    expect(lines[0]).toHaveProperty('project');
    const theirs = await (await call(t, other, '/v1/journal')).json();
    expect(theirs.lines.some((l: { id: string }) => l.id === lines[0].id)).toBe(false);
  });

  it('caps the number of lines', async () => {
    const cookie = await signIn(t, `t${randomUUID().slice(0, 8)}`);
    const res = await call(t, cookie, '/v1/journal?limit=5000');
    expect(res.status).toBe(200);
    expect((await res.json()).lines.length).toBeLessThanOrEqual(100);
  });
});
