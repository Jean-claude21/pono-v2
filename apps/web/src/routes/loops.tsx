import { createFileRoute } from '@tanstack/react-router';
import { LoopMap } from '@/features/loops/LoopMap';
import { Shell } from '@/features/shell/Shell';
import { PageHead } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/loops')({
  component: () => (
    <Shell section="loops">
      <PageHead title={m.loops_title()} intro={m.loopmap_intro()} />
      <LoopMap />
    </Shell>
  ),
});
