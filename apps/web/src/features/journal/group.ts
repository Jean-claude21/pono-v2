/** A journal line as the console reads it. */
export interface GroupableLine {
  id: string;
  projectId: string | null;
  action: string;
  channel: string;
  origin: string | null;
  createdAt: string;
  detail?: Record<string, unknown>;
}

/** Lines in a row that are the same gesture: shown once, with how many times (139, N7). */
export type Grouped<L extends GroupableLine> = L & { times: number; oldest: string };

/**
 * Folds consecutive lines with the same action, project and origin into one, newest first.
 * A refusal keeps its own line when its reason differs, so no reason is hidden.
 */
export function groupLines<L extends GroupableLine>(lines: readonly L[]): Grouped<L>[] {
  const out: Grouped<L>[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (
      last &&
      last.action === line.action &&
      last.projectId === line.projectId &&
      last.origin === line.origin &&
      last.channel === line.channel &&
      reasonOf(last).join() === reasonOf(line).join()
    ) {
      last.times += 1;
      last.oldest = line.createdAt;
      continue;
    }
    out.push({ ...line, times: 1, oldest: line.createdAt });
  }
  return out;
}

/** The guards a refused release failed, as codes; none for any other gesture. */
export function reasonOf(line: Pick<GroupableLine, 'action' | 'detail'>): string[] {
  if (!line.action.endsWith('.refused')) return [];
  const failed = line.detail?.failed;
  return Array.isArray(failed) ? failed.filter((f): f is string => typeof f === 'string') : [];
}
