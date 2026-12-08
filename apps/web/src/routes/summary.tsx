import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { Shell } from '@/features/shell/Shell';
import { PageHead } from '@/features/shell/ui';
import { SummaryCard } from '@/features/night/Night';
import * as m from '@/paraglide/messages.js';

export const Route = createFileRoute('/summary')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="summary" />
      <PageHead title={m.summary_page_title()} intro={m.summary_page_intro()} />
      <SummaryCard />
    </Shell>
  ),
});
