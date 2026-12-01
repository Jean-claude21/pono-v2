import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '@/features/shell/Shell';
import { SubNav } from '@/features/shell/SubNav';
import { Card, PageHead } from '@/features/shell/ui';
import { CopyField } from '@/features/start/Start';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/new')({
  component: () => (
    <Shell section="new">
      <SubNav group="new" current="new" />
      <NewFromChat />
    </Shell>
  ),
});

/**
 * A new project, the recommended way (045): from the person's own AI, in their words. Two steps:
 * the AI is linked once, then one sentence. Templates and existing repositories are the other tabs.
 */
function NewFromChat() {
  return (
    <>
      <PageHead title={m.new_title()} intro={m.new_intro()} />
      <div className="grid-cards two">
        <Card title={m.new_step_link()} icon="bot">
          <p className="small soft">{m.new_step_link_body()}</p>
          <a className="btn btn-ghost btn-sm mt-sm" href="/agents">
            {m.new_step_link_go()}
          </a>
        </Card>
        <Card title={m.new_step_say()} icon="plus">
          <p className="small soft">{m.new_step_say_body()}</p>
          <CopyField value={m.new_example()} label={m.new_step_say()} />
        </Card>
      </div>
      <p className="small soft mt-md">{m.new_other_ways()}</p>
    </>
  );
}
