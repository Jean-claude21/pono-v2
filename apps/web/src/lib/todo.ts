import { say as inLocale, type Words } from '@/features/loops/words';

/** A loop's words in the person's language (123), else the title the chat reads. */
export function saidOr(said: unknown, title: string): string {
  const w = said as Partial<Words> | null | undefined;
  return w && typeof w.fr === 'string' && typeof w.en === 'string' ? inLocale(w as Words) : title;
}

/** What waits for the person (042, 066): the same list as the chat's whats_waiting. */
export interface TodoItem {
  id: string;
  seen?: boolean;
  kind:
    | 'release_waiting'
    | 'release_not_live'
    | 'rollback_requested'
    | 'production_rolled_back'
    | 'agent_stale'
    | 'key_missing'
    | 'task_handed_back'
    | 'task_to_decide'
    | 'launch_paused'
    | 'minutes_warning'
    | 'minutes_reached'
    | 'task_due_soon'
    | 'outside_proposal'
    | 'loop_proposal'
    | 'business_proposal'
    | 'note_proposal'
    | 'quota_warning'
    | 'brief_to_validate'
    | 'plan_to_validate';
  projectId: string | null;
  projectName: string | null;
  detail: Record<string, string | number | null>;
  href: string;
  decision: Decision;
  /** 139: when this person first opened it, on « À décider ». */
  seenAt?: string | null;
}

/** A gesture of a decision (127): a POST the console sends, or a page it opens. */
export interface Gesture {
  id: string;
  label: Words;
  primary?: boolean;
  post?: string;
  body?: Record<string, unknown>;
  href?: string;
  external?: boolean;
  done?: Words;
  failed?: Words;
  hint?: Words;
}

/** The one block a decision is read from (127, D-132), the same one the chat reads. */
export interface Decision {
  kind: Words;
  title: Words;
  why: Words;
  tone: 'warning' | 'failing';
  tool: string | null;
  notes: { label: Words; text: string; mono?: boolean }[];
  view: 'release' | 'task' | 'quota' | null;
  gestures: Gesture[];
}

/** The decision's state colour. */
export const toneOf = (item: TodoItem) => item.decision.tone;

/** One line per thing that waits for the person, in their words, and its first gesture. */
export function say(item: TodoItem): { what: string; action: string } {
  const d = item.decision;
  const first = d.gestures.find((g) => g.primary) ?? d.gestures[0];
  return { what: inLocale(d.title), action: first ? inLocale(first.label) : '' };
}

/** The tool a decision is about, when it names one (a key, a service): its mark leads the row. */
export const toolOf = (item: TodoItem) => item.decision.tool;
