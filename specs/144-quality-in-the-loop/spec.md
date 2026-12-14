# 144 — La qualité vérifiée comme la sécurité

## Pourquoi

Le site d'essai « Atelier Fil d'Or », créé depuis le chat en production le 13 décembre, était propre
mais moyen : une colonne étroite, la moitié droite de l'écran vide, aucune image. L'historique de la
conversation montre que Pono avait demandé à l'assistant de lire les skills de design
(design-direction, impeccable) ; il les a sautées, et a suivi seulement les étapes qu'un contrôle
vérifie (textes d'exemple, formulaire, pages légales). Rien ne notait la qualité (D-149).

## Ce qui change

| Avant                                                                  | Après                                                                                        |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| « Lis la skill design-direction » : le contenu n'est pas sous les yeux | Les règles essentielles sont écrites dans la réponse du lancement et de chaque revue de page |
| La revue de page cherche des erreurs (polices, débordement, titre)     | Elle mesure aussi l'image du premier écran et la largeur utilisée sur ordinateur             |
| Personne ne sait quelles skills ont été lues                           | Pono note les skills de design lues et rappelle celles qui manquent                          |
| La mise en ligne ne dit rien de la qualité                             | Elle dit ce que la dernière revue trouve encore, ou qu'aucune revue n'a eu lieu              |

Les nouveaux points sont des avertissements, jamais des blocages : l'assistant corrige, ou le dit à
la personne avant son « oui ».

## Mesures, vérifiées sur de vrais sites (1280 × 800)

| Site             | Image du premier écran | Largeur utilisée | Signalé                                            |
| ---------------- | ---------------------- | ---------------- | -------------------------------------------------- |
| Atelier Fil d'Or | 1 %                    | 55 %             | image et largeur                                   |
| Stripe           | 80 %                   | 100 %            | rien                                               |
| Apple            | 87 %                   | 100 %            | rien                                               |
| Copain Copain    | 0 %                    | 36 %             | image et largeur (signalé à tort : site éditorial) |

Seuils : image sous 12 % du premier écran, largeur sous 60 %. L'en-tête, le menu et le pied de page
ne comptent pas ; un texte compte par l'étendue de ses lignes, pas par sa boîte.

## Grille UX (avant le code)

| Personne    | Moment                              | Attendu                                                                              |
| ----------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| Retoucheuse | Son site est prêt à mettre en ligne | Si la page est pauvre, l'assistant le lui dit avant le « oui », en mots simples      |
| Retoucheuse | Elle n'a pas de photo               | L'assistant propose des photos libres de droits du métier, créditées                 |
| Assistant   | Il écrit ses pages                  | Les règles essentielles sont dans la réponse de Pono, et la revue mesure le résultat |

## Preuves

- `apps/api/tests/quality-144.test.ts` : mesures et seuils, règles présentes, skills lues et
  rappelées, points de la dernière revue (ou aucune revue).
- Mesures relevées sur les quatre sites ci-dessus avec le même code que la capture.
- `proof/desk-atelier-before.webp` : le site d'avant. Le site refait avec cette chaîne est la preuve
  d'après (rapport des tests, hors dépôt).
