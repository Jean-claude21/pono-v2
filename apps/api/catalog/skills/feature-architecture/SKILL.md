---
name: feature-architecture
description: 'Organize the code by feature, the Pono way: domain, application, adapters behind ports, validated boundaries. Use when creating a module or moving code around.'
metadata:
  family: opinion
  description-fr: 'Ranger le code par fonctionnalité, à la façon de Pono : domaine, application, adaptateurs derrière des ports, entrées vérifiées. Pour créer un module ou déplacer du code.'
  author: pono
---

Code is organized by what it does for the person, not by technical layer.

## The shape

```
src/
  features/
    bookings/              one folder per feature
      index.ts             the routes and the only door other features may import
      application.ts       orchestrates: reads, decides with the domain, calls ports, writes
      domain.ts            pure rules: no network, no database, no provider name, easy to test
      ports.ts             what the feature needs from outside (an interface)
  infrastructure/
    providers/stripe.ts    one adapter per provider, implementing a port
  platform/                db, errors, config, sessions: shared plumbing, no business rule
```

## The rules

- **A feature imports another feature only through its `index.ts`**, never its internals. When two
  features need the same rule, it moves to the one that owns it.
- **`domain` is pure**: it receives data and returns decisions. A provider's name never appears in
  `domain` or `application`; it lives in its adapter, behind a port.
- **Every boundary validates its input** (Zod or the project's validator): routes, webhooks, jobs,
  messages from a queue. Inside, data is trusted.
- **Errors carry a code** the interface can translate (`booking.slot_taken`), never a raw message.
- **Tests sit next to the behaviour they prove**: the domain with plain unit tests, the application
  on a real database, providers replaced by fakes at their port.
- **Data is isolated per account** where the project has accounts (row-level security or an explicit
  owner in every query); a table never ships without it.

## An example, end to end

A person books a slot. `index.ts` validates `{ slotId }`, calls `book(deps, actor, slotId)` in
`application.ts`, which reads the slot, asks `domain.canBook(slot, now)` (pure), calls
`deps.payments.charge(...)` (the port, implemented by `infrastructure/providers/stripe.ts`), writes
the booking and records it in the journal. The test books a slot on a real database with a fake
payment adapter.

If the repository already has its own conventions (its `CLAUDE.md`, `AGENTS.md`), they come first.
