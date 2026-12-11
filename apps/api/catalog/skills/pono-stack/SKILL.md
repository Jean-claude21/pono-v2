---
name: pono-stack
description: "Build on Pono's base: Hono, TanStack Start, Postgres on Neon. Use on a project launched from a template."
metadata:
  family: opinion
  description-fr: 'Construire sur la base de Pono : Hono, TanStack Start, Postgres sur Neon. Pour un projet lancé depuis un template.'
  author: pono
---

Replaced by **app-shape** (section « Pono's stack »): read it with `get_skill app-shape`.

In short: TanStack Start alone (server functions, server routes for webhooks), Postgres on Neon with
one branch per environment, SQL by hand with `pg` and versioned migrations, Paraglide or
`src/content.ts` for every visible text, Umami for visits. Hono only for a public API.
