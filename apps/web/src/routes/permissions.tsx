import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { Shell } from '@/features/shell/Shell';
import { Card, PageHead } from '@/features/shell/ui';
import { ChatReleaseCard } from '@/features/agents/ChatRelease';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/permissions')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="permissions" />
      <Permissions />
    </Shell>
  ),
});

/** Permissions (088): what a chat may do beyond reading and proposing, set by the person only. */
function Permissions() {
  return (
    <>
      <PageHead title={m.permissions_title()} intro={m.permissions_intro()} />
      <ChatReleaseCard />
      <Card title={m.permissions_never_title()} icon="shield">
        <p>{m.agents_never()}</p>
        <p className="tiny mute">
          <a href="/agents">{m.permissions_agents_link()}</a>
        </p>
      </Card>
    </>
  );
}
