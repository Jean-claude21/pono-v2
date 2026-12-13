import { Hono } from 'hono';
import { adminRoutes } from './features/admin/index.js';
import { measureRoutes } from './features/measures/index.js';
import { analyticsRoutes, type SiteAnalytics } from './features/analytics/index.js';
import { billingWebhook, planRoutes, type BillingProvider } from './features/billing/index.js';
import type { LicenceProvider } from './features/billing/licences.js';
import { offerRoutes } from './features/offers/index.js';
import { agentRoutes, mcpHandler } from './features/agents/index.js';
import { oauthMetadata, oauthRoutes } from './features/agents/oauth.js';
import { variableRoutes } from './features/variables/index.js';
import { devRoutes, openSharedLink } from './features/devloop/index.js';
import { codeHook } from './features/devloop/webhook.js';
import { rateLimit } from './platform/rate-limit.js';
import { catalogRoutes, type Catalog } from './features/catalog/index.js';
import { connectionRoutes, type Connectable } from './features/connections/index.js';
import { healthRoutes } from './features/health/index.js';
import {
  authRoutes,
  meRoutes,
  requireSession,
  type IdentityProvider,
} from './features/identity/index.js';
import { launchRoutes } from './features/launch/index.js';
import {
  manifestRoutes,
  schemaRoutes,
  syncManifest,
  type ManifestDeps,
} from './features/manifest/index.js';
import { projectRoutes, type WorkshopAdapters } from './features/projects/index.js';
import { releaseRoutes } from './features/releases/index.js';
import { handoverRoutes } from './features/handover/index.js';
import { todoRoutes } from './features/todo/index.js';
import { capabilityRoutes } from './features/capabilities/index.js';
import { signalRoutes } from './features/signals/index.js';
import { taskRoutes } from './features/tasks/index.js';
import { nightRoutes } from './features/night/index.js';
import { windowRoutes } from './features/windows/index.js';
import { jobHook, jobRoutes } from './features/jobs/index.js';
import { minutesRoutes } from './features/minutes/index.js';
import { journalRoutes } from './features/journal/index.js';
import { deskRoutes } from './features/desk/index.js';
import { planningRoutes } from './features/planning/index.js';
import { toolRoutes } from './features/tools/index.js';
import { gatewayRoutes } from './features/gateway/index.js';
import { keyRoutes, type KeyMinter } from './features/keys/index.js';
import { taskSourceRoutes } from './features/tasks/source.js';
import { loopRoutes } from './features/loops/index.js';
import { goalRoutes } from './features/goals/index.js';
import { briefRoutes } from './features/briefs/index.js';
import { briefLoopRoutes } from './features/briefs/loops.js';
import { planBuildRoutes } from './features/plan-build/index.js';
import { calendarFeed, roadmapRoutes } from './features/roadmap/index.js';
import { businessRoutes, type SalesReader } from './features/business/index.js';
import { incidentRoutes } from './features/incidents/index.js';
import { policyRoutes } from './features/policy/index.js';
import { errorsHook, errorsRoutes, type ErrorTracker } from './features/errors/index.js';
import { serverRoutes, serversUsage, type ProjectServerHost } from './features/servers/index.js';
import { usageRoutes, type InternalUsage, type UsageSource } from './features/usage/index.js';
import type { AppEnv } from './platform/context.js';
import { ping, type Pool } from './platform/db.js';
import { AppError, errorBody, fromProviderError } from './platform/errors.js';
import { ProviderError } from './platform/http.js';
import { reportError } from './platform/monitor.js';
import type { Sealer } from './platform/secrets.js';

export interface AppDeps {
  pool: Pool;
  sealer: Sealer;
  publicUrl: string;
  secureCookies: boolean;
  identity: IdentityProvider[];
  connectable: Connectable[];
  adapters: WorkshopAdapters;
  usageSources: UsageSource[];
  internalUsage?: InternalUsage[];
  serverHost: ProjectServerHost;
  serverBudgetMicros: number;
  serverIdleSeconds: number;
  /** A limited server network (D-031): what every server reaches, and each service's domains. */
  networkBase?: string[];
  serviceDomains?: Record<string, readonly string[]>;
  catalog: Catalog;
  billing: BillingProvider;
  /** Plans sold as licence keys (D-041), and the environment's values of the operator's settings. */
  licences?: LicenceProvider;
  settingsEnv?: Partial<Record<string, string>>;
  /** Waits between reads of a licence not listed yet (tests: none). */
  wait?: (ms: number) => Promise<void>;
  /** Where projects' visits are counted (D-017): Umami, PostHog. */
  analytics?: SiteAnalytics[];
  /** Where the person's sales are read (084): Stripe, Chariow. */
  sales?: SalesReader[];
  /** The person's error trackers (054): GlitchTip, Sentry. */
  errorTrackers?: ErrorTracker[];
  admins: string[];
  serverAccount?: () => Promise<{ balanceMicros: number; activeLimit: number } | null>;
  walletTopUp?: (amountUsd: number) => Promise<string>;
  /** Signs the code host's push events (D-020). */
  webhookSecret?: string;
  /** How Pono reaches the person's own MCP servers (078); tests: an in-memory server. */
  /** Services that make one key per project (079). */
  keyMinters?: KeyMinter[];
  outsideFetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
  /** How Pono calls the tools declared as files (124). */
  toolFetch?: typeof fetch;
  /** 118: the public skills directory (a fake one in tests). */
  directoryFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** 093: reads the pictures a hosting takes of sites; the global fetch by default. */
  fetchPicture?: typeof fetch;
  /** Requests per minute and per caller; tests raise them. */
  rateLimits?: { auth: number; v1: number; mcp: number };
  /** How long a proposal waits for its preview (ms); tests: none. */
  previewWaitMs?: number;
  now: () => Date;
}

/** The API: every route, and errors in one shape with a stable code (FR-008). */
export function createApp(appDeps: AppDeps): Hono<AppEnv> {
  const deps: AppDeps & ManifestDeps & { analytics: SiteAnalytics[] } = {
    ...appDeps,
    analytics: appDeps.analytics ?? [],
    afterImport: async (actor, projectId, options) => {
      await syncManifest(deps, actor, projectId, options);
    },
  };
  const app = new Hono<AppEnv>();
  const limits = appDeps.rateLimits ?? { auth: 30, v1: 600, mcp: 240 };
  app.use('/auth/*', rateLimit({ name: 'auth', windowMs: 60_000, max: limits.auth }));
  app.use('/oauth/*', rateLimit({ name: 'oauth', windowMs: 60_000, max: limits.auth }));
  app.use('/v1/*', rateLimit({ name: 'v1', windowMs: 60_000, max: limits.v1 }));
  app.use('/mcp', rateLimit({ name: 'mcp', windowMs: 60_000, max: limits.mcp }));
  app.use('/s/*', rateLimit({ name: 'share', windowMs: 60_000, max: limits.auth }));
  app.route('/.well-known', oauthMetadata(deps));
  app.route('/oauth', oauthRoutes(deps));
  app.route('/health', healthRoutes({ databaseUp: () => ping(deps.pool) }));
  app.route('/auth', authRoutes(deps));
  // Read signed out, before the session check of /v1: the landing shows the plans as sold.
  app.route('/v1/offers', offerRoutes(deps));
  app.route('/v1/schema', schemaRoutes());

  const v1 = new Hono<AppEnv>();
  v1.use('*', requireSession(deps));
  v1.route('/me', meRoutes(deps));
  v1.route('/connections', connectionRoutes(deps));
  v1.route('/', projectRoutes(deps));
  v1.route('/', manifestRoutes(deps));
  v1.route('/', analyticsRoutes(deps));
  v1.route('/', variableRoutes(deps));
  v1.route('/', devRoutes(deps));
  v1.route(
    '/',
    usageRoutes({ ...deps, internalUsage: [...(deps.internalUsage ?? []), serversUsage()] }),
  );
  v1.route('/', serverRoutes(deps));
  v1.route('/', releaseRoutes(deps));
  v1.route('/', handoverRoutes(deps));
  v1.route('/', todoRoutes(deps));
  v1.route('/', capabilityRoutes(deps));
  v1.route('/', signalRoutes(deps));
  v1.route('/', taskRoutes(deps));
  v1.route('/', nightRoutes(deps));
  v1.route('/', windowRoutes(deps));
  v1.route('/', jobRoutes(deps));
  v1.route('/', minutesRoutes(deps));
  v1.route('/', journalRoutes(deps));
  v1.route('/', deskRoutes(deps));
  v1.route('/', planningRoutes(deps));
  v1.route('/', toolRoutes(deps));
  v1.route('/', gatewayRoutes(deps));
  v1.route('/', keyRoutes(deps));
  v1.route('/', taskSourceRoutes(deps));
  v1.route('/', measureRoutes(deps));
  v1.route('/', loopRoutes(deps));
  v1.route('/', goalRoutes(deps));
  v1.route('/', briefRoutes(deps));
  v1.route('/', briefLoopRoutes(deps));
  v1.route('/', planBuildRoutes(deps));
  v1.route('/', roadmapRoutes(deps));
  v1.route('/', businessRoutes(deps));
  v1.route('/', incidentRoutes(deps));
  v1.route('/', policyRoutes(deps));
  v1.route('/', errorsRoutes(deps));
  v1.route('/catalog', catalogRoutes(deps));
  v1.route('/launch', launchRoutes(deps));
  v1.route('/agents', agentRoutes(deps));
  v1.route('/plan', planRoutes(deps));
  v1.route('/admin', adminRoutes(deps));
  app.route('/v1', v1);
  app.all('/mcp', mcpHandler(deps));
  app.route('/billing', billingWebhook(deps));
  app.route('/hooks', codeHook(deps));
  app.route('/hooks', jobHook(deps));
  app.route('/hooks', errorsHook(deps));
  // 134: the roadmap's calendar, read by the person's calendar app with the address's secret.
  app.route('/cal', calendarFeed(deps));
  // A shared preview at Pono's address (035): opened without an account, until its end.
  app.get('/s/:token', async (c) => c.redirect(await openSharedLink(deps, c.req.param('token'))));

  app.notFound((c) => c.json(errorBody('route.not_found', 'No such route.'), 404));
  app.onError((error, c) => {
    // A link opened in a browser while signed out (a private preview, D-031): to the sign-in page.
    if (
      error instanceof AppError &&
      error.status === 401 &&
      c.req.method === 'GET' &&
      (c.req.header('accept') ?? '').includes('text/html')
    )
      return c.redirect('/');
    if (error instanceof AppError)
      return c.json(errorBody(error.code, error.message, error.detail), error.status);
    // A provider's refusal: said with the service and what to do, never as « internal ».
    if (error instanceof ProviderError) {
      const answer = fromProviderError(error);
      return c.json(errorBody(answer.code, answer.message, answer.detail), answer.status);
    }
    // An error nobody expected: logged, and sent to the tracker with the route, never the request.
    reportError(error, {
      where: 'api',
      extra: { method: c.req.method, route: c.req.routePath },
    });
    return c.json(errorBody('internal', 'Something went wrong.'), 500);
  });
  return app;
}
