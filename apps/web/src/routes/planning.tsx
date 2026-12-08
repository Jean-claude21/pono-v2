import { createFileRoute } from '@tanstack/react-router';
import { Autonomy } from '@/features/home/Autonomy';
import { Planning } from '@/features/planning/Planning';
import { Shell } from '@/features/shell/Shell';
import { useApi } from '@/lib/api';

export const Route = createFileRoute('/planning')({
  component: () => (
    <Shell section="planning">
      <PlanningPage />
    </Shell>
  ),
});

/** Planning (076): the agent's calendar, in place of the old ordered list and roadmap page. */
function PlanningPage() {
  const summary = useApi<{ summary: boolean; summaryHour: number }>('/v1/summary');
  const hour =
    summary.result?.ok && summary.result.data.summary ? summary.result.data.summaryHour : null;
  return (
    <>
      <Autonomy />
      <Planning summaryHour={hour} />
    </>
  );
}
