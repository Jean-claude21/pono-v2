# 120 — Les modèles de boucles

## Pourquoi

Régler sept boucles une à une est long, et ce qu'on a bien réglé ne se partage pas. Le bilan des
ventes du lundi proposait déjà « ventes à zéro » sans être une boucle : impossible de le faire taire
ou agir. Et dire oui à la même proposition chaque semaine est une corvée.

## Ce qui change

| Avant                                  | Après                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| Le bilan du lundi propose toujours     | Quatre boucles hebdomadaires, avec leur niveau (Observer, Proposer, Agir dans un créneau) |
| Chaque boucle se règle à la main       | Un modèle règle plusieurs boucles d'un coup ; il dit ce qu'il change avant                |
| Les réglages restent dans le compte    | Exporter mes réglages (YAML), importer un fichier                                         |
| Dire oui chaque semaine                | « Toujours faire ça » : la tâche maintenant, la boucle agit ensuite                       |
| L'assistant ne connaît pas les boucles | La carte des boucles liste les modèles ; un lien ouvre le modèle dans Pono                |

## Grille UX (avant le code)

| Personne          | Question                                     | Réponse de l'écran                                                 |
| ----------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Boutique en ligne | « Préviens-moi si je ne vends rien »         | Modèle « Ventes à zéro » : ce qui change, Appliquer                |
| Freelance         | « Je veux le même réglage chez mes clients » | Exporter mes réglages, puis Importer un fichier chez le client     |
| Personne pressée  | « Arrête de me demander, fais-le »           | « Toujours faire ça » sur la carte À décider                       |
| Personne prudente | « Que va faire ce modèle ? »                 | La liste « Boucle : avant → après », rien n'est appliqué sans clic |
| Dans le chat      | « Mets-moi une boucle pour les ventes »      | La carte propose « Ventes à zéro » avec son lien dans Pono         |

## Limites dites franchement

- Les boucles d'objectif (« 10 ventes par semaine ») ne sont pas faites : Pono ne suit pas encore
  un objectif chiffré dans le temps.
- L'accessibilité et la lenteur ne sont pas mesurées en production : il faudrait une source dédiée.
- Un modèle ne crée pas de nouvelle sorte de boucle : il règle celles que Pono sait lire.

## Preuves

- `apps/api/tests/loops.test.ts` : modèles listés et appliqués (journal), export puis import sur un
  autre compte, fichiers refusés (boucle inconnue, « Agir seul » impossible, seuil hors bornes, pas
  du YAML), « Toujours faire ça » sur un signal.
- `apps/api/tests/business.test.ts` : boucle hebdomadaire muette à « Observer », tâche immédiate à
  « Agir dans un créneau », historique et 30 jours, « Toujours faire ça » sur une proposition.
- Captures : `proof/loops-weekly-*.webp`, `proof/template-asked-*.webp`, `proof/decide-*.webp`.
