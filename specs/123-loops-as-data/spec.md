# 123 — Les boucles sont des données

## Pourquoi

Après 121 et 122, la personne pouvait écrire ses boucles, mais les 11 boucles de Pono restaient
dans le code : chacune son lecteur, ses textes, son seuil codé en dur. Deux sortes de boucles
coexistaient, et une boucle écrite ne pouvait dire que « une valeur dépasse un nombre ». Le plan
validé (D-126) disait autre chose : une boucle est un chemin, la même donnée pour toutes.

## Ce qui change

| Avant                                                                       | Après                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 11 boucles codées (lecteurs, textes, seuils dans le code)                   | 11 fichiers `apps/api/catalog/paths/*.yaml`, lus comme les boucles de la personne          |
| Une condition écrite : « valeur op nombre »                                 | Quatre sortes : une valeur, un changement, un événement, toutes de plusieurs               |
| Visites et ventes de la semaine : code à part (`visitsDrop`, `proposalsOf`) | Un seul moteur horaire (`runLoops`) lit toutes les boucles à leur rythme et à leur heure   |
| Noms, phrases et tests des boucles dans la console                          | Ils viennent du fichier de la boucle (fr et en) ; la console n'a plus de liste de boucles  |
| Titres des propositions en anglais seulement                                | Chaque boucle dit ce qu'elle lève en deux langues ; À décider et Signaux suivent la langue |
| Le journal gardait sa liste de 7 noms                                       | Il lit les noms des boucles, celles de Pono comme celles de la personne                    |

Rien n'est retiré : les niveaux, seuils, modèles, l'export, le retour arrière et les anciennes
propositions de la semaine (leur historique et leurs gestes) restent.

## Le flux

Fichier ou ligne `loop_paths` ↓ même type `Loop` ↓ moteur horaire : due ? (rythme, heure, jour)
↓ lit les mesures (cache par mesure, projet, fenêtre) ↓ condition vraie : lève le signal de la
boucle, fausse : le ferme ; mesure illisible : ne touche à rien ↓ À décider ou tâche, selon le
niveau. Les événements (panne, CI, déploiement, dépendance, erreur, mise en ligne cassée) restent
levés par leurs sources ; la boucle compte les occurrences.

## Grille UX (avant le code)

Écrans : carte des boucles, panneau « Nouvelle boucle », journal, À décider.

| Personne          | Question                                          | Réponse de l'écran                                                                         |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Boutique en ligne | « Préviens-moi si mes ventes baissent de 30 % »   | Sorte « Un changement » : Ventes, baisse de, 30 %, par rapport à la période d'avant        |
| Développeur       | « Seulement si la CI casse deux fois »            | Sorte « Un événement » : Vérifications échouées, 2 fois ou plus ; pas de rythme à choisir  |
| Personne pressée  | « Mon IA a proposé une condition à deux mesures » | Le lien garde la condition telle quelle, en phrase ; les autres champs restent modifiables |
| Personne prudente | « Qu'est-ce qui va se passer ? »                  | La phrase complète relue avant Valider, quelle que soit la sorte                           |
| Agence            | « D'où vient cette ligne du journal ? »           | Le nom de la boucle, la sienne comme celles de Pono                                        |
| Francophone       | « Pourquoi la proposition est en anglais ? »      | Elle ne l'est plus : la boucle dit ce qu'elle lève en français et en anglais               |
| Téléphone         | « J'écris une boucle depuis mon téléphone »       | Une colonne, la sorte en trois boutons, champs pleine largeur                              |

Critères : un champ = un mot de la phrase ; la sorte change les champs, pas la page ; une mesure
illisible dit l'outil à relier ; Valider fermé tant que la phrase est incomplète.

## Preuves

- `apps/api/tests/paths.test.ts` : changement, événement et condition composée enregistrés ;
  événement inconnu ou événement dans « toutes » refusés ; liste des événements avec leur mesure.
- `apps/api/tests/business.test.ts` : les boucles de la semaine tournent dans le moteur, proposent
  dans leurs mots en deux langues, se règlent et s'appliquent comme toute boucle.
- `apps/api/tests/capabilities.test.ts` : la boucle « Visites en baisse » lue depuis son fichier.
- Suite complète : 72 fichiers, 568 tests passés (4 ignorés). `pnpm check` vert.
- Captures : `proof/map-*.webp` (la carte, boucles lues depuis les fichiers),
  `proof/new-change-*.webp`, `proof/new-event-*.webp`, `proof/from-chat-compound-*.webp`, bureau et
  téléphone.
