import { createFileRoute, redirect } from '@tanstack/react-router';

/** Account (045): its first tab, plan and preferences. */
export const Route = createFileRoute('/account')({
  beforeLoad: () => {
    throw redirect({ to: '/settings' });
  },
});
