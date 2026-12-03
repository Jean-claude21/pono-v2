/**
 * The person's coding agent on a real server (063, D-073), through the local console and API
 * (PONO_SERVER_TEMPLATE=pono-web-6). Proves, for real:
 *   hand_task before any sign-in → agent.not_connected with the console's address →
 *   Claude Code's sign-in: its page, and a code reaching the agent (a wrong one, refused in its words) →
 *   Codex's sign-in: its page and one-time code →
 *   Codex signed in on the server (with the author's API key, straight on the server: Pono never sees it) →
 *   hand_task from MCP → the server stays awake for the task → the agent writes the file →
 *   command_output says done → the usual awake time comes back → show_changes shows the file →
 *   sign-out, server released.
 * Prints what it sees, never a key.
 *
 *   GITHUB_TOKEN=$(gh auth token) node --env-file=../../../.secrets/.admin.env --import tsx scripts/agent-live.ts
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE = process.env.PONO_CONSOLE_URL ?? 'http://localhost:3000';
const GH = process.env.GITHUB_TOKEN;
const A37 = process.env.AGENT37_API_KEY;
const OPENAI = process.env.OPENAI_API_KEY;
if (!GH || !A37 || !OPENAI)
  throw new Error('GITHUB_TOKEN, AGENT37_API_KEY and OPENAI_API_KEY are required.');
const PROBE = 'Jean-claude21/pono-devloop-probe';

const t0 = Date.now();
const log = (step: string, detail: unknown = '') =>
  console.log(
    `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${step}`,
    typeof detail === 'string' ? detail : JSON.stringify(detail),
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`FAILED: ${what}`);
  log(`ok  ${what}`);
};

const cookies = new Map<string, string>();
const jar = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
const keep = (r: Response) => {
  for (const h of r.headers.getSetCookie()) {
    const [pair] = h.split(';');
    const [k, v] = pair!.split('=');
    cookies.set(k!, v ?? '');
  }
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function call(path: string, method = 'GET', body?: unknown) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      cookie: jar(),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  keep(r);
  const text = await r.text();
  return { status: r.status, body: (text.startsWith('{') ? JSON.parse(text) : null) as Json };
}
/** The sandbox host, straight: only to find the server and sign Codex in with the author's key. */
const host = async (path: string, init: { method?: string; body?: unknown } = {}) => {
  const r = await fetch(`https://api.agent37.com/v1${path}`, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${A37}`, 'content-type': 'application/json' },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return (await r.json()) as Json;
};

let r = await fetch(`${BASE}/auth/sign-in/dev?login=jean-claude`, { redirect: 'manual' });
keep(r);
r = await fetch(r.headers.get('location')!, { redirect: 'manual', headers: { cookie: jar() } });
keep(r);
await call('/v1/connections', 'POST', { provider: 'github', fields: { token: GH } });
for (const s of (await call('/v1/servers')).body.servers as { id: string; status: string }[])
  if (s.status === 'running') await call(`/v1/servers/${s.id}/sleep`, 'POST');

const imported = await call('/v1/projects', 'POST', { repository: PROBE, proposeManifest: false });
const projectId: string =
  imported.status === 201
    ? imported.body.id
    : (await call('/v1/projects')).body.projects.find(
        (p: { repository: string }) => p.repository.toLowerCase() === PROBE.toLowerCase(),
      ).id;

const granted = await call('/v1/agents', 'POST', { name: 'agent probe', scope: 'act' });
const mcp = new Client({ name: 'agent-live', version: '1' });
const tool = async (name: string, args: Record<string, unknown> = {}) => {
  const res = (await mcp.callTool({ name, arguments: { projectId, ...args } })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { error: Boolean(res.isError), body: JSON.parse(res.content[0]!.text) as Json };
};

let serverId: string | null = null;
let externalId: string | null = null;
try {
  const current = (await call('/v1/servers')).body.servers as {
    id: string;
    projectId: string;
    status: string;
  }[];
  let mine = current.find((s) => s.projectId === projectId && s.status !== 'released');
  if (!mine) {
    const res = await call(`/v1/projects/${projectId}/server`, 'POST', { agent: 'claude-code' });
    if (res.status !== 201) throw new Error(`no server: ${res.status} ${JSON.stringify(res.body)}`);
    mine = res.body.server;
  } else if (mine.status !== 'running') await call(`/v1/servers/${mine.id}/wake`, 'POST', {});
  serverId = mine!.id;
  const instances = (await host('/instances')).data as {
    id: string;
    metadata?: { project?: string };
  }[];
  externalId = instances.find((i) => i.metadata?.project === projectId)?.id ?? null;
  check(Boolean(externalId), 'the project has a real server');

  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${granted.body.token}` } },
    }),
  );
  const started = await tool('start_dev');
  check(!started.error, 'start_dev');
  for (let i = 0; i < 100; i++) {
    const s = (await tool('dev_status', { lines: 5 })).body;
    if (s.phase === 'running' && s.http > 0 && s.http < 500) break;
    await sleep(3000);
  }

  const before = await tool('hand_task', { task: 'Write a note in notes/agent.md.' });
  check(
    before.error && before.body.error.code === 'agent.not_connected',
    'hand_task before any sign-in: agent.not_connected',
  );
  check(
    JSON.stringify(before.body).includes(`/projects/${projectId}`),
    'it gives the console page where the person connects',
  );

  const claude = await call(`/v1/projects/${projectId}/agent/login`, 'POST', {
    agent: 'claude-code',
  });
  check(
    claude.status === 200 && /^https:\/\/claude\.com\/cai\/oauth\/authorize/.test(claude.body.url),
    "Claude Code's own sign-in page, to open",
  );
  const wrong = await call(`/v1/projects/${projectId}/agent/code`, 'POST', {
    code: 'not-a-real-code#not-a-state',
  });
  log('wrong code', wrong.body);
  check(
    wrong.status === 200 && /code wasn.t accepted|failed/i.test(wrong.body.failure ?? ''),
    'the code reaches the agent, which answers in its words',
  );

  const codex = await call(`/v1/projects/${projectId}/agent/login`, 'POST', { agent: 'codex' });
  check(
    codex.status === 200 &&
      codex.body.url === 'https://auth.openai.com/codex/device' &&
      /^[A-Z0-9]{4}-[A-Z0-9]{4,5}$/.test(codex.body.code),
    "Codex's own sign-in page and one-time code",
  );

  // The author's account, straight on the server: what a person does on OpenAI's page.
  const signed = await host(`/instances/${externalId}/exec`, {
    method: 'POST',
    body: {
      command: `[ -f ~/.pono-agent/login.pid ] && kill $(cat ~/.pono-agent/login.pid) 2>/dev/null; printf '%s' '${OPENAI}' | codex login --with-api-key >/dev/null 2>&1; codex login status 2>&1 | head -1`,
    },
  });
  log('codex on the server', {
    exit: signed.exit_code,
    signedIn: /configured|logged in/i.test(String(signed.stdout ?? '')),
  });
  const accounts = (await call(`/v1/projects/${projectId}/agent`)).body.accounts;
  log('accounts', accounts);
  check(accounts.codex.connected === true, 'the console sees Codex signed in');

  const handed = await tool('hand_task', {
    agent: 'codex',
    minutes: 10,
    task: 'Create the file notes/agent.md containing exactly one line: "Written by the coding agent through Pono." Change nothing else. There are no tests to run.',
  });
  log('hand_task', handed.body);
  check(!handed.error && Boolean(handed.body.job), 'hand_task answers a job at once');
  const awake = (await host(`/instances/${externalId}`)).idle_timeout_seconds;
  check(awake === 10 * 60 + 900, `the server stays awake for the task (${awake}s)`);

  let out: Json = null;
  for (let i = 0; i < 60; i++) {
    await sleep(10_000);
    out = (await tool('command_output', { job: handed.body.job })).body;
    if (out.done) break;
  }
  log('agent output (end)', String(out?.output ?? '').slice(-600));
  check(out?.done === true && out.exitCode === 0, 'the agent finished its task');
  const back = (await host(`/instances/${externalId}`)).idle_timeout_seconds;
  check(back !== 10 * 60 + 900, `the usual awake time is back (${back}s)`);

  const changes = (await tool('show_changes')).body;
  check(JSON.stringify(changes).includes('notes/agent.md'), 'show_changes shows the agent’s file');
  const file = (await tool('read_file', { path: 'notes/agent.md' })).body;
  check(
    JSON.stringify(file).includes('Written by the coding agent through Pono.'),
    'the file says what was asked',
  );

  const out2 = await call(`/v1/projects/${projectId}/agent/logout`, 'POST', { agent: 'codex' });
  check(out2.body.accounts.codex.connected === false, 'sign-out: Codex leaves the server');

  const journal = JSON.stringify((await call(`/v1/projects/${projectId}`)).body);
  check(
    journal.includes('agent.task') && !journal.includes(OPENAI.slice(-12)),
    'journaled, never a key',
  );
} finally {
  await mcp.close().catch(() => undefined);
  await call(`/v1/agents/${granted.body.id}`, 'DELETE');
  if (serverId)
    log('server released', { status: (await call(`/v1/servers/${serverId}`, 'DELETE')).status });
}
log('done');
