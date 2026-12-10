---
name: sleeping-database
description: 'Let a serverless database (Neon and the like) sleep: no health check or loop that wakes it, webhooks instead of polling, scheduled jobs at most hourly. Use when adding a health route, a job, a queue or a poll.'
metadata:
  family: opinion
  description-fr: 'Laisser dormir une base serverless (Neon et autres) : pas de vérification ni de boucle qui la réveille, des webhooks plutôt que des interrogations, des tâches au plus une fois par heure.'
  author: pono
---

A serverless database costs only while it is awake. One careless loop keeps it awake all month.

- **`/health` never touches the database.** It answers that the process runs. Check the database on a
  separate route (`/health/db`) that only a person or a deploy calls.
- **No loop that reads the database**: no queue polled every few seconds, no `LISTEN` kept open, no
  front-end refresh every few seconds that reaches the database.
- **Webhooks, not polling**: payments, deployments, code host events and providers call you; you do
  not ask them every minute.
- **Scheduled jobs: at most hourly, all on the hour**, grouped in one pass, so the database wakes once.
  In staging, hourly at most, or off.
- **Live views** read the source (a sandbox, a provider) only while a person is looking, never on a
  timer in the background.
- After a deploy, look at the database's compute hours the next day: a jump means something wakes it.
