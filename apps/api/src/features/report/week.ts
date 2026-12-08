import type { Client } from '../../platform/db.js';

/**
 * The full tour's measures (090): what a week of work through Pono did and cost, read from the
 * journal, the tasks' history, the launches and the counted minutes. Nothing estimated.
 */
export interface WeekReport {
  from: string;
  to: string;
  /** Tasks added, by where they came from: the console, each chat by name, a loop. */
  tasksAdded: Record<string, number>;
  decisions: {
    count: number;
    byVerdict: Record<string, number>;
    byChannel: Record<string, number>;
    /** From the task's arrival in « to decide » to the person's verdict, in minutes. */
    medianMinutes: number | null;
  };
  launches: { started: number; done: number; failed: number };
  releases: { approved: number; automatic: number; fromChat: number };
  rollbacks: { byPerson: number; byLoop: number };
  errorsToTasks: number;
  minutes: number;
  tokens: number;
}

const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Read inside withOrganization: one organization's week. */
export async function weekReport(client: Client, from: Date, to: Date): Promise<WeekReport> {
  const span = [from, to];
  const journal = (
    await client.query<{ action: string; channel: string; origin: string | null; n: string }>(
      `SELECT action, channel, origin, count(*) AS n FROM journal
       WHERE created_at >= $1 AND created_at < $2 GROUP BY 1, 2, 3`,
      span,
    )
  ).rows;
  const count = (action: string, where: (r: (typeof journal)[number]) => boolean = () => true) =>
    journal.filter((r) => r.action === action && where(r)).reduce((n, r) => n + Number(r.n), 0);
  const tasksAdded: Record<string, number> = {};
  for (const r of journal.filter((r) => r.action === 'task.added')) {
    const key =
      r.origin ?? (r.channel === 'console' ? 'console' : r.channel === 'mcp' ? 'chat' : 'pono');
    tasksAdded[key] = (tasksAdded[key] ?? 0) + Number(r.n);
  }
  // Each verdict, with the last arrival of its task in « to decide » before it.
  const verdicts = (
    await client.query<{ to_state: string; channel: string; waited: number | null }>(
      `SELECT d.to_state, d.channel,
              EXTRACT(EPOCH FROM d.created_at - (
                SELECT max(a.created_at) FROM task_events a
                WHERE a.project_id = d.project_id AND a.number = d.number
                  AND a.to_state = 'to_decide' AND a.id < d.id)) / 60 AS waited
       FROM task_events d
       WHERE d.from_state = 'to_decide' AND d.to_state IN ('accepted', 'returned', 'later')
         AND d.created_at >= $1 AND d.created_at < $2`,
      span,
    )
  ).rows;
  const tally = (key: 'to_state' | 'channel') =>
    verdicts.reduce<Record<string, number>>(
      (t, v) => ({ ...t, [v[key]]: (t[v[key]] ?? 0) + 1 }),
      {},
    );
  const launches = (
    await client.query<{ status: string; n: string }>(
      'SELECT status, count(*) AS n FROM jobs WHERE started_at >= $1 AND started_at < $2 GROUP BY 1',
      span,
    )
  ).rows;
  const launched = (s: string) => Number(launches.find((l) => l.status === s)?.n ?? 0);
  const used = (
    await client.query<{ minutes: string | null; tokens: string | null }>(
      `SELECT sum(minutes) AS minutes, sum(tokens_in + tokens_out) AS tokens FROM usage_minutes
       WHERE day >= $1::date AND day < $2::date`,
      span,
    )
  ).rows[0];
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    tasksAdded,
    decisions: {
      count: verdicts.length,
      byVerdict: tally('to_state'),
      byChannel: tally('channel'),
      medianMinutes: median(
        verdicts
          .map((v) => v.waited)
          .filter((w): w is number => w !== null)
          .map(Number),
      ),
    },
    launches: {
      started: launches.reduce((n, l) => n + Number(l.n), 0),
      done: launched('done'),
      failed: launched('failed') + launched('expired'),
    },
    releases: {
      approved: count('release.approved'),
      automatic: count('release.auto_merged'),
      fromChat: count('release.approved', (r) => r.channel === 'mcp'),
    },
    rollbacks: {
      byPerson: count('release.rolled_back'),
      byLoop: count('release.auto_rolled_back'),
    },
    errorsToTasks: count('task.added', (r) => r.origin === 'loop:error'),
    minutes: Number(used?.minutes ?? 0),
    tokens: Number(used?.tokens ?? 0),
  };
}
