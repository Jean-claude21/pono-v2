import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAlert } from '../src/features/errors/ports.js';
import { listSignals } from '../src/features/signals/index.js';
import { withOrganization } from '../src/platform/db.js';
import { hashToken } from '../src/platform/secrets.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

describe('reading a tracker’s alert (054)', () => {
  it('reads GlitchTip’s Slack-style alert, and its uptime alert', () => {
    expect(
      readAlert({
        text: 'GlitchTip Alert',
        attachments: [
          {
            title: 'TypeError: x is undefined',
            title_link: 'https://errors.example/kete/issues/42',
            fields: [{ title: 'Project', value: 'shop' }],
          },
        ],
      }),
    ).toEqual({
      project: 'shop',
      title: 'TypeError: x is undefined',
      issueId: '42',
      link: 'https://errors.example/kete/issues/42',
      uptime: false,
      level: 'warn',
    });
    expect(
      readAlert({
        text: 'GlitchTip Uptime Alert',
        attachments: [
          { title: 'shop.example is down', fields: [{ title: 'Project', value: 'shop' }] },
        ],
      }),
    ).toMatchObject({ uptime: true, level: 'bad' });
  });

  it('reads Sentry’s issue webhook, and ignores what it does not know', () => {
    expect(
      readAlert({
        project_slug: 'shop',
        message: 'ReferenceError',
        url: 'https://sentry.io/organizations/k/issues/7/',
        level: 'fatal',
      }),
    ).toMatchObject({ project: 'shop', issueId: '7', level: 'bad' });
    expect(readAlert({ hello: 'world' })).toBeNull();
    expect(readAlert(null)).toBeNull();
  });
});

describe('the errors hook (054)', () => {
  let t: TestApp;
  beforeAll(() => {
    t = testApp();
  });
  afterAll(async () => t.pool.end());

  /** A person with a linked project and a GlitchTip connection holding a hook token. */
  async function tracked(signal: boolean) {
    const cookie = await signIn(t, `e${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const person = (await (await call(t, cookie, '/v1/me')).json()).person.id as string;
    const token = `tok_${randomUUID().replace(/-/g, '')}`;
    const projectId = await withOrganization(t.pool, org, async (client) => {
      await client.query(
        `INSERT INTO connections (organization_id, provider, kind, account, status, sealed_credential, created_by, signal, hook_hash)
         VALUES ($1, 'glitchtip', 'errors', 'kete', 'active', 'sealed', $2, $3, $4)`,
        [org, person, signal, hashToken(token)],
      );
      return (
        await client.query<{ id: string }>(
          `INSERT INTO projects (organization_id, name, repository, default_branch, errors_provider, errors_project, hosting_status, database_status, link_status, state, state_reason)
           VALUES ($1, 'shop', $2, 'main', 'glitchtip', 'shop', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
          [org, `jc/shop-${randomUUID().slice(0, 6)}`],
        )
      ).rows[0]!.id;
    });
    return { org, token, projectId };
  }
  const alert = {
    text: 'GlitchTip Alert',
    attachments: [
      {
        title: 'TypeError on /cart',
        title_link: 'https://e/k/issues/9',
        fields: [{ title: 'Project', value: 'shop' }],
      },
    ],
  };
  const post = (token: string) =>
    t.app.request(`/hooks/errors/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(alert),
    });

  it('turns an alert into a signal of that organization only', async () => {
    const a = await tracked(true);
    const b = await tracked(true);
    expect((await post(a.token)).status).toBe(202);
    expect((await post(a.token)).status).toBe(202);
    const mine = await withOrganization(t.pool, a.org, (client) =>
      listSignals(client, { open: true }),
    );
    expect(mine).toEqual([
      expect.objectContaining({
        projectId: a.projectId,
        source: 'glitchtip',
        title: 'TypeError on /cart',
        occurrences: 2,
      }),
    ]);
    const theirs = await withOrganization(t.pool, b.org, (client) =>
      listSignals(client, { open: true }),
    );
    expect(theirs).toEqual([]);
  });

  it('opens nothing where « signal » is off, and refuses an unknown token', async () => {
    const quiet = await tracked(false);
    expect((await post(quiet.token)).status).toBe(202);
    expect(
      await withOrganization(t.pool, quiet.org, (client) => listSignals(client, { open: true })),
    ).toEqual([]);
    expect((await post(`tok_${randomUUID().replace(/-/g, '')}`)).status).toBe(404);
  });
});
