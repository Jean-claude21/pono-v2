---
name: no-hardcoded-text
description: 'Keep every visible text in the message catalog, never in a component, with each language side by side. Use whenever you add or change text a person sees.'
metadata:
  family: opinion
  description-fr: 'Garder chaque texte visible dans le catalogue de messages, jamais dans un composant, chaque langue côte à côte. Dès qu’on ajoute ou change un texte vu par une personne.'
  author: pono
---

- Every text a person sees (labels, buttons, errors, emails, page titles) lives in the project's
  message files (for example `messages/fr.json` and `messages/en.json`), never written inside a
  component. Add the key in every language at the same time.
- Keys are named by place and meaning: `pricing_title`, `contact_error_email`. Reuse a key only when
  the meaning is the same, not just the words.
- Code, identifiers, comments and commit messages stay in English; only the messages are translated.
- Numbers, dates and money are formatted for the person's language, never glued into a string.
- If the project has a check for hard-coded text, run it before you stop; if it has none and the
  project is small, keep the rule anyway.
- Write only what is true: no invented figures, clients or promises (see honest-copy when present).
