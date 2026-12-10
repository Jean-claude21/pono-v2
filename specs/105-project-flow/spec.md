# 105 — Pono suit le flux du projet : staging d'abord, la CI attendue

**Branche** : `105-project-flow` · **Décision** : D-110

## Pourquoi

Les projets de l'auteur passent par `staging` puis `main`, protégées par GitHub avec une CI
obligatoire. Pono ne connaissait que `dev → production` et n'attendait que ses propres contrôles.

## Ce que livre 105

- **Une branche de passage par projet** (carte « Mises en ligne », champ « Avant la production,
  passer par la branche ») : `dev` est proposé dans cette branche (souvent `staging`). Une fois
  fusionné, Pono propose aussitôt `staging → production`. La règle du projet (Demander, Auto) décide
  à chaque étape. Vide : `dev` va directement en production, comme avant.
- **La CI du projet est un contrôle** (`ci`) : les vérifications GitHub du commit (check runs et
  statuts, sauf celui de Pono). En cours : Pono attend et relit ; rouge : refusé, le flux en échec
  est nommé ; aucune CI : passe.
- Une fusion dans `staging` n'est pas la production : pas de vérification « en ligne », pas de retour
  arrière automatique sur elle.

## Hors de 105

- Une branche par spec (`NNN-slug`) : la tâche reste sur `dev` ; la méthode Spec Kit vient avec les
  skills (106).

## Preuves

- `tests/release-flow.test.ts` : dev → staging fusionné en Auto, proposition staging → main ouverte,
  CI en cours → attente, CI rouge → refus nommé ; lecture de la CI (aucune, verte, en cours, rouge).
