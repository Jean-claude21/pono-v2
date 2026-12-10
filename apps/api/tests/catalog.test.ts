import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readGitHubLink } from '../src/features/catalog/index.js';
import { call, signIn, testApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(() => {
  t = testApp();
});
afterAll(async () => t.pool.end());

async function workshop(login = `c${randomUUID().slice(0, 8)}`): Promise<string> {
  const cookie = await signIn(t, login);
  await call(t, cookie, '/v1/connections', {
    method: 'POST',
    body: { provider: 'code', fields: { token: 'good' } },
  });
  return cookie;
}

const skill = (name: string, family = 'opinion') => ({
  name,
  family,
  description: 'How we write invoices here.',
  body: '- Every invoice has a number, a date and a total, in the person’s currency.',
});

const names = async (cookie: string, kind: 'skills' | 'templates') => {
  const body = await (await call(t, cookie, `/v1/catalog/${kind}`)).json();
  return (body[kind] as { name?: unknown; id?: string }[]).map((x) => x.id ?? x.name);
};

describe('the catalog on three levels (D-016)', () => {
  it('keeps an organization’s skill to itself, and safety to Pono', async () => {
    const a = await workshop();
    const b = await workshop();
    const name = `invoices-${randomUUID().slice(0, 6)}`;
    const created = await call(t, a, '/v1/catalog/skills', { method: 'POST', body: skill(name) });
    expect(created.status).toBe(201);
    expect(await names(a, 'skills')).toContain(name);
    expect(await names(b, 'skills')).not.toContain(name);
    const safety = await call(t, a, '/v1/catalog/skills', {
      method: 'POST',
      body: skill(`s-${randomUUID().slice(0, 6)}`, 'safety'),
    });
    expect(safety.status).toBe(403);
    const taken = await call(t, a, '/v1/catalog/skills', {
      method: 'POST',
      body: skill('no-secrets'),
    });
    // 114: a safety skill of Pono's is locked: nobody makes their own version of it.
    expect(taken.status).toBe(403);
    expect((await taken.json()).error.code).toBe('catalog.locked');
  });

  it('shares only what the operator approves', async () => {
    const a = await workshop();
    const b = await workshop();
    const operator = await workshop('operator');
    const name = `shared-${randomUUID().slice(0, 6)}`;
    await call(t, a, '/v1/catalog/skills', { method: 'POST', body: skill(name) });
    expect((await call(t, a, `/v1/catalog/skills/${name}/share`, { method: 'POST' })).status).toBe(
      204,
    );
    expect(await names(b, 'skills')).not.toContain(name);
    expect((await call(t, a, '/v1/admin/catalog')).status).toBe(403);
    const { entries } = await (await call(t, operator, '/v1/admin/catalog')).json();
    const entry = entries.find((e: { name: string }) => e.name === name);
    expect(entry.sharing).toBe('proposed');
    const review = await call(t, operator, `/v1/admin/catalog/${entry.id}/review`, {
      method: 'POST',
      body: { decision: 'shared' },
    });
    expect(review.status).toBe(204);
    expect(await names(b, 'skills')).toContain(name);
    const got = await (await call(t, b, `/v1/catalog/skills/${name}`)).json();
    expect(got.skill.scope).toBe('shared');
  });

  it('imports an official template from a repository, with its skills and its starter', async () => {
    const operator = await workshop('operator');
    const id = `dash-${randomUUID().slice(0, 6)}`;
    const starter = `jc/${id}-starter`;
    t.world.repositories.push({
      fullName: starter,
      name: `${id}-starter`,
      defaultBranch: 'main',
      url: '',
      private: false,
      pushedAt: null,
    });
    t.world.files.set(starter, {
      'pono-template.yaml': `id: ${id}\ncategory: software\nname: { fr: Tableau de bord, en: Dashboard }\ndescription: { fr: Des chiffres lisibles, en: Readable figures }\nstack: [Hono, TanStack Start]\nskills: [safe-migrations, ${id}-charts]\n`,
      [`.pono/skills/${id}-charts.md`]: `## ${id}-charts · opinion\n\n_Draw charts that read at a glance, on every screen._\n\n- One measure per chart, its unit in the title, no 3D.\n`,
      'src/app.ts': 'export {};\n',
    });
    const res = await call(t, operator, '/v1/admin/catalog/import', {
      method: 'POST',
      body: { repository: starter },
    });
    expect(res.status).toBe(201);
    expect(t.world.templates.has(starter)).toBe(true);

    const someone = await workshop();
    const { templates } = await (await call(t, someone, '/v1/catalog/templates')).json();
    const imported = templates.find((x: { id: string }) => x.id === id);
    expect(imported).toMatchObject({ scope: 'official', starter });
    expect(await names(someone, 'skills')).toContain(`${id}-charts`);

    const name = `my-${randomUUID().slice(0, 6)}`;
    const launched = await call(t, someone, '/v1/launch', {
      method: 'POST',
      body: { template: id, name },
    });
    expect(launched.status).toBe(201);
    const files = t.world.files.get(`jc/${name}`)!;
    expect(files['src/app.ts']).toBe('export {};\n');
    expect(files['pono.yaml']).toContain(`${id}-charts`);
  });

  it('refuses a template repository that does not read', async () => {
    const operator = await workshop('operator');
    const repo = `jc/bad-${randomUUID().slice(0, 6)}`;
    t.world.repositories.push({
      fullName: repo,
      name: repo.slice(3),
      defaultBranch: 'main',
      url: '',
      private: false,
      pushedAt: null,
    });
    t.world.files.set(repo, { 'pono-template.yaml': 'id: Bad Name\n' });
    const res = await call(t, operator, '/v1/admin/catalog/import', {
      method: 'POST',
      body: { repository: repo },
    });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('catalog.unreadable');
  });

  it('turns a project into the organization’s own template', async () => {
    const a = await workshop();
    const name = `base-${randomUUID().slice(0, 6)}`;
    const launched = await (
      await call(t, a, '/v1/launch', { method: 'POST', body: { template: 'blank', name } })
    ).json();
    const id = `mine-${randomUUID().slice(0, 6)}`;
    const created = await call(t, a, '/v1/catalog/templates', {
      method: 'POST',
      body: {
        id,
        category: 'free',
        name: { fr: 'Ma base', en: 'My base' },
        description: { fr: 'Ma base à moi', en: 'My own base' },
        stack: ['Go'],
        skills: ['safe-migrations'],
        starter: launched.repository,
      },
    });
    expect(created.status).toBe(201);
    expect(await names(a, 'templates')).toContain(id);
    const b = await workshop();
    expect(await names(b, 'templates')).not.toContain(id);
  });
});

const md = (name: string, extra = '') =>
  `---\nname: ${name}\ndescription: 'Write ${name} the way this team does.'\nmetadata:\n  family: opinion\n  description-fr: 'Écrire ${name} comme cette équipe.'\n---\n\n# ${name}\n\n- One rule a line, read before the change.${extra}\n`;

describe('the skills workspace (114)', () => {
  it('makes my version of a base skill, only for me, and gives the base back when I remove it', async () => {
    const a = await workshop();
    const b = await workshop();
    const base = (await (await call(t, a, '/v1/catalog/skills/seo')).json()) as {
      skill: { body: string };
      mine: boolean;
      locked: boolean;
    };
    expect(base).toMatchObject({ mine: false, locked: false, hasBase: true });
    const mine = { ...skill('seo'), body: '- Our own SEO rules: one title per page, always.' };
    expect((await call(t, a, '/v1/catalog/skills', { method: 'POST', body: mine })).status).toBe(
      201,
    );
    const got = await (await call(t, a, '/v1/catalog/skills/seo')).json();
    expect(got).toMatchObject({ mine: true, skill: { body: mine.body, basedOn: 'pono' } });
    const cards = (await (await call(t, a, '/v1/catalog/skills')).json()).skills;
    expect(cards.filter((c: { name: string }) => c.name === 'seo')).toHaveLength(1);
    expect((await (await call(t, b, '/v1/catalog/skills/seo')).json()).skill.body).toBe(
      base.skill.body,
    );
    expect((await call(t, a, '/v1/catalog/skills/seo', { method: 'DELETE' })).status).toBe(204);
    expect(
      (await (await call(t, a, '/v1/catalog/skills/seo/versions')).json()).versions,
    ).toHaveLength(0);
    expect((await (await call(t, a, '/v1/catalog/skills/seo')).json()).skill.body).toBe(
      base.skill.body,
    );
  });

  it('lets the operator lock a base skill: no new version, and an old one stops applying', async () => {
    const a = await workshop();
    const operator = await workshop('operator');
    const mine = { ...skill('emails'), body: '- Our emails: short, signed, never no-reply.' };
    await call(t, a, '/v1/catalog/skills', { method: 'POST', body: mine });
    expect((await call(t, a, '/v1/admin/skill-locks')).status).toBe(403);
    const locks = await (await call(t, operator, '/v1/admin/skill-locks')).json();
    expect(locks.skills.find((s: { name: string }) => s.name === 'no-secrets')).toMatchObject({
      locked: true,
      fixed: true,
    });
    const put = await call(t, operator, '/v1/admin/skill-locks', {
      method: 'PUT',
      body: { names: ['emails'] },
    });
    expect(put.status).toBe(204);
    try {
      const got = await (await call(t, a, '/v1/catalog/skills/emails')).json();
      expect(got).toMatchObject({ mine: false, locked: true });
      expect(got.skill.body).not.toBe(mine.body);
      const again = await call(t, a, '/v1/catalog/skills', { method: 'POST', body: mine });
      expect(again.status).toBe(403);
      const unknown = await call(t, operator, '/v1/admin/skill-locks', {
        method: 'PUT',
        body: { names: ['not-a-base-skill'] },
      });
      expect(unknown.status).toBe(400);
    } finally {
      await call(t, operator, '/v1/admin/skill-locks', { method: 'PUT', body: { names: [] } });
    }
  });

  it('keeps every save, reads an old one and goes back to it', async () => {
    const a = await workshop();
    const name = `notes-${randomUUID().slice(0, 6)}`;
    const first = { ...skill(name), body: '- First way of writing the notes, kept here.' };
    const second = { ...skill(name), body: '- Second way of writing the notes, better.' };
    await call(t, a, '/v1/catalog/skills', { method: 'POST', body: first });
    await call(t, a, '/v1/catalog/skills', { method: 'POST', body: second });
    const { versions } = await (await call(t, a, `/v1/catalog/skills/${name}/versions`)).json();
    expect(versions).toHaveLength(2);
    const old = await (
      await call(t, a, `/v1/catalog/skills/${name}/versions/${versions[1].id}`)
    ).json();
    expect(old.skill.body).toBe(first.body);
    const back = await call(t, a, `/v1/catalog/skills/${name}/restore`, {
      method: 'POST',
      body: { id: versions[1].id },
    });
    expect(back.status).toBe(200);
    expect((await (await call(t, a, `/v1/catalog/skills/${name}`)).json()).skill.body).toBe(
      first.body,
    );
    expect(
      (await (await call(t, a, `/v1/catalog/skills/${name}/versions`)).json()).versions,
    ).toHaveLength(3);
    const b = await workshop();
    expect((await call(t, b, `/v1/catalog/skills/${name}/versions/${versions[1].id}`)).status).toBe(
      404,
    );
  });

  it('imports skills from a folder or a zip, each with its files, and says what does not read', async () => {
    const a = await workshop();
    const one = `pack-${randomUUID().slice(0, 6)}`;
    const res = await call(t, a, '/v1/catalog/skills/import', {
      method: 'POST',
      body: {
        files: {
          [`my-pack/${one}/SKILL.md`]: md(one),
          [`my-pack/${one}/references/style.md`]: '# Style\n\nShort sentences.\n',
          'my-pack/broken/SKILL.md': 'no front matter here',
          'my-pack/README.md': '# not a skill',
        },
      },
    });
    const out = await res.json();
    expect(out.imported).toEqual([one]);
    expect(out.problems).toHaveLength(1);
    expect(out.problems[0].path).toBe('my-pack/broken/SKILL.md');
    const got = await (await call(t, a, `/v1/catalog/skills/${one}`)).json();
    expect(got.skill).toMatchObject({
      descriptionFr: `Écrire ${one} comme cette équipe.`,
      files: { 'references/style.md': '# Style\n\nShort sentences.\n' },
    });
  });

  it('imports skills from a GitHub link, with the person’s own connection', async () => {
    expect(readGitHubLink('https://github.com/jc/kit/tree/main/skills/seo-plus')).toEqual({
      fullName: 'jc/kit',
      ref: 'main',
      path: 'skills/seo-plus',
    });
    expect(readGitHubLink('github.com/jc/kit')).toEqual({
      fullName: 'jc/kit',
      ref: null,
      path: '',
    });
    expect(readGitHubLink('https://gitlab.com/jc/kit')).toBeNull();
    const a = await workshop();
    const repo = `jc/kit-${randomUUID().slice(0, 6)}`;
    const [x, y] = [`gh-${randomUUID().slice(0, 6)}`, `gh-${randomUUID().slice(0, 6)}`];
    t.world.repositories.push({
      fullName: repo,
      name: repo.split('/')[1]!,
      defaultBranch: 'main',
      url: '',
      private: false,
      pushedAt: null,
    });
    t.world.files.set(repo, {
      [`skills/${x}/SKILL.md`]: md(x),
      [`skills/${x}/references/r.md`]: '# R\n',
      [`skills/${y}/SKILL.md`]: md(y),
      'README.md': '# kit',
    });
    const out = await (
      await call(t, a, '/v1/catalog/skills/import-github', {
        method: 'POST',
        body: { link: `https://github.com/${repo}/tree/main/skills` },
      })
    ).json();
    expect(out.imported.sort()).toEqual([x, y].sort());
    const got = await (await call(t, a, `/v1/catalog/skills/${x}`)).json();
    expect(got.skill.files).toEqual({ 'references/r.md': '# R\n' });
    const bad = await call(t, a, '/v1/catalog/skills/import-github', {
      method: 'POST',
      body: { link: 'https://example.com/not-github' },
    });
    expect(bad.status).toBe(400);
  });
});
