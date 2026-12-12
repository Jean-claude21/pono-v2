/**
 * The console is the browser's, the agents' and the providers' only origin: `/auth/*`, `/v1/*`,
 * `/mcp`, the shared preview links (`/s/*`, 035), the roadmap calendars (`/cal/*`, 134), and the signed webhooks (`/hooks/*`, `/billing/webhook`, `/billing/chariow`) go to the API as they are, so the
 * session cookie is the console's own (SameSite=Lax, HttpOnly).
 */
const API_URL = process.env.PONO_API_URL ?? 'http://localhost:8787';

export function isApiPath(pathname: string): boolean {
  return (
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/v1/') ||
    pathname.startsWith('/oauth/') ||
    pathname.startsWith('/.well-known/oauth-') ||
    pathname === '/mcp' ||
    pathname.startsWith('/s/') ||
    pathname.startsWith('/cal/') ||
    pathname.startsWith('/hooks/') ||
    pathname === '/billing/webhook' ||
    pathname === '/billing/chariow'
  );
}

export async function relay(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete('host');
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const answer = await fetch(`${API_URL}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    redirect: 'manual',
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
  });
  const out = new Headers(answer.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  return new Response(answer.body, { status: answer.status, headers: out });
}
