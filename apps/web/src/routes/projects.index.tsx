import { createFileRoute, redirect } from '@tanstack/react-router';

/** The projects live on Home now (045): one place for what waits and for every project. */
export const Route = createFileRoute('/projects/')({
  beforeLoad: () => {
    throw redirect({ to: '/' });
  },
});
