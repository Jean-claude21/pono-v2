import { randomBytes } from 'node:crypto';
import { inject } from 'vitest';
import { createApp, type AppDeps } from '../../src/app.js';
import type { Connectable } from '../../src/features/connections/index.js';
import type { KeyMinter } from '../../src/features/keys/index.js';
import { loadCatalog } from '../../src/features/catalog/index.js';
import { devIdentity } from '../../src/features/identity/index.js';
import type {
  CodeHost,
  Database,
  Deployment,
  HostedSite,
  Hosting,
  LinkChecker,
  Repository,
} from '../../src/features/projects/index.js';
import type { ChangedFile } from '../../src/features/releases/guards.js';
import type {
  BranchComparison,
  DependencyAlert,
  Issue,
  TaskTracker,
  Milestone,
  Proposal,
} from '../../src/features/projects/ports.js';
import type { SiteAnalytics } from '../../src/features/analytics/index.js';
import type {
  HostedServer,
  NetworkPolicy,
  ProjectServerHost,
  ServerBackup,
} from '../../src/features/servers/index.js';
import type { Reading, UsageSource } from '../../src/features/usage/index.js';
import { createPool, type Pool } from '../../src/platform/db.js';
import { ProviderError } from '../../src/platform/http.js';
import type { Licence, LicenceProvider, StoreSale } from '../../src/features/billing/licences.js';
import { verifyChariowSignature } from '../../src/infrastructure/providers/chariow.js';
import { Sealer } from '../../src/platform/secrets.js';
import { declaredConnectables } from '../../src/features/measures/tools.js';
import { devBilling } from '../../src/infrastructure/providers/stripe.js';

export const PUBLIC_URL = 'http://console.test';

/** A provider in memory: accepts the key `good`, refuses any other. */
export function fakeConnectable(id: string, kind: Connectable['kind']): Connectable {
  return {
    id,
    kind,
    fields: ['token'],
    async verify(fields) {
      if (fields.token === 'down') throw new ProviderError(id, null, 'No answer');
      if (fields.token !== 'good') throw new ProviderError(id, 401, 'Answered 401');
      return { account: `${id}-account`, credential: `${id}:${fields.token}` };
    },
  };
}

/** A service making keys per project in memory (079): `world.madeKeys`. */
export function fakeKeys(w: World, provider: string, variable: string): KeyMinter {
  return {
    provider,
    variable,
    async mint(credential, project) {
      if (credential !== `${provider}:good`) throw new ProviderError(provider, 401, 'Answered 401');
      if (w.keysRefused) throw new ProviderError(provider, 403, 'Answered 403');
      const id = `${provider}-key-${w.madeKeys.size + 1}`;
      w.madeKeys.set(id, { provider, project: project.name, revoked: false });
      return { externalId: id, secret: `secret-${id}` };
    },
    async revoke(_credential, externalId) {
      const key = w.madeKeys.get(externalId);
      if (!key) throw new ProviderError(provider, 404, 'Answered 404');
      key.revoked = true;
    },
  };
}

/** A task tracker in memory (080): one team « PRO », issues in `world.trackerIssues`. */
export function fakeTracker(w: World): TaskTracker {
  return {
    ...fakeConnectable('tracker', 'tasks'),
    async teams(credential) {
      if (credential !== 'tracker:good') throw new ProviderError('tracker', 401, 'Answered 401');
      return [{ id: 'team-1', name: 'Produit', key: 'PRO' }];
    },
    async listIssues(_c, team, label) {
      return (w.trackerIssues.get(team) ?? []).filter((i) => i.labels.includes(label));
    },
    async createIssue(_c, team, input) {
      const list = w.trackerIssues.get(team) ?? [];
      const number = list.length + 1;
      const made: Issue = {
        number,
        ref: `PRO-${number}`,
        title: input.title,
        body: input.body,
        url: `https://tracker.test/PRO-${number}`,
        labels: input.labels,
        due: null,
        createdAt: new Date(),
      };
      w.trackerIssues.set(team, [...list, made]);
      return made;
    },
    async commentIssue(_c, team, number, body) {
      w.trackerComments.push({ team, number, body });
    },
  };
}

/** Usage in memory: what `world.usage` holds, or a refusal when it is null. */
export function fakeUsage(w: World): UsageSource {
  return {
    id: 'host',
    async read() {
      if (w.usage === null) throw new ProviderError('host', 403, 'Answered 403');
      return w.usage;
    },
  };
}

/** Servers in memory, like the host would keep them. */
export function fakeServerHost(w: World): ProjectServerHost {
  let next = 0;
  return {
    id: 'servers',
    async create(input) {
      const externalId = `srv${++next}`;
      const server: HostedServer = {
        externalId,
        status: 'running',
        url: `https://${externalId}.servers.test`,
        size: '2 vCPU · 4 GB',
        monthlyMicros: 4_760_000,
      };
      w.servers.set(externalId, { ...server, env: input.env });
      return server;
    },
    async get(id) {
      return w.servers.get(id) ?? null;
    },
    async sleep(id) {
      w.servers.get(id)!.status = 'sleeping';
    },
    async wake(id) {
      // 139: a sandbox already changing state answers 409 this many times first.
      if (w.wakeConflicts > 0) {
        w.wakeConflicts--;
        throw new ProviderError('sandbox', 409, 'state changed');
      }
      w.servers.get(id)!.status = 'running';
    },
    async monthSpend() {
      return new Map(w.spend);
    },
    async destroy(id) {
      w.servers.delete(id);
    },
    publicHostSuffix: '.servers.test',
    async run(id, command) {
      w.commands.push({ id, command, background: false });
      return w.shell(command);
    },
    async start(id, command) {
      w.commands.push({ id, command, background: true });
      return { pid: 4242 };
    },
    async publishPort(id, port) {
      return { url: `https://${id}-${port}.servers.test` };
    },
    async previewLink(id, port, ttlSeconds) {
      return {
        url: `https://${id}-${port}.servers.test/?token=t${ttlSeconds}`,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
      };
    },
    async unpublishPort(id, port) {
      w.unpublished.push(`${id}:${port}`);
    },
    async setNetwork(id, policy) {
      w.network.set(id, policy);
    },
    async setIdle(id, seconds) {
      w.idle.set(id, seconds);
    },
    networkNeeds: ['api.servers.test'],
    backups: {
      async list(id) {
        return w.backups.get(id) ?? [];
      },
      async create(id) {
        const known = w.backups.get(id) ?? [];
        const last = known.find((b) => b.kind === 'manual');
        if (last && Date.now() - +last.createdAt < 15 * 60_000)
          throw new ProviderError('servers', 429, 'Answered 429');
        const made: ServerBackup = {
          id: `bk${known.length + 1}x${id}`,
          kind: 'manual',
          createdAt: new Date(),
          sizeBytes: 1000,
        };
        w.backups.set(id, [made, ...known.filter((b) => b.kind !== 'manual')]);
        return made;
      },
      async restore(id, backupId) {
        w.restored.push(`${id}:${backupId}`);
      },
    },
  };
}

/** An analytics provider in memory, which creates sites like Umami does. */
export function fakeAnalytics(w: World): SiteAnalytics {
  let next = 0;
  return {
    id: 'umami',
    async listSites() {
      return [...w.analyticsSites.entries()].map(([ref, s]) => ({
        ref,
        name: s.name,
        domain: null,
      }));
    },
    async createSite(_c, input) {
      const ref = `site-${++next}-${input.name}`;
      w.analyticsSites.set(ref, { name: input.name, pageviews: 0 });
      return {
        ref,
        name: input.name,
        domain: input.domain,
        script: `<script data-website-id="${ref}"></script>`,
      };
    },
    async stats(_c, site) {
      const s = w.analyticsSites.get(site);
      if (!s) throw new ProviderError('umami', 404, 'Answered 404');
      return {
        pageviews: s.pageviews,
        visitors: Math.round(s.pageviews / 2),
        visits: Math.round(s.pageviews / 1.5),
        bounceRate: 0.4,
        topPages: [{ path: '/', views: s.pageviews }],
        topReferrers: [],
      };
    },
  };
}

/** A licence store (D-041): knows the keys of `world.licences`, with the API key `store-key`. */
function fakeLicences(w: World): LicenceProvider {
  const known = (apiKey: string) => {
    if (apiKey !== 'store-key') throw new ProviderError('store', 401, 'bad key');
  };
  return {
    id: 'store',
    async read(apiKey, key) {
      known(apiKey);
      return w.licences.get(key) ?? null;
    },
    async activate(apiKey, key, device) {
      known(apiKey);
      const l = w.licences.get(key)!;
      w.activations.push(`${key}@${device}`);
      const active = { ...l, status: 'active' as const, usable: true };
      w.licences.set(key, active);
      return active;
    },
    async products(apiKey) {
      known(apiKey);
      return [{ id: 'prd_solo', name: 'Pono Solo', licence: true }];
    },
    async store(apiKey) {
      known(apiKey);
      return { name: 'Store', url: 'https://store.test' };
    },
    async checkout(apiKey, input) {
      known(apiKey);
      w.checkouts.push(input);
      return { url: `https://store.test/pay/${input.productId}`, completed: false };
    },
    async sale(apiKey, id) {
      known(apiKey);
      return w.sales.get(id) ?? null;
    },
    async licencesOf(apiKey, email) {
      known(apiKey);
      return [...w.licences.entries()]
        .filter(([, l]) => l.customerEmail === email)
        .map(([key, l]) => ({ ...l, key }));
    },
    verify: verifyChariowSignature,
  };
}

export interface World {
  proposals: Map<string, (Proposal & { base?: string })[]>;
  /** 105: the project's CI on a commit, by sha; none when absent. */
  checks: Map<string, { state: 'passed' | 'pending' | 'failed' | 'none'; failing: string[] }>;
  /** Pushed branches: `fullName@branch` → head, for proposals opened from them (D-039). */
  branchHeads: Map<string, string>;
  /** What each server spent this month at the host, by external id (D-040). */
  spend: Map<string, number>;
  wakeConflicts: number;
  /** Licence keys a store sold (D-041), and the keys activated, with the device. */
  licences: Map<string, Licence>;
  activations: string[];
  /** Payment pages opened at the store, and the sales it knows (D-043). */
  checkouts: Parameters<LicenceProvider['checkout']>[1][];
  sales: Map<string, StoreSale>;
  proposalFiles: Map<string, ChangedFile[]>;
  statuses: { fullName: string; sha: string; state: string; description?: string }[];
  /** Pono's administrators; a test adds a login to read amounts (095). */
  admins: string[];
  /** 134: like GitHub, a just-created issue is not listed yet while this is on. */
  listLag: boolean;
  merged: string[];
  /** Commands sent to project servers, and how the fake shell answers them. */
  commands: { id: string; command: string; background: boolean }[];
  /** Awake time without traffic set on a server while it runs (063). */
  idle: Map<string, number>;
  shell: (command: string) => { exitCode: number; stdout: string; stderr: string };
  /** Analytics sites in memory: id → stats served. */
  analyticsSites: Map<string, { name: string; pageviews: number }>;
  /** Repositories marked as starters. */
  templates: Set<string>;
  /** Pull requests Pono opened with files: `fullName` → the last one. */
  opened: Map<string, { branch: string; title: string; files: Record<string, string> }>;
  rollbacks: string[];
  /** 098: `ref:deployment` put back online. */
  restores: string[];
  /** How dev stands against production per repository (034); absent: one new commit, one file. */
  comparisons: Map<string, BranchComparison>;
  realigned: string[];
  branchMerges: string[];
  fastForwards: string[];
  /** Why a proposal cannot merge, per `fullName#number` (e.g. dirty), and merges that fail. */
  proposalStates: Map<string, string>;
  failingMerges: Set<string>;
  /** Sites with no earlier production version: rollback answers 409. */
  noPrevious: Set<string>;
  files: Map<string, Record<string, string>>;
  servers: Map<string, HostedServer & { env: Record<string, string> }>;
  usage: Reading[] | null;
  repositories: Repository[];
  sites: Map<string, HostedSite & { repository: string }>;
  /** 093: how the hosting's picture CDN answers. */
  fetchPicture?: (url: string, init?: RequestInit) => Promise<Response>;
  /** 118: the skills directory's answers. */
  directory?: (url: string) => Promise<Response>;
  /** 124: how a declared tool answers (its HTTP API or its MCP server). */
  tool?: (url: string, init?: RequestInit) => Promise<Response>;
  deployments: Map<string, Deployment[]>;
  databases: Map<string, string>;
  /** 136: databases Pono made at the database tool, by name; and the variables a site holds. */
  provisioned: string[];
  siteVariables: Map<string, { name: string; production: string; development: string }[]>;
  /** 137: the hosting refuses the values Pono sends. */
  variablesRefused: boolean;
  links: Map<string, 'up' | 'down'>;
  /** Credentials the adapters were called with: never anything else than the sealed one, opened. */
  seen: string[];
  /** Keys and hooks a hosting was given on repositories (D-037). */
  keys: string[];
  hooks: string[];
  /** Branches a created site also builds as previews: site ref → branches (D-039). */
  previewBranches: Map<string, string[]>;
  /** Branches a hosting was asked to build as previews: `ref@branch`. */
  branchBuilds: string[];
  /** Server safety (D-031): network policies applied, ports closed, restore points, restores. */
  network: Map<string, NetworkPolicy>;
  unpublished: string[];
  backups: Map<string, ServerBackup[]>;
  restored: string[];
  /** Issues by repository (056), comments written on them, and Dependabot alerts. */
  issues: Map<string, Issue[]>;
  milestones: Map<string, Milestone[]>;
  comments: { fullName: string; number: number; body: string }[];
  alerts: Map<string, DependencyAlert[]>;
  /** The person's own MCP servers (078), as Pono reaches them; a test sets the handler. */
  outside: ((url: string | URL, init?: RequestInit) => Promise<Response>) | null;
  /** Keys made per project at a service (079), by id; `revoked` once cut there. */
  madeKeys: Map<string, { provider: string; project: string; revoked: boolean }>;
  /** The service refuses to make keys (a key without that right). */
  keysRefused: boolean;
  /** A tracker's issues by team (080), and what Pono wrote on them. */
  trackerIssues: Map<string, Issue[]>;
  trackerComments: { team: string; number: number; body: string }[];
}

export function world(): World {
  return {
    usage: [],
    proposals: new Map(),
    checks: new Map(),
    branchHeads: new Map(),
    spend: new Map(),
    wakeConflicts: 0,
    licences: new Map(),
    activations: [],
    checkouts: [],
    sales: new Map(),
    previewBranches: new Map(),
    branchBuilds: [],
    proposalFiles: new Map(),
    statuses: [],
    admins: ['operator'],
    listLag: false,
    merged: [],
    commands: [],
    idle: new Map(),
    shell: () => ({ exitCode: 0, stdout: '', stderr: '' }),
    analyticsSites: new Map(),
    templates: new Set(),
    opened: new Map(),
    rollbacks: [],
    restores: [],
    comparisons: new Map(),
    realigned: [],
    branchMerges: [],
    fastForwards: [],
    proposalStates: new Map(),
    failingMerges: new Set(),
    noPrevious: new Set(),
    files: new Map(),
    servers: new Map(),
    repositories: [],
    sites: new Map(),
    deployments: new Map(),
    databases: new Map(),
    provisioned: [],
    siteVariables: new Map(),
    variablesRefused: false,
    links: new Map(),
    seen: [],
    keys: [],
    hooks: [],
    network: new Map(),
    unpublished: [],
    backups: new Map(),
    restored: [],
    issues: new Map(),
    milestones: new Map(),
    outside: null,
    madeKeys: new Map(),
    keysRefused: false,
    trackerIssues: new Map(),
    trackerComments: [],
    comments: [],
    alerts: new Map(),
  };
}

export function fakeAdapters(w: World): AppDeps['adapters'] {
  const issued = new Map<string, number>();
  const codeHost: CodeHost = {
    id: 'code',
    async listRepositories(credential) {
      w.seen.push(credential);
      return w.repositories;
    },
    async repositoryAccess() {
      return {
        install: 'https://code.test/apps/pono/installations/new',
        manage: [{ account: 'jc', url: 'https://code.test/settings/installations/1' }],
      };
    },
    async createRepository(credential, input) {
      w.seen.push(credential);
      if (w.repositories.some((r) => r.name === input.name))
        throw new ProviderError('code', 409, 'exists');
      const repository = {
        fullName: `jc/${input.name}`,
        name: input.name,
        defaultBranch: 'main',
        url: '',
        private: input.private,
        pushedAt: null,
      };
      w.repositories.push(repository);
      const starter = input.starter ? (w.files.get(input.starter) ?? {}) : {};
      w.files.set(repository.fullName, { ...starter, ...input.files });
      return repository;
    },
    async listDirectory(_c, fullName, path) {
      const prefix = `${path.replace(/\/$/, '')}/`;
      return Object.keys(w.files.get(fullName) ?? {})
        .filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))
        .map((f) => f.slice(prefix.length));
    },
    async listFolders(_c, fullName, path) {
      const prefix = path ? `${path.replace(/\/$/, '')}/` : '';
      const rest = Object.keys(w.files.get(fullName) ?? {})
        .filter((f) => f.startsWith(prefix) && f.slice(prefix.length).includes('/'))
        .map((f) => f.slice(prefix.length).split('/')[0]!);
      return [...new Set(rest)];
    },
    gitAccess(credential, fullName) {
      return {
        url: `https://code.test/${fullName}.git`,
        header: `AUTHORIZATION: basic ${Buffer.from(credential).toString('base64')}`,
      };
    },
    sshUrl: (fullName: string) => `git@code.test:${fullName}.git`,
    async grantReadKey(credential, fullName, _title, publicKey) {
      w.seen.push(credential);
      if (fullName.includes('locked')) throw new ProviderError('code', 403, 'Answered 403');
      w.keys.push(`${fullName}:${publicKey}`);
    },
    async addPushHook(_c, fullName, url) {
      w.hooks.push(`${fullName}:${url}`);
    },
    async markAsTemplate(_c, fullName) {
      w.templates.add(fullName);
    },
    async addEventHook(_c, fullName, url) {
      w.hooks.push(`events:${fullName}:${url}`);
    },
    async listProposals(_c, fullName, base) {
      // A proposal without a base goes into whichever base is asked (before 105).
      return (w.proposals.get(fullName) ?? []).filter((x) => (x.base ?? base) === base);
    },
    async checksOf(_c, _fullName, sha) {
      return w.checks.get(sha) ?? { state: 'none', failing: [] };
    },
    async listMilestones(_c, fullName) {
      return w.milestones.get(fullName) ?? [];
    },
    async listIssues(_c, fullName, label) {
      return (w.issues.get(fullName) ?? []).filter(
        (i) =>
          i.labels.includes(label) && !(w.listLag && Date.now() - i.createdAt.getTime() < 5000),
      );
    },
    async createIssue(_c, fullName, input) {
      const list = w.issues.get(fullName) ?? [];
      // A closed issue keeps its number: the next one never takes it again.
      const number =
        Math.max(list.length, ...list.map((i) => i.number), issued.get(fullName) ?? 0) + 1;
      issued.set(fullName, number);
      const made = {
        number,
        title: input.title,
        body: input.body,
        url: `https://code.test/${fullName}/issues/${number}`,
        labels: input.labels,
        due: null,
        createdAt: new Date(),
      };
      w.issues.set(fullName, [...list, made]);
      return made;
    },
    async commentIssue(_c, fullName, number, body) {
      w.comments.push({ fullName, number, body });
    },
    async closeIssue(_c, fullName, number) {
      w.issues.set(
        fullName,
        (w.issues.get(fullName) ?? []).filter((i) => i.number !== number),
      );
    },
    async dependencyAlerts(_c, fullName) {
      return w.alerts.get(fullName) ?? [];
    },
    async proposalFiles(_c, fullName, number) {
      return w.proposalFiles.get(`${fullName}#${number}`) ?? [];
    },
    async commitFiles(_c, fullName, sha) {
      return w.proposalFiles.get(`${fullName}@${sha}`) ?? [];
    },
    async fileAt(_c, fullName, path) {
      return w.files.get(fullName)?.[path] ?? null;
    },
    async proposeFiles(credential, fullName, input) {
      w.seen.push(credential);
      w.opened.set(fullName, { branch: input.branch, title: input.title, files: input.files });
      return { number: 99, url: `https://code.test/${fullName}/pull/99` };
    },
    async openProposal(_c, fullName, input) {
      const open = w.proposals.get(fullName) ?? [];
      const known = open.find(
        (x) => x.branch === input.branch && (x.base ?? input.base) === input.base,
      );
      if (known) return { number: known.number, url: known.url };
      const head = w.branchHeads.get(`${fullName}@${input.branch}`);
      if (!head) return null;
      const proposal = {
        number: 100 + open.length,
        title: input.title,
        headSha: head,
        branch: input.branch,
        base: input.base,
        url: `https://code.test/${fullName}/pull/${100 + open.length}`,
      };
      w.proposals.set(fullName, [...open, proposal]);
      return { number: proposal.number, url: proposal.url };
    },
    async setReleaseStatus(_c, fullName, sha, state, description) {
      w.statuses.push({ fullName, sha, state, description });
    },
    async proposalState(_c, fullName, number) {
      return w.proposalStates.get(`${fullName}#${number}`) ?? 'clean';
    },
    async compareBranches(_c, fullName) {
      return (
        w.comparisons.get(fullName) ?? { aheadBy: 1, behindBy: 0, filesChanged: 1, baseOnly: [] }
      );
    },
    async realignBranch(_c, fullName, branch, onto) {
      w.realigned.push(`${fullName}:${branch}->${onto}`);
      const c = w.comparisons.get(fullName);
      if (c) w.comparisons.set(fullName, { ...c, behindBy: 0, baseOnly: [] });
      return 'realigned0000';
    },
    async mergeBranch(_c, fullName, base, head) {
      w.branchMerges.push(`${fullName}:${head}->${base}`);
      const c = w.comparisons.get(fullName);
      if (c) w.comparisons.set(fullName, { ...c, behindBy: 0, baseOnly: [] });
      return 'merged0000';
    },
    async fastForward(_c, fullName, branch, sha) {
      w.fastForwards.push(`${fullName}:${branch}@${sha}`);
      return true;
    },
    async merge(_c, fullName, number, sha) {
      if (w.failingMerges.has(`${fullName}#${number}`))
        throw new ProviderError('code', 405, 'not mergeable');
      const open = w.proposals.get(fullName) ?? [];
      const proposal = open.find((x) => x.number === number);
      if (!proposal || proposal.headSha !== sha) throw new ProviderError('code', 409, 'head moved');
      w.merged.push(`${fullName}#${number}@${sha}`);
      w.proposals.set(
        fullName,
        open.filter((x) => x.number !== number),
      );
      return { sha: `merge-${number}` };
    },
    async protect(_c, fullName) {
      return fullName.includes('private') ? 'unavailable_on_plan' : 'protected';
    },
    async repository(credential, fullName) {
      w.seen.push(credential);
      return w.repositories.find((r) => r.fullName === fullName) ?? null;
    },
  };
  const hosting: Hosting = {
    id: 'host',
    async findSite(credential, repository) {
      w.seen.push(credential);
      return [...w.sites.values()].find((s) => s.repository === repository.fullName) ?? null;
    },
    async site(_credential, ref) {
      return w.sites.get(ref) ?? null;
    },
    async deployments(_credential, ref) {
      return w.deployments.get(ref) ?? [];
    },
    async rollback(_credential, ref) {
      if (w.noPrevious.has(ref))
        throw new ProviderError('host', 409, 'No previous production deploy.');
      w.rollbacks.push(ref);
      return { commitSha: 'previous000' };
    },
    async restore(_credential, ref, deployment) {
      w.restores.push(`${ref}:${deployment}`);
    },
    async newDeployKey() {
      return { id: `key${w.keys.length + 1}`, publicKey: `ssh-ed25519 PUB${w.keys.length + 1}` };
    },
    async createSite(_credential, input) {
      if ([...w.sites.values()].some((s) => s.ref === input.name))
        throw new ProviderError('host', 422, 'name taken');
      const ref = input.name;
      const repository = input.gitUrl.replace(/^git@code\.test:|\.git$/g, '');
      const created = {
        ref,
        productionUrl: `https://${input.name}.host.test`,
        productionBranch: input.branch,
        updatedAt: null,
      };
      w.sites.set(ref, { ...created, repository });
      w.previewBranches.set(ref, input.previewBranches);
      return { site: created, pushHookUrl: `https://host.test/hooks/${ref}` };
    },
    async buildBranch(_credential, ref, branch) {
      w.branchBuilds.push(`${ref}@${branch}`);
    },
    async setVariables(_credential, ref, variables) {
      if (w.variablesRefused) throw new Error('hosting answered 403');
      const held = new Map((w.siteVariables.get(ref) ?? []).map((v) => [v.name, v]));
      for (const v of variables) held.set(v.name, v);
      w.siteVariables.set(ref, [...held.values()]);
    },
    async startBuild(_credential, ref) {
      w.deployments.set(ref, [
        {
          externalId: `${ref}-1`,
          environment: 'production',
          status: 'building',
          url: null,
          commitSha: null,
          createdAt: new Date(),
        },
      ]);
    },
  };
  const database: Database = {
    id: 'db',
    async findProject(_credential, name) {
      const ref = w.databases.get(name);
      return ref ? { ref } : null;
    },
    async provision(_credential, name) {
      const ref = w.databases.get(name) ?? `db-${name}`;
      if (!w.databases.has(name)) w.provisioned.push(name);
      w.databases.set(name, ref);
      return {
        ref,
        production: `postgres://owner:prod-secret@main.${name}.db.test/app`,
        development: `postgres://owner:dev-secret@dev.${name}.db.test/app`,
      };
    },
  };
  const links: LinkChecker = { check: async (url) => w.links.get(url) ?? 'up' };
  return {
    codeHosts: [codeHost],
    hostings: [hosting],
    databases: [database],
    links,
    trackers: [fakeTracker(w)],
  };
}

export interface TestApp {
  app: ReturnType<typeof createApp>;
  deps: AppDeps;
  pool: Pool;
  world: World;
  now: { value: Date };
}

export function testApp(): TestApp {
  const pool = createPool(inject('appUrl'));
  const w = world();
  const now = { value: new Date('2026-11-12T12:00:00Z') };
  const toolFetch = ((url: string | URL | Request, init?: RequestInit) =>
    w.tool
      ? w.tool(String(url instanceof Request ? url.url : url), init)
      : Promise.reject(new Error('No tool in this test.'))) as typeof fetch;
  const deps: AppDeps = {
    pool,
    sealer: new Sealer(randomBytes(32).toString('base64')),
    publicUrl: PUBLIC_URL,
    secureCookies: false,
    identity: [devIdentity()],
    connectable: [
      fakeConnectable('code', 'code_host'),
      fakeConnectable('host', 'hosting'),
      fakeConnectable('db', 'database'),
      fakeConnectable('umami', 'analytics'),
      fakeConnectable('mail', 'mail'),
      fakeConnectable('tracker', 'tasks'),
      fakeConnectable('shop', 'sales'),
      // 124: the declared tools, answering through the test's tool server.
      ...declaredConnectables(toolFetch),
    ],
    toolFetch,
    keyMinters: [fakeKeys(w, 'mail', 'MAIL_API_KEY'), fakeKeys(w, 'db', 'DB_API_KEY')],
    analytics: [fakeAnalytics(w)],
    adapters: fakeAdapters(w),
    usageSources: [fakeUsage(w)],
    serverHost: fakeServerHost(w),
    serverBudgetMicros: 5_000_000,
    serverIdleSeconds: 1800,
    fetchPicture: ((url: string | URL | Request, init?: RequestInit) =>
      w.fetchPicture
        ? w.fetchPicture(String(url), init)
        : Promise.reject(new Error('No pictures in this test.'))) as typeof fetch,
    outsideFetch: (url, init) =>
      w.outside
        ? w.outside(url, init)
        : Promise.reject(new Error('No outside server in this test.')),
    directoryFetch: (url: string) =>
      w.directory ? w.directory(url) : Promise.reject(new Error('No directory in this test.')),
    networkBase: ['registry.npmjs.org'],
    serviceDomains: { code: ['code.test'], db: ['*.db.test'] },
    catalog: loadCatalog(),
    billing: devBilling({
      secret: 'billing-test',
      publicUrl: PUBLIC_URL,
      apiUrl: 'http://api.test',
      fetch: (url, init) =>
        Promise.resolve(
          app.request(String(url).replace('http://api.test', ''), init as RequestInit),
        ),
    }),
    licences: fakeLicences(w),
    settingsEnv: {},
    wait: async () => undefined,
    admins: w.admins,
    rateLimits: { auth: 100_000, v1: 100_000, mcp: 100_000 },
    now: () => now.value,
    previewWaitMs: 0,
  };
  const app: ReturnType<typeof createApp> = createApp(deps);
  return { app, deps, pool, world: w, now };
}

function cookieOf(response: Response, name: string): string | null {
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(';');
    const [key, value] = pair!.split('=');
    if (key === name) return value ?? null;
  }
  return null;
}

/** Signs in through the development provider, as the browser would; returns the session cookie. */
export async function signIn(t: TestApp, login: string): Promise<string> {
  const start = await t.app.request(`/auth/sign-in/dev?login=${login}`);
  const state = cookieOf(start, 'pono_oauth_state');
  const location = new URL(start.headers.get('location')!);
  const back = await t.app.request(`${location.pathname}${location.search}`, {
    headers: { cookie: `pono_oauth_state=${state}` },
  });
  if (back.status !== 302) throw new Error(`Sign-in failed: ${back.status} ${await back.text()}`);
  return `pono_session=${cookieOf(back, 'pono_session')}`;
}

/** What the tests read of an answer: any shape, checked by the assertions. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export interface TestResponse extends Response {
  json(): Promise<Json>;
}

/** A JSON request with the session cookie. */
export function call(
  t: TestApp,
  cookie: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<TestResponse> {
  return Promise.resolve(
    t.app.request(path, {
      method: init.method ?? 'GET',
      headers: {
        cookie,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    }),
  );
}
