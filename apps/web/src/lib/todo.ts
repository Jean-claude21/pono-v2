import { label, whenDay as when } from '@/lib/labels';
import { proposalText } from '@/features/projects/ProjectBusiness';
import { toolName } from '@/features/shell/ToolMark';
import * as m from '@/paraglide/messages.js';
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
    | 'quota_warning';
  projectId: string | null;
  projectName: string | null;
  detail: Record<string, string | number | null>;
  href: string;
}

export const TONE: Record<TodoItem['kind'], 'failing' | 'warning'> = {
  release_waiting: 'warning',
  release_not_live: 'failing',
  rollback_requested: 'failing',
  production_rolled_back: 'failing',
  agent_stale: 'warning',
  key_missing: 'warning',
  task_handed_back: 'warning',
  task_to_decide: 'warning',
  launch_paused: 'failing',
  minutes_warning: 'warning',
  minutes_reached: 'failing',
  task_due_soon: 'warning',
  outside_proposal: 'warning',
  loop_proposal: 'warning',
  business_proposal: 'warning',
  note_proposal: 'warning',
  quota_warning: 'warning',
};

/** One line per thing that waits for the person, in their words. */
export function say(item: TodoItem): { what: string; action: string } {
  const project = item.projectName ?? '';
  switch (item.kind) {
    case 'release_waiting':
      return {
        what: m.todo_release_waiting({ project, number: String(item.detail.number ?? '') }),
        action: m.todo_action_validate(),
      };
    case 'release_not_live':
      return { what: m.todo_release_not_live({ project }), action: m.todo_action_look() };
    case 'rollback_requested':
      return { what: m.todo_rollback_requested({ project }), action: m.todo_action_decide() };
    case 'production_rolled_back':
      return { what: m.todo_rolled_back({ project }), action: m.todo_action_look() };
    case 'agent_stale':
      return {
        what: m.todo_agent_stale({ agent: String(item.detail.agent ?? '') }),
        action: m.todo_action_reconnect(),
      };
    case 'task_handed_back':
      return {
        what: m.todo_task_handed_back({
          project,
          number: String(item.detail.number ?? ''),
          title: String(item.detail.title ?? ''),
        }),
        action: m.todo_action_unblock(),
      };
    case 'task_to_decide':
      return {
        what: m.todo_task_to_decide({
          project,
          number: String(item.detail.number ?? ''),
          title: String(item.detail.title ?? ''),
        }),
        action: m.todo_action_review(),
      };
    case 'launch_paused':
      return { what: m.todo_launch_paused({ project }), action: m.todo_action_resume() };
    case 'task_due_soon':
      return {
        what: m.todo_task_due_soon({
          project,
          number: String(item.detail.number ?? ''),
          title: String(item.detail.title ?? ''),
          due: when(String(item.detail.due ?? '')),
        }),
        action: m.todo_action_plan(),
      };
    case 'minutes_warning':
      return {
        what: m.todo_minutes_warning({
          who: item.projectName ?? m.todo_minutes_account(),
          used: String(item.detail.used ?? ''),
          limit: String(item.detail.limit ?? ''),
        }),
        action: m.todo_action_budget(),
      };
    case 'minutes_reached':
      return {
        what:
          item.detail.tokens !== undefined && item.detail.tokens !== null
            ? m.todo_tokens_reached()
            : m.todo_minutes_reached({ who: item.projectName ?? m.todo_minutes_account() }),
        action: m.todo_action_budget(),
      };
    case 'outside_proposal':
      return {
        what: m.todo_outside_proposal({
          tool: String(item.detail.tool ?? ''),
          server: String(item.detail.server ?? ''),
        }),
        action: m.todo_action_approve(),
      };
    case 'loop_proposal':
      // 083: the « after » loop proposes a rollback, not a task.
      if (item.detail.action === 'rollback')
        return {
          what: m.todo_loop_rollback({ project, number: String(item.detail.release ?? '') }),
          action: m.todo_action_roll_back(),
        };
      // 125: a loop that calls a tool of the person's MCP server.
      if (item.detail.action === 'call')
        return {
          what: m.todo_loop_proposal({
            project,
            title: saidOr(
              { fr: item.detail.said, en: item.detail.saidEn },
              String(item.detail.title ?? ''),
            ),
          }),
          action: m.todo_action_call(),
        };
      return {
        what: m.todo_loop_proposal({
          project,
          title: saidOr(
            { fr: item.detail.said, en: item.detail.saidEn },
            String(item.detail.title ?? ''),
          ),
        }),
        action: m.todo_action_make_task(),
      };
    case 'business_proposal':
      return {
        what: m.todo_business_proposal({
          project,
          text: proposalText(String(item.detail.kind ?? ''), item.detail),
        }),
        action: m.todo_action_make_task(),
      };
    case 'quota_warning': {
      // 098: which tool, which of its projects, which meter; past 100 %, said as such.
      const ratio = Number(item.detail.ratio ?? 0);
      const values = {
        tool: toolName(String(item.detail.provider ?? '')),
        subject: String(item.detail.subject || item.detail.provider || ''),
        meter: label('meter', String(item.detail.meter ?? '')).toLocaleLowerCase(),
        percent: String(Math.round(ratio * 100)),
      };
      return {
        what: ratio >= 1 ? m.todo_quota_over(values) : m.todo_quota_warning(values),
        action: m.todo_action_choices(),
      };
    }
    case 'note_proposal':
      return {
        what: m.todo_note_proposal({ project, text: String(item.detail.text ?? '') }),
        action: m.todo_action_add_note(),
      };
    case 'key_missing':
      return {
        what:
          item.detail.need === 'payments'
            ? m.todo_key_payments({ project })
            : m.todo_key_emails({ project }),
        action: m.todo_action_give(),
      };
  }
}

/** The tool a decision is about, when it names one (a key, a service): its mark leads the row. */
export function toolOf(item: TodoItem): string | null {
  const d = item.detail;
  const v = d.provider ?? d.service ?? d.tool ?? null;
  if (typeof v === 'string' && v) return v;
  // A missing key names its variable: « RESEND_API_KEY » is Resend's.
  const variable = typeof d.example === 'string' ? d.example.match(/^([A-Z0-9]+)_/u)?.[1] : null;
  return variable ? variable.toLowerCase() : null;
}
