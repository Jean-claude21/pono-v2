import { useApi } from '@/lib/api';
import * as m from '@/paraglide/messages.js';
import { StateText } from '@/ui/kit';

/**
 * « Pour que ça avance sans toi » (085): a sandbox for the agent, a window, the tools. Each line
 * says what is set or where to set it; the card leaves once all three are there.
 */
function AutonomyCard({
  a,
}: Readonly<{ a: { sandbox: boolean; window: boolean; tools: number } }>) {
  const rows = [
    {
      done: a.sandbox,
      title: m.autonomy_sandbox(),
      todo: m.autonomy_sandbox_todo(),
      href: '/servers',
    },
    {
      done: a.window,
      title: m.autonomy_window(),
      todo: m.autonomy_window_todo(),
      href: '/windows',
    },
    {
      done: a.tools > 0,
      title: m.autonomy_tools({ count: String(a.tools) }),
      todo: m.autonomy_tools_todo(),
      href: '/connections',
    },
  ];
  if (rows.every((r) => r.done)) return null;
  return (
    <section className="card autonomy" aria-labelledby="autonomy-title">
      <h2 id="autonomy-title">{m.autonomy_title()}</h2>
      <p className="small soft">{m.autonomy_body()}</p>
      <ul>
        {rows.map((r) => (
          <li key={r.href}>
            <StateText tone={r.done ? 'healthy' : 'idle'}>{r.done ? r.title : r.todo}</StateText>
            {!r.done && (
              <a className="btn btn-ghost btn-xs" href={r.href}>
                {m.autonomy_set()}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 093: the card moved from the Bureau to Planning, where the windows and the sandbox are set: it
 * is set once, and no longer takes the top of the first screen.
 */
export function Autonomy() {
  const desk = useApi<{
    projects: unknown[];
    autonomy?: { sandbox: boolean; window: boolean; tools: number };
  }>('/v1/desk');
  if (!desk.result?.ok) return null;
  const { autonomy, projects } = desk.result.data;
  if (!autonomy || projects.length === 0) return null;
  return <AutonomyCard a={autonomy} />;
}
