---
name: safe-migrations
description: 'Write database migrations Pono accepts. Use whenever a change touches the schema.'
metadata:
  family: safety
  description-fr: 'Écrire des migrations de base que Pono accepte. Dès qu’un changement touche le schéma.'
  author: pono
---

- Additive only: create tables and columns, add indexes, add nullable columns or columns with a
  default. Never `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, a narrowing `ALTER ... TYPE`, or a
  `DELETE` without `WHERE`.
- To rename: add the new column, copy, switch the code, and remove the old one later, declared.
- A destruction you really want goes in `pono.yaml` under `release.declared_destructions`, alone in its
  proposal, with the reason.
- Every new table carries its owner's boundary and its access policy in the same migration.
- Migrations reach every database through the hosting's build, never by hand: the build command
  applies them first (`"build": "node scripts/migrate.mjs && vite build"`), with the build's own
  `DATABASE_URL` (production for the production build, development for previews). Applying them in
  the sandbox only reaches the development database; production would answer without its tables.
- A migration runs again without harm (`CREATE TABLE IF NOT EXISTS`, a table of applied files).
