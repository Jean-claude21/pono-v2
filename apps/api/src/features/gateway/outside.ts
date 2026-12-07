import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  discoverOAuthServerInfo,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AppError } from '../../platform/errors.js';

/**
 * Pono as an MCP client (078): it speaks to the person's own MCP servers with their key or their
 * OAuth tokens, so that the agent and the chats reach the tools without ever holding a key.
 */

export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

/** What Pono keeps, sealed, to speak to one server. */
export type Credential =
  | { kind: 'key'; key: string }
  | { kind: 'none' }
  | {
      kind: 'oauth';
      access: string;
      refresh: string | null;
      expiresAt: number | null;
      issuer: string;
      client: { client_id: string; client_secret?: string };
    };

export interface OutsideTool {
  name: string;
  description: string;
  /** Read-only tools are allowed with the right « read »; the others need « propose » or « act ». */
  readOnly: boolean;
  inputSchema: unknown;
}

function headersOf(credential: Credential): Record<string, string> {
  if (credential.kind === 'key') return { authorization: `Bearer ${credential.key}` };
  if (credential.kind === 'oauth') return { authorization: `Bearer ${credential.access}` };
  return {};
}

async function connect(url: string, credential: Credential, fetchFn: FetchLike): Promise<Client> {
  const client = new Client({ name: 'pono', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: headersOf(credential) },
    fetch: fetchFn,
  });
  try {
    await client.connect(transport);
  } catch (e) {
    const status = (e as { code?: number }).code;
    if (status === 401 || /401|unauthori[sz]ed/i.test(String((e as Error).message)))
      throw new AppError('outside.unauthorized', 401, 'The server refused the key.');
    throw new AppError('outside.unreachable', 502, 'The server did not answer as an MCP server.');
  }
  return client;
}

export async function listOutsideTools(
  url: string,
  credential: Credential,
  fetchFn: FetchLike,
): Promise<OutsideTool[]> {
  const client = await connect(url, credential, fetchFn);
  try {
    const { tools } = await client.listTools();
    return tools.map((t) => ({
      name: t.name,
      description: (t.description ?? '').slice(0, 1000),
      readOnly: t.annotations?.readOnlyHint === true,
      inputSchema: t.inputSchema,
    }));
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function callOutsideTool(
  url: string,
  credential: Credential,
  fetchFn: FetchLike,
  tool: string,
  args: Record<string, unknown>,
): Promise<{ content: unknown; isError: boolean }> {
  const client = await connect(url, credential, fetchFn);
  try {
    const r = (await client.callTool({ name: tool, arguments: args })) as {
      content?: unknown;
      structuredContent?: unknown;
      isError?: boolean;
    };
    return { content: r.structuredContent ?? r.content ?? null, isError: r.isError === true };
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Starts OAuth with dynamic client registration; null when the server offers no OAuth. */
export async function startOutsideOAuth(
  url: string,
  redirectUrl: string,
  state: string,
  fetchFn: FetchLike,
): Promise<{
  authorizationUrl: string;
  pending: {
    issuer: string;
    client: { client_id: string; client_secret?: string };
    verifier: string;
  };
} | null> {
  let info;
  try {
    info = await discoverOAuthServerInfo(url, { fetchFn });
  } catch {
    return null;
  }
  const metadata = info.authorizationServerMetadata;
  if (!metadata?.registration_endpoint) return null;
  const client = await registerClient(info.authorizationServerUrl, {
    metadata,
    clientMetadata: {
      client_name: 'Pono',
      redirect_uris: [redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    fetchFn,
  });
  const { authorizationUrl, codeVerifier } = await startAuthorization(info.authorizationServerUrl, {
    metadata,
    clientInformation: client,
    redirectUrl,
    state,
    resource: new URL(url),
  });
  return {
    authorizationUrl: authorizationUrl.toString(),
    pending: {
      issuer: info.authorizationServerUrl,
      client: {
        client_id: client.client_id,
        ...(client.client_secret ? { client_secret: client.client_secret } : {}),
      },
      verifier: codeVerifier,
    },
  };
}

export async function finishOutsideOAuth(
  url: string,
  pending: {
    issuer: string;
    client: { client_id: string; client_secret?: string };
    verifier: string;
  },
  code: string,
  redirectUrl: string,
  now: Date,
  fetchFn: FetchLike,
): Promise<Credential> {
  const info = await discoverOAuthServerInfo(url, { fetchFn });
  const tokens = await exchangeAuthorization(pending.issuer, {
    ...(info.authorizationServerMetadata ? { metadata: info.authorizationServerMetadata } : {}),
    clientInformation: pending.client,
    authorizationCode: code,
    codeVerifier: pending.verifier,
    redirectUri: redirectUrl,
    resource: new URL(url),
    fetchFn,
  });
  return {
    kind: 'oauth',
    access: tokens.access_token,
    refresh: tokens.refresh_token ?? null,
    expiresAt: tokens.expires_in ? now.getTime() + tokens.expires_in * 1000 : null,
    issuer: pending.issuer,
    client: pending.client,
  };
}

/** A fresh access token when the old one is about to end; the same credential otherwise. */
export async function freshCredential(
  url: string,
  credential: Credential,
  now: Date,
  fetchFn: FetchLike,
): Promise<Credential> {
  if (credential.kind !== 'oauth' || !credential.refresh || !credential.expiresAt)
    return credential;
  if (credential.expiresAt - now.getTime() > 60_000) return credential;
  const info = await discoverOAuthServerInfo(url, { fetchFn });
  const tokens = await refreshAuthorization(credential.issuer, {
    ...(info.authorizationServerMetadata ? { metadata: info.authorizationServerMetadata } : {}),
    clientInformation: credential.client,
    refreshToken: credential.refresh,
    resource: new URL(url),
    fetchFn,
  });
  return {
    ...credential,
    access: tokens.access_token,
    refresh: tokens.refresh_token ?? credential.refresh,
    expiresAt: tokens.expires_in ? now.getTime() + tokens.expires_in * 1000 : null,
  };
}
