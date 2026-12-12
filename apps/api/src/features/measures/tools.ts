import { readdirSync, readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type { Connectable, ConnectionKind } from '../connections/ports.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

/**
 * Tools as data (124, D-129). A tool Pono reads is a file in `catalog/tools/`: what the person gives
 * (a key), how Pono checks it, and the measures it brings, each read over HTTP or through the tool's
 * own MCP server. Adding a tool is adding a file; no code names a tool here.
 *
 * Templates: `{site}` is the project's production address, any other `{name}` is a field the person
 * gave. In an address, values are encoded.
 */

const words = z.object({ fr: z.string().min(1).max(300), en: z.string().min(1).max(300) });
const https = z.string().regex(/^https:\/\/\S+$/u);

const httpCall = z.object({
  url: https,
  method: z.enum(['GET', 'POST']).default('GET'),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.unknown().optional(),
  /** Seconds; a page audit takes a while. */
  timeout: z.number().int().min(1).max(120).default(15),
});
const mcpCall = z.object({
  url: https,
  tool: z.string().min(1).max(80),
  arguments: z.record(z.string(), z.unknown()).default({}),
  /** The bearer token, from a field: `{token}`. */
  token: z.string().optional(),
});
const call = z.union([z.object({ http: httpCall }), z.object({ mcp: mcpCall })]);
const reading = z.intersection(
  call,
  z.object({
    /** Where the number is in the answer: `a.b.c`, `list.0.value`. */
    path: z.string().min(1).max(200),
    /** What the number is multiplied by (a 0–1 score read as 0–100). */
    scale: z.number().default(1),
  }),
);
export type Reading = z.infer<typeof reading>;

const toolFile = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/u),
  kind: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/u),
  /** The brand's name, as the brand writes it. */
  name: z.string().min(1).max(60),
  role: words,
  kind_name: words,
  why: words,
  fields: z
    .array(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/u))
    .min(1)
    .max(5),
  key_url: https.optional(),
  key_scopes: z.string().max(300).optional(),
  server_domains: z.array(z.string()).optional(),
  /** The brand's mark (Simple Icons, CC0), drawn in its colour. */
  mark: z.object({ viewBox: z.string(), d: z.string(), fill: z.string() }).optional(),
  verify: z.intersection(call, z.object({ account: z.string().min(1).max(80) })),
  measures: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/u),
        name: words,
        unit: z.enum(['count', 'percent', 'score']),
        windowed: z.boolean().default(false),
        read: reading,
      }),
    )
    .min(1)
    .max(20),
});
export type ToolDef = z.infer<typeof toolFile>;

/** What the console shows of a declared tool: its name, role, kind, and mark. */
export interface ToolAbout {
  name: string;
  role: { fr: string; en: string };
  kindName: { fr: string; en: string };
  why: { fr: string; en: string };
  mark: { viewBox: string; d: string; fill: string } | null;
}

const DIR = new URL('../../../catalog/tools/', import.meta.url);
let tools: ToolDef[] | null = null;
const extra: ToolDef[] = [];

/** The declared tools, read once from `catalog/tools`, plus any a test declared. */
export function declaredTools(): ToolDef[] {
  tools ??= readdirSync(DIR)
    .filter((f) => f.endsWith('.yaml'))
    .sort()
    .map((f) => {
      const parsed = toolFile.safeParse(parseYaml(readFileSync(new URL(f, DIR), 'utf8')));
      if (!parsed.success) throw new Error(`catalog/tools/${f}: ${parsed.error.message}`);
      return parsed.data;
    });
  return [...tools, ...extra];
}

/** Declares a tool beside the files (tests): the same checks as a file. */
export function declareTool(raw: unknown): ToolDef {
  const t = toolFile.parse(raw);
  extra.push(t);
  return t;
}

class Missing extends Error {}

/** Fills `{name}` from the values; in an address, encoded. A value it lacks makes the read impossible. */
function fill(template: string, vars: Record<string, string>, encode: boolean): string {
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/gu, (_, key: string) => {
    const v = vars[key];
    if (v === undefined || v === '') throw new Missing(key);
    return encode ? encodeURIComponent(v) : v;
  });
}
function fillDeep(value: unknown, vars: Record<string, string>): unknown {
  if (typeof value === 'string') return fill(value, vars, false);
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, vars));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, vars)]));
  return value;
}

/** The value at a dotted path: `a.b.0.c`. */
export function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((v, key) => {
    if (v === null || v === undefined) return undefined;
    if (Array.isArray(v)) return v[Number(key)];
    return typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined;
  }, value);
}

async function callMcp(
  fetchImpl: Fetch,
  spec: z.infer<typeof mcpCall>,
  vars: Record<string, string>,
): Promise<unknown> {
  const headers: Record<string, string> = spec.token
    ? { authorization: `Bearer ${fill(spec.token, vars, false)}` }
    : {};
  const transport = new StreamableHTTPClientTransport(new URL(fill(spec.url, vars, true)), {
    fetch: fetchImpl,
    requestInit: { headers },
  });
  const client = new Client({ name: 'pono', version: '1' });
  await client.connect(transport);
  try {
    const answer = await client.callTool({
      name: spec.tool,
      arguments: fillDeep(spec.arguments, vars) as Record<string, unknown>,
    });
    if (answer.isError) throw new ProviderError(spec.tool, 502, 'The tool answered with an error.');
    if (answer.structuredContent) return answer.structuredContent;
    const content = (answer.content ?? []) as { type: string; text?: string }[];
    const text = content.find((c) => c.type === 'text')?.text;
    return text ? (JSON.parse(text) as unknown) : null;
  } finally {
    await client.close();
  }
}

/** One call, as a file declares it; the same call in one pass is made once (`memo`). */
function run(
  provider: string,
  spec: z.infer<typeof call>,
  vars: Record<string, string>,
  fetchImpl: Fetch,
  memo?: Map<string, Promise<unknown>>,
): Promise<unknown> {
  const resolved =
    'http' in spec
      ? {
          http: {
            ...spec.http,
            url: fill(spec.http.url, vars, true),
            headers: fillDeep(spec.http.headers, vars) as Record<string, string>,
            body: spec.http.body === undefined ? undefined : fillDeep(spec.http.body, vars),
          },
        }
      : { mcp: spec.mcp };
  const key = JSON.stringify(resolved);
  const cached = memo?.get(key);
  if (cached) return cached;
  const made =
    'http' in resolved
      ? fetchJson<unknown>(fetchImpl, {
          provider,
          url: resolved.http.url,
          method: resolved.http.method,
          headers: resolved.http.headers,
          ...(resolved.http.body === undefined ? {} : { body: resolved.http.body }),
          timeoutMs: resolved.http.timeout * 1000,
        })
      : callMcp(fetchImpl, resolved.mcp, vars);
  memo?.set(key, made);
  return made;
}

/**
 * Reads a declared measure: null when Pono cannot (a value missing, such as a project without a
 * production address, or an answer without the number). A refusal by the tool throws.
 */
export async function readDeclared(
  provider: string,
  read: Reading,
  vars: Record<string, string>,
  fetchImpl: Fetch,
  memo?: Map<string, Promise<unknown>>,
): Promise<number | null> {
  let answer: unknown;
  try {
    answer = await run(provider, read, vars, fetchImpl, memo);
  } catch (e) {
    if (e instanceof Missing) return null;
    throw e;
  }
  const n = Number(at(answer, read.path));
  return at(answer, read.path) === null || !Number.isFinite(n)
    ? null
    : Math.round(n * read.scale * 100) / 100;
}

/** A declared tool, connectable like any other: the person gives its fields, Pono checks them. */
export function declaredConnectable(t: ToolDef, fetchImpl: Fetch): Connectable {
  return {
    id: t.id,
    // A declared kind is open (0056): the console groups by it and names it from the file.
    kind: t.kind as ConnectionKind,
    fields: t.fields,
    ...(t.key_url ? { keyUrl: t.key_url } : {}),
    ...(t.key_scopes ? { keyScopes: t.key_scopes } : {}),
    ...(t.server_domains ? { serverDomains: t.server_domains } : {}),
    about: { name: t.name, role: t.role, kindName: t.kind_name, why: t.why, mark: t.mark ?? null },
    async verify(fields) {
      const vars = Object.fromEntries(t.fields.map((f) => [f, (fields[f] ?? '').trim()]));
      try {
        await run(t.id, t.verify, vars, fetchImpl);
      } catch (e) {
        if (e instanceof Missing)
          throw new ProviderError(t.id, 400, `The field ${e.message} is empty.`);
        throw e;
      }
      return { account: t.verify.account, credential: JSON.stringify(vars) };
    },
  };
}

/** Every declared tool, connectable (main and tests give the fetch). */
export const declaredConnectables = (fetchImpl: Fetch): Connectable[] =>
  declaredTools().map((t) => declaredConnectable(t, fetchImpl));
