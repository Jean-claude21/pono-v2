---
name: app-shape
description: 'The shape of a Pono app, whatever its technology: where the brief, the plan and each feature live, thin routes, one folder per feature with its rules, server code, screens and tests. Use when creating a project, adding a feature or moving code.'
metadata:
  family: opinion
  description-fr: "La forme d'une app Pono, quelle que soit sa technologie : où vivent la fiche, le plan et chaque fonctionnalité ; des routes minces ; un dossier par fonctionnalité avec ses règles, son code serveur, ses écrans et ses tests. Pour créer un projet, ajouter une fonctionnalité ou déplacer du code."
  author: pono
---

Every Pono app has the same shape, so a person or any agent finds things in the same place in every
project. Code is organized by what it does for the person, never by technical layer.

## The shape

```
pono.yaml                the project for Pono (identifiers only; `stack:` says the technology)
AGENTS.md                short instructions every coding agent reads
PRODUCT.md               the brief: for whom, the problem, use cases, must / later / never
.pono/plan.yaml          the plan: phases, tasks, criteria, dates (validated by Pono)
docs/DECISIONS.md        each decision, once
migrations/              versioned SQL, one file per change
src/
  routes/                pages and URLs only: thin, they call features
  features/
    booking/             one folder per feature, named for the person
      README.md          what it does, its rules, the use cases of PRODUCT.md it serves
      domain.ts          pure rules: no network, no database, no provider name
      server.ts          server functions / handlers: check the session, validate, call the domain
      ui/                its components
      booking.test.ts    proof of its behaviour
  platform/              db, auth session, email, payments: adapters and plumbing, no business rule
  design/                tokens, base components (see the design kit)
  content.ts             every visible text (or messages/<lang>.json): never in a component
tests/e2e/               the use cases, end to end
```

## The rules

1. **A route is thin.** It reads the URL, calls a feature, renders its screens. A rule written in a
   route is a rule nobody finds.
2. **A feature is reached through its door.** Another feature imports `features/x/server.ts` or its
   `index.ts`, never its internals. Two features needing the same rule: it moves to the one owning it.
3. **`domain.ts` is pure**: data in, decisions out. A provider's name lives only in `platform/`.
4. **Every server entry checks the session and validates its input** (Zod or the stack's validator).
   Hiding a page protects nothing: the call itself must refuse.
5. **Errors carry a code** the interface translates (`booking.slot_taken`), never a raw message.
6. **Data is isolated per account** (row-level security, or an owner in every query).
7. **Each feature's `README.md` stays under 40 lines** and names the use cases it serves; an agent
   working on it reads that file, not the whole repository.
8. **Small first.** Add `application.ts` (orchestration) and `ports.ts` (interfaces for outside
   services) only when a feature grows past one screen or talks to two providers.

## Pono's stack (`stack: pono`)

TanStack Start alone: server functions for the app, server routes for webhooks. Postgres on Neon
(one branch per environment), SQL written by hand with `pg`, versioned migrations. Umami for visits
(the tag is in `PONO_ANALYTICS_SCRIPT`). Hono only when the app must offer a public API to others.

## Another stack

The shape stays; the names follow the stack's own conventions (`app/` for Next.js routes, a Django
app per feature…). Keep: one folder per feature with its README, thin routes, rules apart from
providers, the brief and the plan at the root. If the repository already has its own conventions
(`AGENTS.md`), they come first.

## Check

`node scripts/check-shape.mjs` (shipped with this skill and in every Pono starter) fails when a feature has no README, when a route
holds SQL, or when a feature imports another's internals. Run it before a pull request.
