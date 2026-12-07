import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '@/features/shell/Shell';
import { TodoCard } from '@/features/shell/TodoCard';
import { PageHead } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/decide')({
  component: () => (
    <Shell section="decide">
      <PageHead title={m.nav_decide()} intro={m.decide_intro()} />
      <TodoCard />
    </Shell>
  ),
});
