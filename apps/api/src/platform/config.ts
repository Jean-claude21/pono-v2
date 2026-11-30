import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PONO_DATABASE_URL: z.url(),
  PONO_DATABASE_OWNER_URL: z.url().optional(),
  PONO_API_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /** 32 random bytes in base64: seals what Pono keeps (D-007). */
  PONO_SECRETS_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, '32 bytes, in base64'),
  /** The console's address: the only origin a browser sees. */
  PONO_PUBLIC_URL: z.url().default('http://localhost:3000'),
  /** Where unexpected errors go (D-046); without it they stay in the log only. */
  PONO_SENTRY_DSN: z.url().optional(),
  PONO_GITHUB_CLIENT_ID: z.string().min(1).optional(),
  PONO_GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  /** `1` wires the development sign-in; refused in production (FR-001). */
  PONO_DEV_SIGN_IN: z.enum(['0', '1']).default('0'),
  /** Pono's own Agent37 workspace key: project servers run there (D-003). */
  AGENT37_API_KEY: z.string().min(1).optional(),
  /** A server's spending cap for a month, in USD. */
  PONO_SERVER_BUDGET_USD: z.coerce.number().min(0).default(5),
  /** Idle minutes before a server sleeps. */
  /** Moneroo (D-023): one-off payments, preferred over Stripe when both are set. */
  /** Pono's server template at Agent37 (D-034); the provider's own when absent. */
  /** Pono's nightly backups (040): a private repository and a token limited to its contents. */
  PONO_BACKUP_GITHUB_TOKEN: z.string().min(1).optional(),
  PONO_BACKUP_REPO: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .optional(),
  PONO_SERVER_TEMPLATE: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}$/)
    .optional(),
  MONEROO_SECRET_KEY: z.string().min(1).optional(),
  // Plans sold as licence keys (D-041); the admin console can set them instead.
  CHARIOW_API_KEY: z.string().min(1).optional(),
  CHARIOW_PULSE_SECRET: z.string().min(1).optional(),
  CHARIOW_STORE_URL: z.string().url().optional(),
  PONO_SALES_CONTACT_URL: z.string().min(1).optional(),
  MONEROO_WEBHOOK_SECRET: z.string().min(1).optional(),
  PONO_MONEROO_CURRENCY: z.string().length(3).default('USD'),
  /** Pono's OAuth application at Netlify (D-029): a click instead of a key. */
  NETLIFY_OAUTH_CLIENT_ID: z.string().min(1).optional(),
  NETLIFY_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
  STRIPE_SECRET_KEY: z.string().min(1).optional(),
  STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  PONO_STRIPE_PRICE_SOLO: z.string().min(1).optional(),
  PONO_STRIPE_PRICE_PRO: z.string().min(1).optional(),
  /** Logins of the platform's operators, comma-separated. */
  PONO_ADMIN_LOGINS: z.string().default(''),
  /** The API's own address, for development billing. */
  PONO_API_URL: z.url().default('http://localhost:8787'),
  PONO_SERVER_IDLE_MINUTES: z.coerce.number().int().min(5).default(30),
  // Periodic tasks (D-018): on when the owner URL is set, unless turned off.
  PONO_JOBS: z.enum(['0', '1']).default('1'),
  RESEND_API_KEY: z.string().min(1).optional(),
  PONO_WEBHOOK_SECRET: z.string().min(16).optional(),
  PONO_ALERTS_FROM: z.string().min(3).optional(),
});

export type Config = z.infer<typeof schema>;

/** A configuration that cannot start the API: names the variables, never their values. */
export class ConfigError extends Error {
  constructor(readonly variables: string[]) {
    super(`Invalid or missing configuration: ${variables.join(', ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // An empty variable is an absent one: `KEY=` in an env file must not break the start.
  const present = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const variables = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new ConfigError(variables);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.PONO_DEV_SIGN_IN === '1') {
    throw new ConfigError(['PONO_DEV_SIGN_IN']);
  }
  return parsed.data;
}
