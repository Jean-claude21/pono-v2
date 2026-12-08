import type { Actor } from '../../platform/context.js';
import { withOrganization, type Pool } from '../../platform/db.js';
import type { Connectable, ConnectionKind } from '../connections/index.js';

/**
 * What a person must have connected for what they ask (D-029): the agent reads it before an action,
 * and tells a beginner, in plain words, which service to connect, with the link.
 */
export const GOALS = [
  'code',
  'preview',
  'publish',
  'database',
  'visits',
  'emails',
  'payments',
] as const;
export type Goal = (typeof GOALS)[number];

const NEEDS: Record<Goal, ConnectionKind[]> = {
  code: ['code_host'],
  preview: ['code_host'],
  publish: ['code_host', 'hosting'],
  database: ['code_host', 'database'],
  visits: ['code_host', 'analytics'],
  emails: ['code_host'],
  payments: ['code_host'],
};

/**
 * Needs met by a key the project keeps (034), not by a connection: an email service for a contact
 * form, a payment provider for a shop. The agent asks for it with request_variable; the person sets
 * the value in the console, never in the chat. The names are the ones the starters and skills read.
 */
export const VARIABLE_NEEDS: Partial<Record<Goal, { names: string[]; why: string }>> = {
  emails: {
    names: [
      'RESEND_API_KEY',
      'BREVO_API_KEY',
      'POSTMARK_SERVER_TOKEN',
      'SENDGRID_API_KEY',
      'SMTP_URL',
    ],
    why: 'To send emails (the contact form, confirmations), the project needs the key of an email service.',
  },
  payments: {
    names: ['MONEROO_SECRET_KEY', 'STRIPE_SECRET_KEY', 'PAYSTACK_SECRET_KEY', 'CINETPAY_API_KEY'],
    why: 'To take payments, the project needs the key of a payment provider.',
  },
};

/** The goals a template's needs stand for (catalog: hosting, database, analytics, payments, emails). */
export const GOAL_OF_NEED: Record<string, Goal> = {
  hosting: 'publish',
  database: 'database',
  analytics: 'visits',
  payments: 'payments',
  emails: 'emails',
};

/** Why each kind is needed, said to the person by the agent. */
const WHY: Record<ConnectionKind, string> = {
  code_host:
    'Your code lives on GitHub: Pono reads it, gives it a server and saves the work there.',
  hosting: 'To put the site on the internet, Pono needs the account that will host it.',
  database: 'To keep data (accounts, orders, messages), the project needs a database account.',
  analytics: 'To count visits, Pono needs a visits account.',
  errors:
    'To see the errors of the sites in production, Pono needs the error tracking account (GlitchTip or Sentry).',
  tasks: 'To keep the project’s tasks in your tracker, Pono needs its account.',
  mail: 'To send the project’s emails, Pono needs the mail account; it makes a sending key per project.',
  sales: 'To read the week’s sales, Pono needs the payment account (Stripe or Chariow), read only.',
};

/** What a refusal means, when it is a missing connection: the kind to connect. */
export const MISSING_BY_CODE: Record<string, ConnectionKind> = {
  'connection.code_host_missing': 'code_host',
  'release.no_hosting': 'hosting',
};

export const connectUrl = (publicUrl: string, target: string) =>
  `${publicUrl}/connections?connect=${encodeURIComponent(target)}`;

export interface Missing {
  kind: ConnectionKind | 'variable';
  why: string;
  connectUrl: string;
  options: { provider: string; signIn: boolean; connectUrl: string }[];
  /** For a key the project keeps: the names that satisfy it; ask with request_variable. */
  variable?: { anyOf: string[]; askWith: 'request_variable' };
}

export async function whatIsMissing(
  deps: { pool: Pool; connectable: Connectable[]; publicUrl: string },
  actor: Actor,
  goal: Goal,
  projectId?: string,
): Promise<{
  goal: Goal;
  ready: boolean;
  connected: { kind: ConnectionKind; provider: string; account: string }[];
  missing: Missing[];
  say: string;
}> {
  const rows = await withOrganization(
    deps.pool,
    actor.organizationId,
    async (client) =>
      (
        await client.query<{ kind: ConnectionKind; provider: string; account: string }>(
          `SELECT kind, provider, account FROM connections WHERE status = 'active' ORDER BY created_at`,
        )
      ).rows,
  );
  const have = new Set(rows.map((r) => r.kind));
  const keyed = VARIABLE_NEEDS[goal];
  const keys =
    keyed && projectId
      ? await withOrganization(deps.pool, actor.organizationId, (client) =>
          client
            .query<{ name: string }>(
              'SELECT name FROM project_variables WHERE project_id = $1 AND sealed_value IS NOT NULL',
              [projectId],
            )
            .then((r) => new Set(r.rows.map((x) => x.name))),
        )
      : null;
  const missingKey: Missing[] =
    keyed && keys && !keyed.names.some((n) => keys.has(n))
      ? [
          {
            kind: 'variable',
            why: keyed.why,
            connectUrl: `${deps.publicUrl}/projects/${projectId}`,
            options: [],
            variable: { anyOf: keyed.names, askWith: 'request_variable' },
          },
        ]
      : [];
  const missing: Missing[] = [
    ...NEEDS[goal]
      .filter((kind) => !have.has(kind))
      .map((kind): Missing => ({
        kind,
        why: WHY[kind],
        connectUrl: connectUrl(deps.publicUrl, kind),
        options: deps.connectable
          .filter((p) => p.kind === kind)
          .map((p) => ({
            provider: p.id,
            signIn: kind === 'code_host' || Boolean(p.oauth),
            connectUrl: connectUrl(deps.publicUrl, p.id),
          })),
      })),
    ...missingKey,
  ];
  const first = missing[0];
  return {
    goal,
    ready: missing.length === 0,
    connected: rows,
    missing,
    say: !first
      ? 'Everything needed is connected.'
      : first.kind === 'variable'
        ? `Before that: ${first.why} Ask the person for it with request_variable (for example ${first.variable!.anyOf[0]}): they set the value in the console, never in the chat. Until then, say plainly that this part will not work yet.`
        : `Before that, one thing to connect: ${missing.map((m) => m.why).join(' ')} Open ${first.connectUrl}, connect it, then tell me and I continue.`,
  };
}
