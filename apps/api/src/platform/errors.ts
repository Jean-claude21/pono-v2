import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** An error the API returns as is: a stable code, translated by the console. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly status: ContentfulStatusCode,
    message: string,
    /** What the person needs to decide, never a secret (e.g. the servers that hold the limit). */
    readonly detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** What a provider's refusal asks of the person: the console and the agents say it in plain words. */
export type ProviderHint =
  'permission' | 'not_found' | 'conflict' | 'rate_limited' | 'unavailable' | 'unreachable';

export function providerHint(status: number | null): ProviderHint {
  if (status === null) return 'unreachable';
  if (status === 401 || status === 403) return 'permission';
  if (status === 404) return 'not_found';
  if (status === 409 || status === 422) return 'conflict';
  if (status === 429) return 'rate_limited';
  return 'unavailable';
}

const HINT_SAY: Record<ProviderHint, string> = {
  permission:
    'The connection to this service lacks a right this action needs: reconnect it, or grant the permission it asks for, in Connected services.',
  not_found:
    'The service no longer finds what Pono asked for (it may have been deleted or renamed).',
  conflict: 'The service refused because its state changed meanwhile: read it again, then retry.',
  rate_limited: 'The service asks to slow down: retry in a minute.',
  unavailable: 'The service had a problem on its side: retry in a few minutes.',
  unreachable: 'The service did not answer in time: retry in a few minutes.',
};

/**
 * A provider's refusal as an answer the person can act on (never « internal », never « Answered
 * 403 »): which service, what it means, what to do. The provider id is the adapter's opaque id.
 */
export function fromProviderError(error: { provider: string; status: number | null }): AppError {
  const hint = providerHint(error.status);
  return new AppError(
    `provider.${hint}`,
    502,
    `${error.provider} refused (${error.status ?? 'no answer'}). ${HINT_SAY[hint]}`,
    { provider: error.provider, status: error.status, hint, say: HINT_SAY[hint] },
  );
}

export interface ErrorBody {
  error: { code: string; message: string; detail?: Record<string, unknown> };
}

export function errorBody(
  code: string,
  message: string,
  detail?: Record<string, unknown>,
): ErrorBody {
  return { error: { code, message, ...(detail ? { detail } : {}) } };
}
