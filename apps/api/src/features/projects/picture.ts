import { z } from 'zod';
import type { Actor } from '../../platform/context.js';
import { withOrganization } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import type { ProjectsDeps } from './application.js';

/**
 * 093: the picture of a project's live site, or of one of its deployments, read through Pono.
 * The console never asks the hosting's CDN itself: its content policy stays closed, and the
 * person's browser tells no third party which sites they look at.
 */

/** True when the address is https on a host the hosting declared (`*.x` = any subdomain of x). */
export function pictureAllowed(url: string, hosts: readonly string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  return hosts.some((h) =>
    h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h,
  );
}

const MAX_BYTES = 2_000_000;

export async function readPicture(
  deps: ProjectsDeps,
  actor: Actor,
  projectId: string,
  deployment: string | undefined,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  const missing = () => new AppError('picture.missing', 404, 'No picture for this.');
  if (!z.uuid().safeParse(projectId).success) throw missing();
  if (deployment !== undefined && !/^[\w-]{1,80}$/.test(deployment)) throw missing();
  const row = await withOrganization(deps.pool, actor.organizationId, async (client) =>
    deployment === undefined
      ? (
          await client.query<{ url: string | null; provider: string | null }>(
            'SELECT picture_url AS url, hosting_provider AS provider FROM projects WHERE id = $1',
            [projectId],
          )
        ).rows[0]
      : (
          await client.query<{ url: string | null; provider: string | null }>(
            `SELECT d.picture_url AS url, p.hosting_provider AS provider
               FROM deployments d JOIN projects p ON p.id = d.project_id
              WHERE d.project_id = $1 AND d.external_id = $2`,
            [projectId, deployment],
          )
        ).rows[0],
  );
  if (!row?.url) throw missing();
  const hosting = deps.adapters.hostings.find((h) => h.id === row.provider);
  if (!hosting?.pictureHosts || !pictureAllowed(row.url, hosting.pictureHosts)) throw missing();
  const answer = await (deps.fetchPicture ?? fetch)(row.url, { redirect: 'error' }).catch(
    () => null,
  );
  const type = answer?.headers.get('content-type') ?? '';
  if (!answer?.ok || !/^image\/(webp|png|jpeg)$/.test(type)) throw missing();
  const bytes = await answer.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) throw missing();
  return { bytes, type };
}
