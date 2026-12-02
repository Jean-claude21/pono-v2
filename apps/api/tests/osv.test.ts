import { describe, expect, it } from 'vitest';
import { osvDatabase } from '../src/infrastructure/providers/osv.js';

describe('the OSV adapter (051)', () => {
  it('reads severities, and marks MAL- records malicious without asking their severity', async () => {
    const asked: string[] = [];
    const fake = (async (url: string | URL | Request) => {
      const u = String(url);
      asked.push(u);
      if (u.endsWith('/querybatch'))
        return Response.json({
          results: [{ vulns: [{ id: 'GHSA-aaaa' }] }, { vulns: [{ id: 'MAL-2025-7' }] }, {}],
        });
      return Response.json({ database_specific: { severity: 'HIGH' } });
    }) as typeof fetch;
    const found = await osvDatabase(fake).check([
      { name: 'left', version: '1.0.0' },
      { name: 'evil', version: '0.0.1' },
      { name: 'fine', version: '2.0.0' },
    ]);
    expect(found).toEqual([
      { name: 'left', version: '1.0.0', id: 'GHSA-aaaa', severity: 'high' },
      { name: 'evil', version: '0.0.1', id: 'MAL-2025-7', severity: 'critical', malicious: true },
    ]);
    expect(asked.some((u) => u.includes('MAL-'))).toBe(false);
  });
});
