/**
 * The live tour (034): what a chat agent does to ship twice in a row, against a deployed Pono, with
 * an agent key only (« Agents → Donner un accès », read and act). Run after every deploy.
 *
 *   PONO_URL=https://pono.kete.digital PONO_TOKEN=pono_… PROJECT=site-cabinet \
 *     pnpm --filter @pono/api exec tsx scripts/release-live.ts
 *
 * Steps: the project is found and its server woken → dev starts → a capture by Pono's own tool →
 * a fake key is refused before it leaves the server → an edit is pushed and proposed → in `auto`
 * it ships, in `ask` it waits for the person → a second edit is pushed and proposed: it must not
 * conflict with the first → list_releases shows whether production serves them. The person's own
 * gestures (approve, change the mode, roll back) stay in the console: the script says when.
 * Prints what it sees, never a key. Exits 1 at the first broken step.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const URL_ = process.env.PONO_URL ?? 'https://pono.kete.digital';
const TOKEN = process.env.PONO_TOKEN;
const PROJECT = process.env.PROJECT;
if (!TOKEN || !PROJECT) throw new Error('PONO_TOKEN and PROJECT are required.');

const t0 = Date.now();
const log = (step: string, detail: unknown = '') =>
  console.log(
    `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${step}`,
    typeof detail === 'string' ? detail : JSON.stringify(detail),
  );
const fail = (step: string, detail: unknown): never => {
  log(`✗ ${step}`, detail);
  process.exit(1);
};

const client = new Client({ name: 'pono-release-live', version: '1' });
await client.connect(
  new StreamableHTTPClientTransport(new URL(`${URL_}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
  }),
);

type Content = { type: string; text?: string; data?: string };
async function tool<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: Content[];
    isError?: boolean;
  };
  const text = r.content.find((c) => c.type === 'text')?.text ?? '{}';
  const image = r.content.some((c) => c.type === 'image');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { body: body as T, error: r.isError === true, image };
}

const found = await tool<{ projects?: { id: string; name: string }[] } | { id: string }[]>(
  'find_project',
);
const list = Array.isArray(found.body) ? found.body : (found.body.projects ?? []);
const project = (list as { id: string; name: string; server_id?: string }[]).find(
  (p) => p.name === PROJECT,
);
if (!project) fail('project', `no project named ${PROJECT}`);
const projectId = project!.id;
log('project', projectId);

const refreshed = await tool<{ server_id?: string; release_mode?: string; server_status?: string }>(
  'refresh',
  { projectId },
);
const mode = refreshed.body.release_mode ?? 'ask';
if (refreshed.body.server_status !== 'running' && refreshed.body.server_id) {
  const woken = await tool('set_server', { serverId: refreshed.body.server_id, awake: true });
  if (woken.error) fail('set_server', woken.body);
}
const dev = await tool<{ phase?: string }>('start_dev', { projectId });
if (dev.error) fail('start_dev', dev.body);
log('dev', dev.body.phase);

const shot = await tool('review_design', { projectId, device: 'mobile' });
if (shot.error || !shot.image) fail('review_design', shot.body);
log('capture by Pono', 'image received');

const fake = `AKIA${'PONOTESTFAKE0000'}`;
await tool('write_file', {
  projectId,
  path: 'src/pono-live-guard.ts',
  content: `export const K = '${fake}';\n`,
});
const refused = await tool<{ pushed: boolean; findings?: unknown[] }>('push_changes', {
  projectId,
  message: 'live tour: fake key',
});
if (refused.body.pushed !== false || !refused.body.findings?.length)
  fail('secret guard', refused.body);
await tool('apply_patch', {
  projectId,
  patch: ['*** Begin Patch', '*** Delete File: src/pono-live-guard.ts', '*** End Patch'].join(
    String.fromCharCode(10),
  ),
});
log('secret guard', 'fake key refused before the push');

async function shipOnce(n: number) {
  const stamp = new Date().toISOString();
  await tool('write_file', {
    projectId,
    path: 'public/pono-live.txt',
    content: `live tour ${n} · ${stamp}\n`,
  });
  const pushed = await tool<{ pushed: boolean; commit?: string }>('push_changes', {
    projectId,
    message: `live tour ${n}`,
  });
  if (!pushed.body.pushed) fail(`push ${n}`, pushed.body);
  const proposed = await tool<{
    proposal: { number: number } | null;
    releases: { number: number; verdict: string; status: string }[];
  }>('propose_release', { projectId });
  if (proposed.error) fail(`propose ${n}`, proposed.body);
  const release = proposed.body.releases.find((r) => r.number === proposed.body.proposal?.number);
  log(`release ${n}`, release ?? proposed.body);
  if (!release || release.verdict === 'refused') fail(`release ${n}`, proposed.body);
  return release!;
}

const first = await shipOnce(1);
if (mode !== 'auto' && first.status === 'waiting') {
  log('person', 'validate this release in the console, then run the script again for the second');
  process.exit(0);
}
const second = await shipOnce(2);
if (second.status === 'failed') fail('second release', second);
const releases = await tool<{ number: number; status: string; live: string | null }[]>(
  'list_releases',
  { projectId },
);
log(
  'production',
  (Array.isArray(releases.body) ? releases.body : [])
    .slice(0, 3)
    .map((r) => `#${r.number} ${r.status} ${r.live ?? ''}`),
);
log('✓ live tour', 'two releases in a row');
await client.close();
