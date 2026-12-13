/**
 * A task's states (068) and the only moves between them. Pure: the routes, the routine and the
 * MCP tools ask `move` and record what it answers; anything else is refused.
 *
 *   ready ──claim──▶ scheduled ──start──▶ running ──report done──▶ verifying ──checks green──▶ to_decide
 *     ▲  ▲               │                   │ report failed (attempts left) ─▶ ready          │
 *     │  └──── unclaim ──┘                   │ report blocked / out of attempts ─▶ handed_back  ├─accept─▶ accepted
 *     │                                      verifying ──checks red──▶ ready or handed_back     ├─return─▶ returned ─claim─▶ scheduled
 *     └── retry ── handed_back                                                                  └─later──▶ later ─resume─▶ ready
 *
 * 138: a release the person put in production finishes the tasks it names: ship ─▶ accepted, from any
 * state but accepted. The person's validation of the release is their acceptance of that work.
 *
 * 141: the person's own « j'accepte » closes a task from any open state but running (in the console
 * or said in their chat): their word validates, even when the agent's attempt was counted as failed.
 */

export const TASK_STATES = [
  'ready',
  'scheduled',
  'running',
  'verifying',
  'to_decide',
  'accepted',
  'returned',
  'handed_back',
  'later',
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export type TaskMove =
  | 'claim'
  | 'unclaim'
  | 'start'
  | 'report_done'
  | 'report_failed'
  | 'report_blocked'
  /** The agent's subscription hit its limit (102): back in the queue, not an attempt. */
  | 'pause'
  | 'checks_green'
  | 'checks_red'
  | 'accept'
  | 'return'
  | 'later'
  | 'resume'
  | 'retry'
  /** 138: delivered in production by a release that names it. */
  | 'ship';

/** Every allowed move, from each state. A move absent here is refused. */
const MOVES: Record<TaskState, Partial<Record<TaskMove, TaskState | 'ready_or_handed_back'>>> = {
  ready: {
    claim: 'scheduled',
    later: 'later',
    start: 'running',
    ship: 'accepted',
    accept: 'accepted',
  },
  scheduled: {
    start: 'running',
    unclaim: 'ready',
    later: 'later',
    ship: 'accepted',
    accept: 'accepted',
  },
  running: {
    ship: 'accepted',
    report_done: 'verifying',
    report_failed: 'ready_or_handed_back',
    report_blocked: 'handed_back',
    pause: 'ready',
  },
  verifying: {
    checks_green: 'to_decide',
    checks_red: 'ready_or_handed_back',
    ship: 'accepted',
    accept: 'accepted',
  },
  to_decide: { accept: 'accepted', return: 'returned', later: 'later', ship: 'accepted' },
  returned: {
    claim: 'scheduled',
    start: 'running',
    later: 'later',
    ship: 'accepted',
    accept: 'accepted',
  },
  handed_back: { retry: 'ready', later: 'later', ship: 'accepted', accept: 'accepted' },
  later: { resume: 'ready', ship: 'accepted', accept: 'accepted' },
  accepted: {},
};

export class TaskMoveRefused extends Error {
  constructor(
    readonly from: TaskState,
    readonly move: TaskMove,
  ) {
    super(`A task ${from} cannot ${move}.`);
  }
}

/**
 * Where a move leads. A failed attempt (or red checks) goes back to ready while attempts are left,
 * otherwise to the person.
 */
export function move(
  from: TaskState,
  how: TaskMove,
  attempts: { used: number; max: number } = { used: 0, max: Number.POSITIVE_INFINITY },
): TaskState {
  const to = MOVES[from][how];
  if (!to) throw new TaskMoveRefused(from, how);
  if (to === 'ready_or_handed_back') return attempts.used >= attempts.max ? 'handed_back' : 'ready';
  return to;
}

export function canMove(from: TaskState, how: TaskMove): boolean {
  return MOVES[from][how] !== undefined;
}

/** The states the routine may take a task from. */
export const TAKEABLE: readonly TaskState[] = ['ready', 'returned'];

/** One criterion of the issue's « ## Critères » (or « ## Criteria ») section. */
export interface Criterion {
  text: string;
  done: boolean;
}

/** Reads the checkboxes under a « Critères » or « Criteria » heading, until the next heading. */
export function readCriteria(body: string): Criterion[] {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s*(crit[eè]res|criteria)\s*$/i.test(l.trim()));
  if (start < 0) return [];
  const out: Criterion[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line.trim())) break;
    const m = /^\s*[-*]\s*\[( |x|X)\]\s+(.+?)\s*$/.exec(line);
    if (m) out.push({ text: m[2]!.slice(0, 300), done: m[1] !== ' ' });
  }
  return out;
}

/** The criteria as a section to put in a new issue. */
export function criteriaSection(criteria: string[]): string {
  if (!criteria.length) return '';
  return `## Critères\n\n${criteria.map((c) => `- [ ] ${c.trim().slice(0, 300)}`).join('\n')}`;
}
