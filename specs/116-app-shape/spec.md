# 116 — La forme d'une app Pono

**Branche** : `116-app-shape` · **Décision** : D-120 · **Date** : 2026-12-11

## Pourquoi (analyse avant code)

Deux skills (`pono-stack`, `feature-architecture`) disaient chacun une partie de la forme d'une app, et
les trois starters ne la suivaient pas (`src/server/`, `src/lib/`). Quinze templates n'avaient aucun
code de départ : leur serveur de développement n'avait rien à lancer. Rien ne vérifiait la forme.

| Critère                         | Avant                        | Après                                                             |
| ------------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| La forme, pour un agent         | deux skills qui se recoupent | un skill `app-shape`, indépendant de la stack                     |
| Les starters                    | `src/server/`, `src/lib/`    | `src/features/<nom>/` avec README, `src/platform/`, `src/design/` |
| Les 15 templates sans starter   | dépôt vide, rien à lancer    | `pono-starter-base` : TanStack Start, une page, la forme, la CI   |
| La vérification                 | aucune                       | `scripts/check-shape.mjs` + CI `pnpm check` à chaque PR           |
| Ce que Pono fait selon la stack | non dit                      | bloc « Avec ta stack » dans « Le projet », selon `stack:`         |

Personas : la créatrice (« Pono saura-t-il quoi faire de mon projet ? » → « Avec ta stack » le dit,
sans promettre ce qui n'existe pas), le développeur (« où va ce code ? » → `AGENTS.md` et le README de
chaque fonctionnalité), l'agent (« je range où ? » → `app-shape`, et la CI le refuse s'il range mal),
la personne sur une autre stack (« suis-je exclue ? » → la forme s'applique avec ses conventions).

## Ce qui change

1. **Skill `app-shape`** : une fonctionnalité par dossier avec un README court, routes minces, règles
   (`domain.ts`) à part des fournisseurs (`src/platform/`), fiche et plan à la racine. La stack de
   Pono (TanStack Start, Postgres, Hono seulement pour une API publique), puis les autres stacks.
   `pono-stack` et `feature-architecture` restent et renvoient vers lui ; les templates utilisent
   `app-shape`.
2. **Le script de forme** (`scripts/check-shape.mjs`, livré avec le skill) refuse : un fichier de
   départ absent (`pono.yaml`, `AGENTS.md`, `PRODUCT.md`, `.pono/plan.yaml`), une fonctionnalité sans
   README ou avec un README de plus de 40 lignes, du SQL dans une route, une fonctionnalité qui
   importe l'intérieur d'une autre.
3. **Les trois starters remis dans la forme** (boutique : catalogue, panier, commandes,
   administration ; site : contact ; tableau de bord : tableau), avec `PRODUCT.md`, `.pono/plan.yaml`,
   `stack: pono`, `pnpm check` et la CI.
4. **`kete-africa/pono-starter-base`** : le squelette pour les 15 templates sans starter.
5. **« Avec ta stack »** dans l'onglet « Le projet » : ce que Pono fait sur sa stack, ce qu'il fait
   sur toute stack, ce qu'il ne fait pas ailleurs, ou l'invitation à dire la stack.

## Preuves

- Starters : `pnpm check` vert en local et en CI sur GitHub (boutique, site, tableau de bord, base) ;
  le script refuse bien un import croisé et du SQL dans une route (essai en local).
- PR des starters fusionnées : `pono-starter-shop#1`, `pono-starter-site#1`,
  `pono-starter-dashboard#1`.
- Réel : `stack: pono` proposé depuis Pono sur `pono-devloop-probe` (PR #4), fusionné, puis relu.
- Tests : suite API verte (le skill `app-shape` et son script existent, un projet lancé l'a actif).
- Captures `proof/` : `stack-pono-desktop`, `stack-pono-phone`.
