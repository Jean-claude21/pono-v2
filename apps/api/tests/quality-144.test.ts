import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemActor } from '../src/platform/context.js';
import { withOrganization } from '../src/platform/db.js';
import { record } from '../src/features/journal/index.js';
import {
  DESIGN_ESSENTIALS,
  lastQuality,
  qualityFindings,
  recordSkillRead,
  unreadDesignSkills,
} from '../src/features/quality/index.js';
import type { PageFacts } from '../src/features/devloop/shot.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

// 144: quality checked like safety. Measured on production (2026-12-14): the test site scored 1 %
// image and 55 % width; Stripe 80 % and 100 %; Apple 87 % and 100 %.

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

const facts = (over: Partial<PageFacts>): PageFacts => ({
  title: 'Atelier',
  description: 'Retouches',
  lang: 'fr',
  h1Font: 'Fraunces',
  bodyFont: 'Instrument Sans',
  fontsLoaded: ['Fraunces'],
  overflow: false,
  imagesWithoutAlt: 0,
  h1Count: 1,
  text: '',
  ...over,
});

describe('144: what a visitor sees first is measured', () => {
  it('flags a first screen without image and a narrow column, on a computer only', () => {
    const plain = qualityFindings([
      { device: 'desktop', facts: facts({ heroImage: 0.011, contentWidth: 0.554 }) },
      { device: 'mobile', facts: facts({ heroImage: 0, contentWidth: 0.9 }) },
    ]);
    expect(plain.map((f) => f.code)).toEqual(['quality.no_image', 'quality.narrow']);
    expect(plain[1]!.what).toContain('55 %');
    const made = qualityFindings([
      { device: 'desktop', facts: facts({ heroImage: 0.8, contentWidth: 1 }) },
    ]);
    expect(made).toEqual([]);
    // An older capture without the measures says nothing.
    expect(qualityFindings([{ device: 'desktop', facts: facts({}) }])).toEqual([]);
  });

  it('keeps the essentials in Pono’s own words: a real image, the width, trust', () => {
    const all = DESIGN_ESSENTIALS.join(' ');
    expect(all).toMatch(/one real image/);
    expect(all).toMatch(/free photo library/);
    expect(all).toMatch(/Use the width/);
  });
});

describe('144: the design skills read, and the last review', () => {
  it('reminds the design skills nobody read, and forgets the others', async () => {
    const cookie = await signIn(t, `q${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const actor = systemActor(org);
    const unread = () => withOrganization(t.pool as never, org, unreadDesignSkills);
    expect(await unread()).toEqual(['design-direction', 'impeccable']);
    await recordSkillRead(t.pool as never, actor, 'design-direction');
    await recordSkillRead(t.pool as never, actor, 'contact-form');
    expect(await unread()).toEqual(['impeccable']);
  });

  it('answers the quality findings of the last review, or null when never reviewed', async () => {
    const cookie = await signIn(t, `r${randomUUID().slice(0, 8)}`);
    const org = (await (await call(t, cookie, '/v1/me')).json()).organization.id as string;
    const project = await withOrganization(t.pool as never, org, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_status, database_status, link_status, state, state_reason)
         VALUES ($1, 'qualite', $2, 'main', 'missing', 'missing', 'missing', 'idle', 'no_recent_activity') RETURNING id`,
        [org, `jc/qualite-${randomUUID().slice(0, 6)}`],
      );
      return rows[0]!.id;
    });
    const last = () =>
      withOrganization(t.pool as never, org, (client) => lastQuality(client, project));
    expect(await last()).toBeNull();
    await withOrganization(t.pool as never, org, (client) =>
      record(client, {
        organizationId: org,
        projectId: project,
        action: 'design.reviewed',
        actorPerson: null,
        channel: 'system',
        detail: { path: '/', findings: ['design.h1', 'quality.no_image', 'quality.narrow'] },
      }),
    );
    expect(await last()).toEqual(['quality.no_image', 'quality.narrow']);
  });
});
