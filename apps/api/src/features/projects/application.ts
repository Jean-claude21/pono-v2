import type { Actor } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { ProviderError } from '../../platform/http.js';
import type { Sealer } from '../../platform/secrets.js';
import { capabilitiesOf } from '../capabilities/index.js';
import { activeCredentials } from '../connections/index.js';
import { raiseSignal, resolveSignal } from '../signals/index.js';
import { record } from '../journal/index.js';
import { sendToHosting } from '../variables/provide.js';
import { reportError } from '../../platform/monitor.js';
import { projectState, type LinkStatus } from './domain/state.js';
import type { CodeHost, Deployment, HostedSite, Repository, WorkshopAdapters } from './ports.js';

export interface ProjectsDeps {
  pool: Pool;
  sealer: Sealer;
  adapters: WorkshopAdapters;
  /** 093: how Pono reads a hosting's pictures; the global fetch by default (tests give theirs). */
  fetchPicture?: typeof fetch;
  now: () => Date;
  /** How long a proposal asked by a person or an agent waits for its preview (ms); 45 s by default. */
  previewWaitMs?: number;
  /** Called once a project is imported: the manifest is read, or proposed (D-014). */
  afterImport?: (actor: Actor, projectId: string, options: { propose: boolean }) => Promise<void>;
  /** 104: a task that waits for the person is told at once, by email, outside the quiet hours. */
  notifier?: { send(input: { to: string[]; subject: string; text: string }): Promise<void> };
  /** The console's address, for the links in that email. */
  publicUrl?: string;
}

type Found = 'found' | 'missing' | 'unknown';

interface Credentials {
  byProvider: Map<string, string>;
}

/** Reads the opened credentials in a short transaction: providers are called outside of it. */
async function credentials(deps: ProjectsDeps, organizationId: string): Promise<Credentials> {
  const rows = await withOrganization(deps.pool, organizationId, (client) =>
    activeCredentials(client, deps.sealer),
  );
  return { byProvider: new Map(rows.map((r) => [r.provider, r.credential])) };
}

function connected<T extends { id: string }>(
  adapters: T[],
  creds: Credentials,
): { adapter: T; credential: string }[] {
  return adapters.flatMap((adapter) => {
    const credential = creds.byProvider.get(adapter.id);
    return credential ? [{ adapter, credential }] : [];
  });
}

function codeHostOf(
  deps: ProjectsDeps,
  creds: Credentials,
): { adapter: CodeHost; credential: string } {
  const host = connected(deps.adapters.codeHosts, creds)[0];
  if (!host)
    throw new AppError('connection.code_host_missing', 409, 'Connect your code host first.');
  return host;
}

/** The repositories a person can import. */
export async function listRepositories(deps: ProjectsDeps, actor: Actor): Promise<Repository[]> {
  const host = codeHostOf(deps, await credentials(deps, actor.organizationId));
  return host.adapter.listRepositories(host.credential);
}

/** What Pono understood of a repository before it is imported (085). */
export interface UnderstoodRepository extends Repository {
  hosting: { provider: string; url: string | null } | null;
  /** Whether its address answers now; null when there is no address to try. */
  live: LinkStatus | null;
  /** The project it already is, when imported. */
  projectId: string | null;
}

/** How many repositories, the most recently pushed, Pono looks at closely (one call per host). */
export const SURVEYED = 20;

/**
 * The repositories with what Pono understood (085): the language the code host measured, the
 * hosting that builds it among the connected ones, and whether its address answers. Only the most
 * recently pushed are looked at closely; the others are listed as they are. Nothing is stored.
 */
export async function surveyRepositories(
  deps: ProjectsDeps,
  actor: Actor,
): Promise<{
  repositories: UnderstoodRepository[];
  access: { install: string | null; manage: { account: string; url: string }[] } | null;
}> {
  const creds = await credentials(deps, actor.organizationId);
  const host = codeHostOf(deps, creds);
  const [list, access, imported] = await Promise.all([
    host.adapter.listRepositories(host.credential),
    host.adapter.repositoryAccess?.(host.credential).catch(() => null) ?? null,
    withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query<{ id: string; repository: string }>('SELECT id, repository FROM projects'),
    ),
  ]);
  const projectOf = new Map(imported.rows.map((r) => [r.repository.toLowerCase(), r.id]));
  const hostings = connected(deps.adapters.hostings, creds);
  const repositories = await Promise.all(
    list.map(async (r, i): Promise<UnderstoodRepository> => {
      const base = { ...r, projectId: projectOf.get(r.fullName.toLowerCase()) ?? null };
      if (i >= SURVEYED) return { ...base, hosting: null, live: null };
      let hosting: UnderstoodRepository['hosting'] = null;
      for (const { adapter, credential } of hostings) {
        const site = await adapter.findSite(credential, r).catch(() => null);
        if (site) {
          hosting = { provider: adapter.id, url: site.productionUrl };
          break;
        }
      }
      const url = hosting?.url ?? r.homepage ?? null;
      const live = url ? await deps.adapters.links.check(url).catch(() => null) : null;
      return { ...base, hosting, live };
    }),
  );
  return { repositories, access };
}

/** Imports a repository: hosting, database, address and deployments found, never typed (US3). */
export async function importProject(
  deps: ProjectsDeps,
  actor: Actor,
  fullName: string,
  from: { origin: 'template' | 'adopted'; template?: string; proposeManifest?: boolean } = {
    origin: 'adopted',
  },
): Promise<string> {
  const creds = await credentials(deps, actor.organizationId);
  const host = codeHostOf(deps, creds);
  const repository = await host.adapter.repository(host.credential, fullName);
  if (!repository) throw new AppError('project.repository_not_found', 404, 'No such repository.');

  const existing = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client.query('SELECT 1 FROM projects WHERE repository = $1', [repository.fullName]),
  );
  if (existing.rowCount)
    throw new AppError('project.already_imported', 409, 'Already in the workshop.');

  let hosting: { provider: string; site: HostedSite } | null = null;
  let hostingStatus: Found = 'missing';
  const sites: { provider: string; site: HostedSite }[] = [];
  for (const { adapter, credential } of connected(deps.adapters.hostings, creds)) {
    try {
      const site = await adapter.findSite(credential, repository);
      if (site) sites.push({ provider: adapter.id, site });
    } catch {
      hostingStatus = 'unknown';
    }
  }
  if (sites.length) {
    // Two sites of one repository: the one that builds the default branch, else the latest one.
    sites.sort((a, b) => {
      const branch = (s: HostedSite) => (s.productionBranch === repository.defaultBranch ? 1 : 0);
      return (
        branch(b.site) - branch(a.site) ||
        (b.site.updatedAt?.getTime() ?? 0) - (a.site.updatedAt?.getTime() ?? 0)
      );
    });
    hosting = sites[0]!;
    hostingStatus = 'found';
  }

  let database: { provider: string; ref: string } | null = null;
  let databaseStatus: Found = 'missing';
  for (const { adapter, credential } of connected(deps.adapters.databases, creds)) {
    try {
      const found = await adapter.findProject(credential, repository.name);
      if (found && !database) {
        database = { provider: adapter.id, ref: found.ref };
        databaseStatus = 'found';
      }
    } catch {
      if (!database) databaseStatus = 'unknown';
    }
  }

  const id = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO projects (organization_id, name, repository, default_branch, hosting_provider, hosting_ref,
         hosting_status, database_provider, database_ref, database_status, production_url, link_status,
         last_commit_at, state, state_reason, origin, template)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'unknown', $12, 'healthy', 'nominal', $13, $14)
       RETURNING id`,
      [
        actor.organizationId,
        repository.name,
        repository.fullName,
        repository.defaultBranch,
        hosting?.provider ?? null,
        hosting?.site.ref ?? null,
        hostingStatus,
        database?.provider ?? null,
        database?.ref ?? null,
        databaseStatus,
        hosting?.site.productionUrl ?? null,
        repository.pushedAt,
        from.origin,
        from.template ?? null,
      ],
    );
    const projectId = rows[0]!.id;
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'project.imported',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { repository: repository.fullName, hosting: hostingStatus, database: databaseStatus },
    });
    return projectId;
  });
  await refreshProject(deps, actor, id);
  // The manifest never blocks an import: a failure leaves it to be read again later.
  await deps
    .afterImport?.(actor, id, { propose: from.proposeManifest ?? true })
    .catch(() => undefined);
  return id;
}

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
  hosting_provider: string | null;
  hosting_ref: string | null;
  production_url: string | null;
  last_commit_at: Date | null;
  state: string;
  state_reason: string | null;
  link_status: string;
}

/** Reads the project again at its providers, then writes its state (US4). */
export async function refreshProject(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
): Promise<void> {
  const project = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<ProjectRow>(
      'SELECT id, name, repository, hosting_provider, hosting_ref, production_url, last_commit_at, state, state_reason, link_status FROM projects WHERE id = $1',
      [projectId],
    );
    return rows[0];
  });
  if (!project) throw new AppError('project.not_found', 404, 'No such project.');
  const creds = await credentials(deps, actor.organizationId);

  let lastCommitAt = project.last_commit_at;
  const host = connected(deps.adapters.codeHosts, creds)[0];
  if (host) {
    const repository = await host.adapter
      .repository(host.credential, project.repository)
      .catch(() => null);
    if (repository?.pushedAt) lastCommitAt = repository.pushedAt;
  }

  let productionUrl = project.production_url;
  let pictureUrl: string | null = null;
  let deployments: Deployment[] = [];
  let connectionExpired = false;
  const hosting = deps.adapters.hostings.find((h) => h.id === project.hosting_provider);
  if (hosting && project.hosting_ref) {
    const credential = creds.byProvider.get(hosting.id);
    if (!credential) connectionExpired = true;
    else {
      const site = await hosting.site(credential, project.hosting_ref).catch(() => null);
      if (site?.productionUrl) productionUrl = site.productionUrl;
      pictureUrl = site?.pictureUrl?.startsWith('https://') ? site.pictureUrl : null;
      deployments = await hosting.deployments(credential, project.hosting_ref).catch(() => []);
    }
  }

  // A launched project whose production waits for its first release (034) is not « down »: its
  // site exists but was never built. Only then; any other unanswered address is down.
  const neverBuilt =
    !!hosting &&
    !!project.hosting_ref &&
    !connectionExpired &&
    !deployments.some((d) => d.environment === 'production') &&
    (await withOrganization(deps.pool, actor.organizationId, (client) =>
      client
        .query<{ waiting: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM journal WHERE project_id = $1 AND action = 'project.launched')
             AND NOT EXISTS (SELECT 1 FROM releases WHERE project_id = $1 AND status = 'merged') AS waiting`,
          [projectId],
        )
        .then((r) => r.rows[0]!.waiting),
    ));
  const link: LinkStatus = !productionUrl
    ? 'missing'
    : neverBuilt
      ? 'unknown'
      : await deps.adapters.links.check(productionUrl);
  const latestProduction =
    deployments
      .filter((d) => d.environment === 'production')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
  const { state, reason } = projectState({
    link,
    latestProduction,
    lastCommitAt,
    connectionExpired,
    now: deps.now(),
  });

  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      `UPDATE projects SET production_url = $2, link_status = $3, last_commit_at = $4, state = $5,
         state_reason = $6, picture_url = COALESCE($7, picture_url), refreshed_at = now() WHERE id = $1`,
      [projectId, productionUrl, link, lastCommitAt, state, reason, pictureUrl],
    );
    await saveDeployments(client, actor.organizationId, projectId, deployments);
    await watchProduction(client, actor.organizationId, project, { link, latestProduction });
    // The periodic reading journals only what changed: a person's own refresh always shows.
    const changed =
      state !== project.state || reason !== project.state_reason || link !== project.link_status;
    if (actor.channel === 'system' && !changed) return;
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'project.refreshed',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { state, reason, link },
    });
  });
}

/**
 * Watching after a release (059, D-069): what the hourly reading saw becomes a signal, where the
 * person lets their hosting signal. A production that does not answer is urgent; a failed build is
 * a warning (the previous one still serves). Each closes by itself once its cause is gone.
 */
async function watchProduction(
  client: Client,
  organizationId: string,
  project: ProjectRow,
  seen: { link: LinkStatus; latestProduction: Deployment | null },
): Promise<void> {
  const provider = project.hosting_provider;
  const cap = provider
    ? (await capabilitiesOf(client, project.id)).find(
        (c) => c.provider === provider || c.provider.startsWith(`${provider}-`),
      )
    : undefined;
  const watch = cap ? cap.signal : true;
  const source = provider ?? 'pono';
  const down = `uptime:${project.id}`;
  if (watch && seen.link === 'down')
    await raiseSignal(client, {
      organizationId,
      projectId: project.id,
      source,
      kind: 'uptime',
      fingerprint: down,
      title: `${project.name}: production does not answer`,
      level: 'bad',
      detail: { project: project.name },
    });
  else if (!watch || seen.link === 'up') await resolveSignal(client, down);
  const failed = `deploy_failed:${project.id}`;
  const last = seen.latestProduction;
  if (watch && last?.status === 'failed')
    await raiseSignal(client, {
      organizationId,
      projectId: project.id,
      source,
      kind: 'deploy_failed',
      fingerprint: failed,
      title: `${project.name}: the last production build failed`,
      level: 'warn',
      detail: { project: project.name, commit: last.commitSha?.slice(0, 7) ?? null },
    });
  else if (!watch || last?.status === 'succeeded') await resolveSignal(client, failed);
}

async function saveDeployments(
  client: Client,
  organizationId: string,
  projectId: string,
  deployments: Deployment[],
): Promise<void> {
  for (const d of deployments.slice(0, 20)) {
    await client.query(
      `INSERT INTO deployments (organization_id, project_id, environment, external_id, status, url, commit_sha, created_at, picture_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (project_id, external_id) DO UPDATE SET status = excluded.status, url = excluded.url,
         picture_url = COALESCE(excluded.picture_url, deployments.picture_url)`,
      [
        organizationId,
        projectId,
        d.environment,
        d.externalId,
        d.status,
        d.url,
        d.commitSha,
        d.createdAt,
        d.pictureUrl?.startsWith('https://') ? d.pictureUrl : null,
      ],
    );
  }
}

/**
 * Puts a project online (D-037): the site that builds its repository is created at the connected
 * hosting, which reads the repository with a read-only key and builds on every push to the
 * default branch, starting now. Production still changes only by a proposal, under the project's
 * release rule. A project that already has its site is left as it is.
 */
export async function putOnline(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  /** The hosting to create the site at, when several are connected (D-042). */
  provider?: string,
): Promise<{
  created: boolean;
  provider: string;
  productionUrl: string | null;
  /** False while production waits for the first release (a project launched from a template). */
  productionBuilt?: boolean;
}> {
  const project = await withOrganization(deps.pool, actor.organizationId, async (client) => {
    const { rows } = await client.query<{
      repository: string;
      default_branch: string;
      hosting_provider: string | null;
      hosting_ref: string | null;
      production_url: string | null;
    }>(
      'SELECT repository, default_branch, hosting_provider, hosting_ref, production_url FROM projects WHERE id = $1',
      [projectId],
    );
    return rows[0];
  });
  if (!project) throw new AppError('project.not_found', 404, 'No such project.');
  if (project.hosting_provider && project.hosting_ref)
    return {
      created: false,
      provider: project.hosting_provider,
      productionUrl: project.production_url,
    };

  const creds = await credentials(deps, actor.organizationId);
  const code = codeHostOf(deps, creds);
  const hosting = connected(deps.adapters.hostings, creds).find(
    (h) =>
      (!provider || h.adapter.id === provider) &&
      ((h.adapter.newDeployKey && h.adapter.createSite) || h.adapter.createLinkedSite),
  );
  if (!hosting)
    throw new AppError(
      'release.no_hosting',
      409,
      'Connect a hosting that Pono can create a site at (Netlify, Vercel).',
    );
  // A project launched from a template holds the template's demonstration on its production branch
  // until its first release: production is built from that release, never from the demonstration.
  const firstBuildAtRelease = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client
      .query<{ launched: boolean; released: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM journal WHERE project_id = $1 AND action = 'project.launched') AS launched,
                EXISTS (SELECT 1 FROM releases WHERE project_id = $1 AND status = 'merged') AS released`,
        [projectId],
      )
      .then((r) => r.rows[0]!.launched && !r.rows[0]!.released),
  );
  const base = project.repository
    .split('/')[1]!
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-');
  if (hosting.adapter.createLinkedSite) {
    const linked = await hosting.adapter
      .createLinkedSite(hosting.credential, {
        name: base.slice(0, 90),
        repository: project.repository,
        branch: project.default_branch,
        buildProduction: !firstBuildAtRelease,
      })
      .catch((error: unknown) => {
        // The host's own app does not reach this repository yet.
        if (error instanceof ProviderError && (error.status === 400 || error.status === 404))
          throw new AppError(
            'hosting.repository_access',
            409,
            "The hosting's app on the code host does not reach this repository: give it access, then try again.",
            { provider: hosting.adapter.id },
          );
        throw error;
      });
    return {
      ...(await siteCreated(deps, actor, projectId, hosting.adapter.id, linked.site)),
      productionBuilt: !firstBuildAtRelease,
    };
  }
  if (!code.adapter.grantReadKey || !code.adapter.sshUrl)
    throw new AppError('hosting.unsupported', 501, 'This code host cannot lend a deploy key.');

  const h = hosting.adapter;
  const key = await h.newDeployKey!(hosting.credential);
  await code.adapter
    .grantReadKey(code.credential, project.repository, 'Hosting (Pono)', key.publicKey)
    .catch((error: unknown) => {
      if (error instanceof ProviderError && (error.status === 403 || error.status === 404))
        throw new AppError(
          'code_host.permission_missing',
          403,
          'The code host refused to add a deploy key: Pono needs the Administration permission on this repository.',
        );
      throw error;
    });
  let created: Awaited<ReturnType<NonNullable<typeof h.createSite>>> | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt++) {
    const name = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`;
    created = await h.createSite!(hosting.credential, {
      name: name.slice(0, 60),
      gitUrl: code.adapter.sshUrl(project.repository),
      branch: project.default_branch,
      deployKeyId: key.id,
      previewBranches: project.default_branch === 'dev' ? [] : ['dev'],
    }).catch((error: unknown) => {
      // A name taken by someone else at the host: another one, then.
      if (error instanceof ProviderError && error.status === 422) return null;
      throw error;
    });
  }
  if (!created) throw new AppError('hosting.name_taken', 409, 'No free site name was found.');
  if (created.pushHookUrl && code.adapter.addPushHook)
    await code.adapter
      .addPushHook(code.credential, project.repository, created.pushHookUrl)
      .catch(() => undefined);
  // The site is recorded, and receives the variables Pono filled (136), before anything builds.
  const made = await siteCreated(deps, actor, projectId, h.id, created.site);
  if (!firstBuildAtRelease)
    await h.startBuild?.(hosting.credential, created.site.ref).catch(() => undefined);
  // dev may hold work pushed before the site existed: its preview is built now, not at the next push.
  if (project.default_branch !== 'dev')
    await h.buildBranch?.(hosting.credential, created.site.ref, 'dev').catch(() => undefined);

  return { ...made, productionBuilt: !firstBuildAtRelease };
}

async function siteCreated(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  provider: string,
  site: HostedSite,
): Promise<{ created: true; provider: string; productionUrl: string | null }> {
  // Production is protected as soon as it exists (034): the code host requires pono/release on it,
  // so nothing reaches it outside the rule. A plan without protection says so instead.
  const creds = await credentials(deps, actor.organizationId);
  const code = connected(deps.adapters.codeHosts, creds)[0];
  const repo = await withOrganization(deps.pool, actor.organizationId, (client) =>
    client
      .query<{ repository: string; default_branch: string }>(
        'SELECT repository, default_branch FROM projects WHERE id = $1',
        [projectId],
      )
      .then((r) => r.rows[0]),
  );
  const protection =
    code && repo
      ? await code.adapter
          .protect(code.credential, repo.repository, repo.default_branch)
          .catch(() => null)
      : null;
  if (protection)
    await withOrganization(deps.pool, actor.organizationId, (client) =>
      client.query('UPDATE projects SET production_protection = $2 WHERE id = $1', [
        projectId,
        protection,
      ]),
    );
  await withOrganization(deps.pool, actor.organizationId, async (client) => {
    await client.query(
      // The address exists from now on; whether it answers is the next reading's (« unknown » until then).
      `UPDATE projects SET hosting_provider = $2, hosting_ref = $3, hosting_status = 'found',
         production_url = $4, link_status = 'unknown' WHERE id = $1`,
      [projectId, provider, site.ref, site.productionUrl],
    );
    await record(client, {
      organizationId: actor.organizationId,
      projectId,
      action: 'project.site_created',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { provider, url: site.productionUrl },
    });
  });
  // 136: the database address and the secrets Pono made reach the site's environment.
  await sendToHosting(deps, actor, projectId).catch((error: unknown) =>
    reportError(error, {
      where: 'variables:to-hosting',
      organizationId: actor.organizationId,
      extra: { projectId },
    }),
  );
  return { created: true, provider, productionUrl: site.productionUrl };
}
