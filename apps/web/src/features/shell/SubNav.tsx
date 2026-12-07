import * as m from '@/paraglide/messages.js';

/**
 * The tabs inside one of the three places (045): Connections (your AIs, your accounts), Account
 * (plan and preferences, rules, usage, sandboxes) and New project (from the chat, a template, a
 * repository). One page per tab, one bar for the place, so the menu stays at three entries.
 */
export type SubPage =
  | 'agents'
  | 'connections'
  | 'settings'
  | 'rules'
  | 'windows'
  | 'usage'
  | 'servers'
  | 'new'
  | 'catalog'
  | 'import';

const GROUPS: Record<'connections' | 'account' | 'new', [SubPage, string, () => string][]> = {
  connections: [
    ['agents', '/agents', m.sub_agents],
    ['connections', '/connections', m.sub_accounts],
  ],
  account: [
    ['settings', '/settings', m.sub_plan],
    ['rules', '/rules', m.sub_rules],
    ['windows', '/windows', m.sub_windows],
    ['usage', '/usage', m.sub_usage],
    ['servers', '/servers', m.sub_sandboxes],
  ],
  new: [
    ['new', '/new', m.sub_from_chat],
    ['catalog', '/catalog', m.sub_from_template],
    ['import', '/import', m.sub_from_repository],
  ],
};

export function SubNav({
  group,
  current,
}: Readonly<{ group: keyof typeof GROUPS; current: SubPage }>) {
  return (
    <nav className="subnav" aria-label={m.sub_label()}>
      {GROUPS[group].map(([id, href, text]) => (
        <a key={id} href={href} aria-current={id === current ? 'page' : undefined}>
          {text()}
        </a>
      ))}
    </nav>
  );
}
