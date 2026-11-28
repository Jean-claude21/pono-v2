# 034 — Des mises en ligne fiables

Décision : D-048. Origine : le premier tour réel par MCP sur la production, le 2026-11-28.

## Récits

1. **Livrer deux fois.** Ma deuxième mise en ligne passe comme la première, et les suivantes aussi.
2. **Revenir en arrière.** Je reviens à la version précédente, Pono me dit laquelle est en ligne, et
   le bouton n'apparaît que s'il y a une version à remettre.
3. **Savoir que c'est en ligne.** Une mise en ligne validée n'est finie que quand la production la
   sert ; si la construction échoue, je suis prévenu.
4. **Ne jamais publier la démo.** Le site de production d'un projet lancé depuis un modèle attend ma
   première mise en ligne validée, et la production est protégée dès sa création.
5. **Comprendre un refus.** Quand un service refuse, je sais lequel, pourquoi, et quoi faire.
6. **Savoir ce qui manque.** Mon IA me dit qu'il faut une clé d'emails avant que le formulaire de
   contact ne marche.

## Preuves

- Tests : `release-flow`, `releases`, `workshop`, `operations`.
- Réelle : `scripts/release-live.ts` après le déploiement.
