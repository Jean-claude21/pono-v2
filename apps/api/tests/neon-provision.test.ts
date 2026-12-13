import { describe, expect, it } from 'vitest';
import { neonDatabase } from '../src/infrastructure/providers/neon.js';

/**
 * 137: right after Neon makes a project, it refuses a new branch while its own operations run
 * (423). The full test's launch failed there; the next call worked. Busy answers are tried again.
 */
describe('a database made for a project (137)', () => {
  it('waits while the new project is busy, then makes the dev branch', async () => {
    const calls: string[] = [];
    let busy = 2;
    const reply = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url.replace('https://console.neon.tech/api/v2', '')}`);
      if (url.includes('/projects?')) return reply(200, { projects: [] });
      if (url.endsWith('/users/me/organizations'))
        return reply(200, { organizations: [{ id: 'org' }] });
      if (url.endsWith('/projects') && method === 'POST')
        return reply(201, { project: { id: 'p1' } });
      if (url.endsWith('/projects/p1/branches') && method === 'GET')
        return reply(200, { branches: [{ id: 'main', name: 'main', default: true }] });
      if (url.endsWith('/projects/p1/branches') && method === 'POST')
        return busy-- > 0
          ? reply(423, { message: 'project already has running operations' })
          : reply(201, { branch: { id: 'dev', name: 'dev' } });
      if (url.includes('/databases'))
        return reply(200, { databases: [{ name: 'app', owner_name: 'owner' }] });
      if (url.includes('/connection_uri'))
        return reply(200, {
          uri: `postgres://owner@${new URL(url).searchParams.get('branch_id')}.db.test/app`,
        });
      return reply(404, {});
    }) as typeof fetch;

    const made = await neonDatabase(fake, 1).provision!('token', 'carnet-des-depots');
    expect(made).toEqual({
      ref: 'p1',
      production: 'postgres://owner@main.db.test/app',
      development: 'postgres://owner@dev.db.test/app',
    });
    expect(calls.filter((c) => c === 'POST /projects/p1/branches')).toHaveLength(3);
  });
});
