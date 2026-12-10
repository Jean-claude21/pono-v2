import { createFileRoute } from '@tanstack/react-router';
import { Privacy } from '@/features/legal/Privacy';
import * as m from '@/paraglide/messages.js';

// Public, signed in or not (103): the page the assistants' directories link to.
export const Route = createFileRoute('/confidentialite')({
  head: () => ({ meta: [{ title: m.privacy_title() }] }),
  component: Privacy,
});
