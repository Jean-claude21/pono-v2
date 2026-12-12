# 126 — Des objectifs chiffrés

## Pourquoi

Les boucles réagissent à un seuil, mais rien ne disait où la personne veut aller. Le plan validé
(D-126, étape 5) prévoit des objectifs : une cible sur une période, avec le chemin parcouru.

## Ce qui change

| Avant                                 | Après                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Des seuils qui déclenchent une boucle | Aussi des objectifs : « au plus 0 faille d'ici le 31 janvier », sur n'importe quelle mesure |
| Rien ne disait si l'on avance         | Chaque objectif montre le départ, la valeur du jour, le chemin fait et le temps écoulé      |
| Le plan remis aux assistants          | Il porte aussi les objectifs du projet                                                      |

Les mesures viennent du catalogue (123) et des outils déclarés (124) : aucun objectif n'est écrit
dans le code. Pono lit chaque objectif une fois par jour, au passage horaire, avec les mêmes
lectures que les boucles. Le jour où la cible est tenue est écrit au journal (`goal.reached`).

États : pas encore lu, dans les temps, en retard (le temps passé dépasse le chemin fait de plus
d'un quart), atteint, manqué.

## Grille UX (avant le code)

Écran : onglet Visites du projet, carte « Objectifs », en tête.

| Personne          | Question                            | Réponse de l'écran                                                             |
| ----------------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| Fondatrice        | « Je veux 0 faille fin janvier »    | « Fixer un objectif » : mesure, au plus, 0, date ; une ligne claire ensuite    |
| Développeur       | « Où en est-on ? »                  | Départ, valeur du jour, % du chemin, % du temps écoulé, une barre              |
| Personne pressée  | « Est-ce que ça va ? »              | Un état en un mot : Dans les temps, En retard, Atteint, Manqué                 |
| Personne prudente | « Le chat peut-il m'en fixer un ? » | Non : seule la personne fixe un objectif, le chat peut en parler               |
| Mesure illisible  | « Pourquoi cette mesure manque ? »  | Seules les mesures que Pono sait lire sont proposées ; l'API refuse les autres |
| Téléphone         | « Je regarde mes objectifs »        | Titre, état, barre et faits l'un sous l'autre, pleine largeur                  |

## Preuves

- `apps/api/tests/goals.test.ts` : départ lu à la création, chemin fait et jour atteint journalisé ;
  refus d'une date passée, d'une mesure illisible et d'un objectif fixé depuis le chat ; retrait et
  état « en retard » ; chemin dans les deux sens.
- Suite complète verte (75 fichiers, 583 tests), `pnpm check` vert.
- Captures : `proof/goal-form-desktop.webp` (le formulaire), `proof/goals-*.webp` (un objectif
  atteint), bureau et téléphone.
