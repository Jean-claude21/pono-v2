# 128 — Le Plan déduit des outils réels

## Pourquoi

Le Plan du projet (110) dessinait les outils inscrits pour le projet, et une liste fixe dans le code
disait lesquels « nourrissent » les boucles (visites, erreurs, paiements). Depuis 123 et 124, les
boucles et les outils sont des données : le Plan doit montrer ce que le projet lit vraiment (D-126,
étape 6 : « blocs déduits des outils et usages réels, boucles comprises »).

## Ce qui change

| Avant                                                         | Après                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Outils inscrits pour le projet seulement                      | Aussi les outils que ses boucles lisent : outil déclaré, outil relié de la sorte, ou sorte |
| Une liste fixe disait qui nourrit les boucles                 | Un outil nourrit les boucles qui le lisent ; son panneau les nomme                         |
| Au plus 3 outils reliés aux boucles, 4 autres, le reste caché | La surface grandit d'une rangée : tous les outils sont dessinés                            |
| Le bloc Boucles donnait un nombre                             | Il nomme chaque boucle avec son niveau, et les objectifs du projet (126)                   |
| La carte du chat avait la même liste fixe                     | Elle suit la même règle                                                                    |

## Grille UX (avant le code)

Écran : Plan du projet (surface et Liste), panneau d'un bloc, carte Plan du chat.

| Personne           | Question                               | Réponse de l'écran                                                            |
| ------------------ | -------------------------------------- | ----------------------------------------------------------------------------- |
| Fondatrice         | « Qu'est-ce qui surveille mon site ? » | Les outils reliés aux Boucles par « nourrit », chacun nommé                   |
| Développeur        | « Pourquoi PageSpeed apparaît ? »      | Panneau : « Nourrit : Site lent, Accessibilité faible », et « Relier »        |
| Personne neuve     | « Que manque-t-il ? »                  | Sorte seule en pointillés (Ventes, Suivi d'erreurs), lien vers Outils         |
| Personne qui règle | « Quelles boucles, à quel niveau ? »   | Panneau Boucles : chaque boucle et son niveau, puis les objectifs             |
| Téléphone          | « Je lis mon plan »                    | Vue empilée : chaque outil sous les étapes, avec « nourrit » ou « pas relié » |

## Preuves

- `apps/api/tests/plan-tools.test.ts` : outil relié d'une sorte, outil déclaré, sorte seule ;
  hébergement et Pono exclus ; outils en vigueur gardés avec ce qu'ils nourrissent ; boucle écrite
  par la personne sur une mesure déclarée.
- Suite complète verte (77 fichiers, 589 tests), `pnpm check` vert.
- Captures : `proof/plan-desktop.webp`, `proof/plan-loops-desktop.webp` (panneau Boucles),
  `proof/plan-tool-desktop.webp` (panneau PageSpeed), `proof/plan-phone.webp`.
