# 117 — Le kit de design des projets

**Branche** : `117-design-kit` · **Décision** : D-121 · **Date** : 2026-12-11

## Pourquoi (analyse avant code)

Les agents écrivent l'interface des projets, souvent plusieurs agents à des semaines d'écart. Sans
règles écrites dans le dépôt, chacun réinvente couleurs, boutons et espacements. Les starters
avaient un seul look, sans nom, et rien ne vérifiait la lisibilité.

Comparaison faite avant de coder : GitHub Spark propose des thèmes génériques réglables ; ChatGPT
(Codex) applique des règles anti « générique » qui vivent dans son skill, pas dans le projet. Aucun
des deux n'écrit ses règles dans le dépôt ni ne propose d'univers pensés pour un type d'app.

| Critère                       | Avant                    | Après                                                                            |
| ----------------------------- | ------------------------ | -------------------------------------------------------------------------------- |
| Les règles visuelles          | nulle part               | `DESIGN.md` dans le dépôt, lu par tous les agents                                |
| Le look                       | un seul, sans nom        | trois univers : `classique` (le look d'avant, par défaut), `nuancier`, `vitrine` |
| Changer de look               | réécrire le CSS          | une ligne dans `src/design/world.css`, proposée en PR depuis Pono                |
| Les noms des valeurs          | propres à chaque starter | jetons communs (`--background`, `--text-muted`, `--accent`…)                     |
| La lisibilité                 | non vérifiée             | `check-design.mjs` en CI : contrastes ≥ 4,5:1 dans chaque univers                |
| Un projet sur une autre stack | rien                     | un `DESIGN.md` de départ proposé (jetons, règles, tests)                         |

Personas : la commerçante (« ma boutique ressemble à toutes les autres » → trois univers, vus en
vraies captures), le développeur (« où sont les couleurs ? » → `src/design/`, un fichier par univers),
l'agent (« quelles règles ? » → `DESIGN.md`, rappelé par `resume_project`), la personne sur une autre
stack (« et moi ? » → un `DESIGN.md` de départ, sans univers à changer).

## Ce qui change

1. **Starters** (boutique, site, tableau de bord, base) : `src/design/worlds/{classique,nuancier,vitrine}.css`,
   `src/design/world.css` qui en choisit un, `DESIGN.md`, `scripts/check-design.mjs` dans `pnpm check`.
   Les mêmes classes servent partout : les trois univers valent pour les quatre starters.
2. **Onglet « Le design »** dans « Fichiers du projet » : la planche des trois univers en vraies
   captures du starter du projet, l'univers actuel marqué, « Choisir cet univers » ouvre une PR qui
   change une seule ligne ; `DESIGN.md` lu en Visuel ou Texte, modifiable par PR.
3. **Au lancement** : `world` dans `POST /v1/launch` et `launch_project`.
4. **Dans le chat** : `resume_project` rend `DESIGN.md` et l'univers, et demande d'en proposer un
   quand il manque.

## Pas fait, dit franchement

- Le UI SDK enveloppé dans les starters et les composants prêts copiés : ils viennent avec les
  fonctionnalités prêtes (125+), où ils servent à quelque chose.
- Le contrôle d'accessibilité dans un vrai navigateur (axe) en CI : aujourd'hui la CI vérifie les
  contrastes des jetons, pas les pages rendues.
- Des univers propres à chaque template : les trois univers sont communs ; on les affinera avec de
  vrais projets et de vraies photos.

## Preuves

- Tests : `design-kit.test.ts` (ligne d'univers, aperçus, `DESIGN.md` de départ, lecture, PR, refus,
  lancement) ; suite API 534 verte ; `pnpm check` vert.
- Starters : `pnpm check` vert en local et en CI ; le contrôle a trouvé un vrai défaut (texte blanc
  sur l'échantillon jaune) corrigé avant fusion. PR fusionnées : `pono-starter-shop#2`,
  `pono-starter-site#2`, `pono-starter-dashboard#2`, `pono-starter-base#1`.
- Réel : dépôt d'essai créé depuis le starter boutique, importé ; « Nuancier » choisi depuis la
  console (PR #1), fusionnée, relue comme univers actuel ; « Vitrine » proposée (PR #2), refermée.
- Captures `proof/` : `design-proposed-desktop`, `design-after-*`, et les starters dans chaque univers
  (`starter-*`).
