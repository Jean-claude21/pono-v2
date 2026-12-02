import type {
  Advisory,
  LockedPackage,
  VulnerabilityDatabase,
} from '../../features/releases/guards.js';
import type { Fetch } from '../../platform/http.js';

/**
 * OSV (osv.dev, Google, open data): the known flaws of npm packages (051). One batch query names
 * the flaws of every package, then each flaw's own record gives its severity (the GitHub advisory's
 * « critical », « high »…). Only package names and versions leave Pono, never code.
 */
export function osvDatabase(fetchImpl: Fetch): VulnerabilityDatabase {
  const api = 'https://api.osv.dev/v1';
  const signal = () => AbortSignal.timeout(15_000);
  return {
    id: 'osv',
    async check(packages: LockedPackage[]): Promise<Advisory[]> {
      const hits: { pkg: LockedPackage; ids: string[] }[] = [];
      for (let i = 0; i < packages.length; i += 1000) {
        const chunk = packages.slice(i, i + 1000);
        const r = await fetchImpl(`${api}/querybatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            queries: chunk.map((p) => ({
              package: { name: p.name, ecosystem: 'npm' },
              version: p.version,
            })),
          }),
          signal: signal(),
        });
        if (!r.ok) throw new Error(`osv answered ${r.status}`);
        const body = (await r.json()) as { results: { vulns?: { id: string }[] }[] };
        body.results.forEach((res, k) => {
          if (res.vulns?.length) hits.push({ pkg: chunk[k]!, ids: res.vulns.map((v) => v.id) });
        });
      }
      // « MAL- » records are packages known to be malicious (OpenSSF): no severity to read.
      const ids = [...new Set(hits.flatMap((h) => h.ids))]
        .filter((id) => !id.startsWith('MAL-'))
        .slice(0, 150);
      const severity = new Map<string, Advisory['severity']>();
      for (let i = 0; i < ids.length; i += 8)
        await Promise.all(
          ids.slice(i, i + 8).map(async (id) => {
            const r = await fetchImpl(`${api}/vulns/${encodeURIComponent(id)}`, {
              signal: signal(),
            });
            if (!r.ok) return;
            const v = (await r.json()) as { database_specific?: { severity?: string } };
            const s = String(v.database_specific?.severity ?? '').toLowerCase();
            severity.set(
              id,
              s === 'critical' || s === 'high' || s === 'moderate' || s === 'low'
                ? s
                : s === 'medium'
                  ? 'moderate'
                  : 'unknown',
            );
          }),
        );
      return hits.flatMap((h) =>
        h.ids
          .filter((id) => id.startsWith('MAL-') || ids.includes(id))
          .map((id) =>
            id.startsWith('MAL-')
              ? { ...h.pkg, id, severity: 'critical' as const, malicious: true }
              : { ...h.pkg, id, severity: severity.get(id) ?? 'unknown' },
          ),
      );
    },
  };
}
