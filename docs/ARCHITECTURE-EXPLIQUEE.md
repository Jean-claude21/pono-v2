# L'architecture de Pono, expliquée

> Pour quelqu'un qui ouvre le dépôt pour la première fois (089). La vue de l'auteur est dans
> `ARCHITECTURE.md` ; les choix tranchés dans `DECISIONS.md` ; les menaces dans `MENACES.md`.
>
> **Les schémas** (architecture, trois portes, cycle horaire, vie d'une tâche, sandbox, boucles,
> réveils, ce que la personne reçoit) : ouvrir `schemas/systeme-pono.html` dans un navigateur.

## 1. Ce que fait Pono, en une phrase

Pono est le cadre dans lequel l'IA de la personne travaille sur ses projets : il tient les tâches,
le plan, un serveur de travail (le sandbox) par projet, les garde-fous et la règle de mise en ligne.
L'intelligence reste chez l'assistant de la personne ; Pono ne tient jamais son jeton d'IA.

## 2. Les trois portes

Tout passe par une seule API (Hono, `apps/api`). Elle a trois portes :

| Porte                    | Qui l'utilise                                          | Comment on y entre                                 |
| ------------------------ | ------------------------------------------------------ | -------------------------------------------------- |
| `/v1/*`                  | La console web (`apps/web`)                            | Cookie de session après connexion GitHub           |
| `/mcp`                   | Les assistants (ChatGPT, Claude, Cursor…)              | Jeton `pono_…`, donné par OAuth ou à la main       |
| `/hooks/*`, `/billing/*` | GitHub, le suivi d'erreurs, le sandbox, la facturation | Signature, adresse secrète ou jeton à usage unique |

L'agent lancé par Pono dans le sandbox a sa propre petite porte : `/mcp` avec un jeton de travail
`ponow_…`, qui n'ouvre que les outils extérieurs de la personne, pour une tâche.

## 3. Le chemin d'une demande

```
requête
  ↓  la porte reconnaît qui appelle : un « acteur » (personne, organisation, canal)
  ↓  la fonctionnalité (apps/api/src/features/<nom>) fait le travail
  ↓  withOrganization ouvre une transaction fixée sur l'organisation
  ↓  Postgres applique la RLS : la requête ne voit que les lignes de cette organisation
  ↓  record() écrit le geste au journal, avec son canal et son origine
réponse
```

L'acteur a un **canal** : `console`, `mcp` ou `system` (les tâches de Pono). L'**origine** précise
d'où vient un geste (le nom de l'assistant, l'agent lancé, la boucle) ; elle suit la requête ou le
cycle sans être passée à chaque appel (`platform/origin.ts`).

## 4. Le rangement du code

```
apps/api/src/
  platform/        la base commune : config, base de données, erreurs, secrets, origine
  features/<nom>/  une fonctionnalité : ses routes, ses règles, ses requêtes
    ports.ts       ce dont elle a besoin d'un fournisseur, sans nommer le fournisseur
  infrastructure/providers/   les adaptateurs : GitHub, Netlify, Vercel, Stripe…
  main.ts          branche les adaptateurs réels et démarre
apps/api/migrations/  une migration SQL par changement, avec sa politique RLS
apps/web/          la console (TanStack Start) ; textes dans messages/fr.json et en.json
packages/design/   le système visuel
```

Une règle tient tout : le code des fonctionnalités ne nomme jamais un fournisseur. Il parle à un
port (`CodeHost`, `Hosting`, `SalesReader`…) ; l'adaptateur vit dans `infrastructure/`. Les tests
remplacent les adaptateurs par de faux fournisseurs (`tests/support/app.ts`).

## 5. Les rythmes

La base (Neon) dort quand personne ne s'en sert : rien ne l'interroge en boucle.

| Quand                 | Quoi                                                                       |
| --------------------- | -------------------------------------------------------------------------- |
| À chaque demande      | La console, un assistant ou un webhook                                     |
| Chaque heure          | Le cycle (`operations/index.ts`, `runCycle`), une seule instance à la fois |
| Chaque jour à 6 h UTC | Visites en baisse, alertes de dépendances                                  |
| Le lundi à 6 h UTC    | Le résumé de la semaine (ventes, visites)                                  |
| À l'heure choisie     | Le compte rendu du matin                                                   |

Le cycle horaire, dans l'ordre : forfaits échus, serveurs et minutes, état des projets,
consommation, mises en ligne en cours, retour arrière après une mise en ligne cassée, alertes,
créneaux, boucles (signaux devenus tâches), lancement de l'agent dans un créneau ouvert.

## 6. Une tâche, de bout en bout

1. Une tâche naît : écrite par la personne (console ou chat), ou par une boucle depuis un signal
   (erreur, CI cassée, site en panne). Elle vit sur GitHub ou Linear, au choix du projet.
2. Le plan dit quand elle peut partir (pas avant, pour le, après, créneau, rang).
3. Dans un créneau ouvert, le cycle horaire la lance : Pono prépare le sandbox, écrit
   `.pono/tache.md` (consignes d'abord, ticket clôturé en dernier) et démarre l'agent de la
   personne avec un jeton de travail.
4. L'agent travaille, écrit son rapport ; le sandbox rappelle Pono une fois (webhook à usage
   unique). Pono commit, pousse sur `dev`, vérifie.
5. La tâche arrive dans « À décider » : la personne accepte, renvoie avec un mot, ou remet à plus
   tard, dans la console ou dans son chat.
6. La mise en ligne suit la règle du projet ; la production est vérifiée ; une heure après, la
   boucle « Après la mise en ligne » regarde si elle tient.

## 7. Les tests

Les tests tournent sur un vrai Postgres local (`pnpm db:dev`, port 54340) avec les migrations et la
RLS, jamais sur des simulations de base. `pnpm check` fait types, lint, formatage et construction ;
la suite (`vitest`) passe en CI avant toute fusion.

## 8. Par où commencer

1. `docs/MANDAT.md` et `docs/PRINCIPES.md` : pour qui et les invariants.
2. `apps/api/src/app.ts` : toutes les routes, branchées en un seul endroit.
3. Une fonctionnalité simple : `features/journal/index.ts`.
4. Un test qui la parcourt : `tests/journal.test.ts`.
5. `docs/MENACES.md` avant de toucher à une porte, un jeton ou un webhook.
