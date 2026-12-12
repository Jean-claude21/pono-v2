# 121 — Une boucle est une donnée : mesures, chemins, moteur

## Pourquoi

Pono avait onze boucles écrites dans le code. Une personne qui relie ses outils doit pouvoir dire
ce qu'elle veut surveiller, avec ses mots, et Pono doit boucler dessus sans qu'on écrive une ligne
de code par boucle. Cette spec pose le socle : les mesures déclarées, le chemin stocké, le moteur
qui le lit. Écrire le chemin avec ses mots (chat et console) est la spec suivante (122).

## Ce qui change

| Avant                                          | Après                                                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| Onze boucles fixes                             | Les onze, plus les chemins écrits par la personne, sur la même carte                |
| Ce que Pono lit est caché dans chaque boucle   | Un catalogue de mesures : source, façon de lire (MCP, API, agrégateur, Pono), unité |
| Une nouvelle boucle demande du code            | Un chemin : mesure, projets, fenêtre, condition, rythme, critères                   |
| Sortes de signal et de connexion fermées       | Ouvertes : un outil ou un chemin ajoute la sienne                                   |
| Rien ne dit si Pono sait lire une demande      | Refus clair : « relie d'abord l'outil qu'elle demande », avec la source             |
| L'effet n'est mesuré que par certaines boucles | Chaque chemin ferme son signal seul quand la condition ne tient plus                |

## Grille UX (avant le code)

| Personne          | Question                                      | Réponse                                                                         |
| ----------------- | --------------------------------------------- | ------------------------------------------------------------------------------- |
| Freelance         | « Préviens-moi quand des tâches m'attendent » | Chemin « Tâches à valider atteint 1 », source Pono, sur la carte                |
| Boutique en ligne | « Aucune vente sur 7 jours »                  | Refusé tant que l'outil de paiement n'est pas relié, avec la source à relier    |
| Personne prudente | « Que fera cette boucle ? »                   | La fiche : Quand, Alors, Jusqu'où (borné), Sur, le circuit                      |
| Agence            | « Seulement sur ce client »                   | Le chemin porte ses projets ; la fiche dit « 1 projet choisi »                  |
| Tout le monde     | « Je n'en veux plus »                         | « Supprimer cette boucle » : ses signaux ouverts se ferment, ses tâches restent |
| Dans le chat      | « Quelles boucles tournent ? »                | La carte des boucles parle du chemin avec sa propre phrase                      |

## Limites dites franchement

- La personne ne peut pas encore écrire un chemin elle-même dans la console ou le chat : l'API
  existe (`POST /v1/loops/paths`), l'écran et la phrase → chemin viennent en 122.
- Les mesures lues par le MCP de chaque outil, la vitesse, l'accessibilité et les objectifs chiffrés
  viennent en 123. Aucun agrégateur n'est relié ; sa règle (« Proposer » au plus) est déjà codée.
- Un chemin n'est pas dans les modèles de boucles exportés : il appartient à son compte.

## Preuves

- `apps/api/tests/paths.test.ts` (base réelle) : catalogue et disponibilité ; refus (mesure
  inconnue, illisible avec sa source, entrée invalide, projet inconnu) ; chemin stocké à
  « Proposer », borné ; le moteur ouvre, propose, puis ferme seul ; « Agir dans un créneau » fait
  une tâche avec les mots de la personne ; suppression ; sortes ouvertes acceptées, mal formées
  refusées.
- `apps/api/tests/loops.test.ts`, `handover.test.ts`, `business.test.ts` : verts, inchangés.
- Captures : `proof/map-*.webp` (le chemin sur la carte, source Pono), `proof/written-loop-*.webp`
  (sa fiche, bureau et téléphone).
