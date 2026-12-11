/**
 * The public directory of agent skills (118): search it, and say where a result's files live on
 * GitHub so the person can read them before importing. Pono never runs a skill's scripts.
 *
 * The directory's search answers without a key but is not documented: results are cached ten
 * minutes per query (its terms ask for reasonable use), and an outage is said, never hidden.
 */
export const DIRECTORY_URL = 'https://skills.sh';

export interface DirectorySkill {
  /** `owner/repo/skill`. */
  id: string;
  name: string;
  /** The GitHub repository, `owner/repo`. */
  source: string;
  skill: string;
  installs: number;
  /** The directory's own page for this skill. */
  url: string;
}

export type DirectoryFetch = (url: string, init?: RequestInit) => Promise<Response>;

const TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; results: DirectorySkill[] }>();

/** At most `limit` skills for a query of two characters or more, most installed first. */
export async function searchDirectory(
  fetcher: DirectoryFetch,
  query: string,
  { limit = 12, now = Date.now() }: { limit?: number; now?: number } = {},
): Promise<DirectorySkill[]> {
  const q = query.trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return [];
  const hit = cache.get(q);
  if (hit && now - hit.at < TTL_MS) return hit.results.slice(0, limit);
  const response = await fetcher(`${DIRECTORY_URL}/api/search?q=${encodeURIComponent(q)}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`directory answered ${response.status}`);
  const body = (await response.json()) as { skills?: unknown[] };
  const results = (Array.isArray(body.skills) ? body.skills : [])
    .map((raw) => {
      const s = raw as Record<string, unknown>;
      const source = typeof s.source === 'string' ? s.source : '';
      const skill = typeof s.skillId === 'string' ? s.skillId : '';
      if (!/^[\w.-]+\/[\w.-]+$/.test(source) || !/^[\w.-]+$/.test(skill)) return null;
      return {
        id: `${source}/${skill}`,
        name: typeof s.name === 'string' ? s.name : skill,
        source,
        skill,
        installs: typeof s.installs === 'number' ? s.installs : 0,
        url: `${DIRECTORY_URL}/${source}/${skill}`,
      } satisfies DirectorySkill;
    })
    .filter((s): s is DirectorySkill => s !== null)
    .sort((a, b) => b.installs - a.installs);
  cache.set(q, { at: now, results });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return results.slice(0, limit);
}

/** Forgets every cached search (tests). */
export function clearDirectoryCache(): void {
  cache.clear();
}

/**
 * The folders where a directory skill's SKILL.md usually lives in its repository, in order: the
 * directory gives the repository and the skill's name, not its path.
 */
export function skillFolders(skill: string): string[] {
  return [
    `skills/${skill}`,
    skill,
    `.claude/skills/${skill}`,
    `.agents/skills/${skill}`,
    `plugins/${skill}/skills/${skill}`,
    '',
  ];
}
