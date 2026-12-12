import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Card } from '../src/features/agents/cards.js';
import {
  clearDirectoryCache,
  searchDirectory,
  skillFolders,
} from '../src/features/catalog/directory.js';
import { suggestSkills } from '../src/features/catalog/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

/** Where skills come from (118): the public directory, read before import, proposed in the chat. */

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());
beforeEach(() => {
  clearDirectoryCache();
  delete t.world.directory;
});

const answer = (skills: unknown[]) =>
  new Response(JSON.stringify({ query: 'x', searchType: 'fuzzy', skills, count: skills.length }), {
    headers: { 'content-type': 'application/json' },
  });

const md = (name: string) =>
  `---\nname: ${name}\ndescription: 'Audit the SEO of a site.'\n---\n\n# ${name}\n\n- Read the titles first.\n`;

async function workshop() {
  const cookie = await signIn(t, `c${randomUUID().slice(0, 8)}`);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  return cookie;
}

describe('the public directory (118)', () => {
  it('keeps well-formed skills, most installed first, and reads them once per ten minutes', async () => {
    let calls = 0;
    const fetcher = (url: string) => {
      calls++;
      expect(url).toBe('https://skills.sh/api/search?q=seo');
      return Promise.resolve(
        answer([
          {
            id: 'a/b/seo-lite',
            source: 'a/b',
            skillId: 'seo-lite',
            name: 'seo-lite',
            installs: 12,
          },
          { source: 'c/d', skillId: 'seo-audit', name: 'seo-audit', installs: 282782 },
          { source: 'not a repo', skillId: 'x', name: 'x', installs: 9e9 },
          { source: 'e/f', skillId: '../escape', installs: 1 },
        ]),
      );
    };
    const now = Date.now();
    const first = await searchDirectory(fetcher, 'SEO ', { now });
    expect(first.map((s) => s.id)).toEqual(['c/d/seo-audit', 'a/b/seo-lite']);
    expect(first[0]!.url).toBe('https://skills.sh/c/d/seo-audit');
    await searchDirectory(fetcher, 'seo', { now: now + 60_000 });
    expect(calls).toBe(1);
    await searchDirectory(fetcher, 'seo', { now: now + 11 * 60_000 });
    expect(calls).toBe(2);
    expect(await searchDirectory(fetcher, 's')).toEqual([]);
  });

  it('says when the directory is down instead of failing', async () => {
    const cookie = await workshop();
    t.world.directory = () => Promise.resolve(new Response('busy', { status: 503 }));
    const down = await (await call(t, cookie, '/v1/catalog/skills/directory?q=emails')).json();
    expect(down).toEqual({ results: [], available: false });
    t.world.directory = () =>
      Promise.resolve(answer([{ source: 'g/h', skillId: 'emails', name: 'emails', installs: 3 }]));
    const up = await (await call(t, cookie, '/v1/catalog/skills/directory?q=emails')).json();
    expect(up.available).toBe(true);
    expect(up.results[0]).toMatchObject({ id: 'g/h/emails', installs: 3 });
  });

  it('looks for a skill in the usual folders of its repository', () => {
    expect(skillFolders('seo')).toEqual([
      'skills/seo',
      'seo',
      '.claude/skills/seo',
      '.agents/skills/seo',
      'plugins/seo/skills/seo',
      '',
    ]);
  });
});

describe('a skill read before it is imported (118)', () => {
  it('shows its files, its scripts and its licence, then imports from the same link', async () => {
    const cookie = await workshop();
    const repo = `jc/kit-${randomUUID().slice(0, 6)}`;
    const name = `seo-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: repo,
      name: repo.split('/')[1]!,
      defaultBranch: 'main',
      url: '',
      private: false,
      pushedAt: null,
    });
    t.world.files.set(repo, {
      [`skills/${name}/SKILL.md`]: md(name),
      [`skills/${name}/references/titles.md`]: '# Titles\n',
      [`skills/${name}/scripts/crawl.sh`]: 'curl example.com\n',
      'README.md': '# kit',
      LICENSE: 'MIT License',
    });
    const preview = await call(t, cookie, '/v1/catalog/skills/preview', {
      method: 'POST',
      body: { source: repo, skill: name },
    });
    expect(preview.status).toBe(200);
    const read = await preview.json();
    expect(read.link).toContain(`github.com/${repo}`);
    expect(read.skills).toHaveLength(1);
    expect(read.skills[0]).toMatchObject({ name, license: true, problem: null });
    expect(read.skills[0].scripts).toEqual(['scripts/crawl.sh']);
    expect(read.skills[0].files).toEqual(expect.arrayContaining(['references/titles.md']));
    expect(read.skills[0].body).toContain('Read the titles first.');
    // Nothing was imported by reading.
    const before = await (await call(t, cookie, `/v1/catalog/skills/${name}`)).json();
    expect(before.skill?.name).not.toBe(name);
    const out = await (
      await call(t, cookie, '/v1/catalog/skills/import-github', {
        method: 'POST',
        body: { link: read.link },
      })
    ).json();
    expect(out.imported).toEqual([name]);
    const missing = await call(t, cookie, '/v1/catalog/skills/preview', {
      method: 'POST',
      body: { source: repo, skill: 'nowhere' },
    });
    expect(missing.status).toBeGreaterThanOrEqual(400);
  });
});

describe('skills proposed for a task (118)', () => {
  const skills = [
    { name: 'seo-audit', description: 'Audit a page for search engines.', family: 'quality' },
    { name: 'emails', description: 'Write transactional emails.', family: 'opinion' },
    { name: 'pono-basics', description: 'Audit seo safety basics.', family: 'safety' },
    {
      name: 'invoices',
      description: 'Invoices with a number and an SEO-free total.',
      family: 'opinion',
    },
  ] as Parameters<typeof suggestSkills>[0];

  it('ranks by the words of the task, never proposes safety skills or refused ones', () => {
    expect(suggestSkills(skills, 'Faire un audit SEO', []).map((s) => s.name)).toEqual([
      'seo-audit',
    ]);
    expect(suggestSkills(skills, 'Faire un audit SEO', ['seo-audit'])).toEqual([]);
    expect(suggestSkills(skills, 'Écrire des factures', [])).toEqual([]);
    expect(suggestSkills(skills, 'emails de bienvenue', []).map((s) => s.name)).toEqual(['emails']);
  });

  it('gives a card to add or refuse, and « Non » asks again without it', async () => {
    const cookie = await workshop();
    const repoName = `sugg-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: `jc/${repoName}`,
      name: repoName,
      defaultBranch: 'main',
      url: '',
      private: true,
      pushedAt: null,
    });
    const { id } = await (
      await call(t, cookie, '/v1/projects', {
        method: 'POST',
        body: { repository: `jc/${repoName}` },
      })
    ).json();
    const created = await (
      await call(t, cookie, '/v1/agents', { method: 'POST', body: { name: 'Codex', scope: 'act' } })
    ).json();
    const client = new Client({ name: 'any-assistant', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://pono.test/mcp'), {
        requestInit: { headers: { authorization: `Bearer ${created.token as string}` } },
        fetch: (url, init) =>
          Promise.resolve(
            t.app.request(String(url).replace('http://pono.test', ''), init as RequestInit),
          ),
      }),
    );
    t.world.directory = () =>
      Promise.resolve(
        answer([
          { source: 'c/d', skillId: 'design-audit', name: 'design-audit', installs: 4200 },
          { source: 'c/d', skillId: 'impeccable', name: 'impeccable', installs: 99 },
        ]),
      );
    type Result = {
      structuredContent?: { card: Card; pono: { name: string }[]; directory: { id: string }[] };
    };
    const first = (await client.callTool({
      name: 'get_skill',
      arguments: { task: 'design audit of the shop', projectId: id },
    })) as unknown as Result;
    const out = first.structuredContent!;
    expect(out.card.title).toBe('Skills proposés');
    // A directory skill that Pono already has is not proposed twice.
    expect(out.directory.map((d) => d.id)).toEqual(['c/d/design-audit']);
    const [pono, directory] = out.card.sections;
    expect(directory!.items[0]!.href).toMatch(/\/catalog\?skill=c%2Fd%2Fdesign-audit#skills$/);
    if (pono!.items.length) {
      const add = pono!.items[0]!.actions!.find((a) => a.label === 'Ajouter')!;
      expect(add).toMatchObject({ tool: 'set_skills', args: { projectId: id, off: [] } });
    }
    const no = directory!.items[0]!.actions!.find((a) => a.label === 'Non')!;
    expect(no.args).toMatchObject({ declined: ['c/d/design-audit'] });
    const again = (await client.callTool({
      name: 'get_skill',
      arguments: no.args as Record<string, unknown>,
    })) as unknown as Result;
    expect(again.structuredContent!.directory).toEqual([]);
    await client.close();
  });
});
