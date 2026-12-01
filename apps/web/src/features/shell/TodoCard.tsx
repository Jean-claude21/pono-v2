import { useApi } from '@/lib/api';
import { alertText, type UsageView } from '@/lib/usage';
import { Card } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

interface TodoItem {
  kind:
    | 'release_waiting'
    | 'release_not_live'
    | 'rollback_requested'
    | 'production_rolled_back'
    | 'agent_stale'
    | 'key_missing';
  projectId: string | null;
  projectName: string | null;
  detail: Record<string, string | number | null>;
  href: string;
}

const TONE: Record<TodoItem['kind'], 'failing' | 'warning'> = {
  release_waiting: 'warning',
  release_not_live: 'failing',
  rollback_requested: 'failing',
  production_rolled_back: 'failing',
  agent_stale: 'warning',
  key_missing: 'warning',
};

/** One line per thing that waits for the person, in their words. */
function say(item: TodoItem): { what: string; action: string } {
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

/**
 * What waits for the person now (042): the console's first card. Nothing waiting, nothing shown;
 * otherwise one line per thing, and a button straight to the gesture.
 */
export function TodoCard({ calm = false }: Readonly<{ calm?: boolean }>) {
  const data = useApi<{ items: TodoItem[] }>('/v1/todo');
  const usage = useApi<UsageView>('/v1/usage');
  if (!data.result?.ok) return null;
  const items = data.result.data.items;
  // Usage alerts (a quota, a renewal, a plan ending) join them; release alerts are already items.
  const alerts = usage.result?.ok
    ? usage.result.data.alerts.filter((a) => a.kind !== 'release')
    : [];
  const count = items.length + alerts.length;
  if (count === 0)
    return calm ? (
      <div className="verdict healthy">
        <div>
          <span className="mono-label">{m.overview_calm_label()}</span>
          <h3>{m.todo_none()}</h3>
        </div>
      </div>
    ) : null;
  return (
    <Card title={m.todo_title({ count: String(count) })} icon="check" wide>
      <ul className="lines todo">
        {items.map((item, i) => {
          const { what, action } = say(item);
          return (
            <li key={`${item.kind}-${item.projectId ?? ''}-${i}`}>
              <div className="line-top">
                <span className={`state state-${TONE[item.kind]}`}>{what}</span>
                <a className="btn btn-ghost btn-xs" href={item.href} style={{ marginLeft: 'auto' }}>
                  {action}
                </a>
              </div>
            </li>
          );
        })}
        {alerts.map((a) => (
          <li key={a.id}>
            <div className="line-top">
              <span className={`state state-${a.level === 'bad' ? 'failing' : 'warning'}`}>
                {alertText(a)}
              </span>
              <a
                className="btn btn-ghost btn-xs"
                href={a.kind === 'plan' ? '/settings' : '/usage'}
                style={{ marginLeft: 'auto' }}
              >
                {m.todo_action_look()}
              </a>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
