# 080 — Une autre source de tâches : Linear

**Phase E · Les outils.** Décision : D-086. Branche : `080-linear-tasks`.

## But

Prouver que les tâches ne sont pas liées à GitHub : un projet garde ses tâches dans une équipe
Linear, et tout ce qui lit ou écrit une tâche (console, routine, MCP, Planning) passe par cette
source.

## Parcours

1. Connexions : « Suivi des tâches » propose Linear, connecté par une clé personnelle.
2. Réglages du projet, carte « Source des tâches » : aujourd'hui, et la nouvelle source (issues
   GitHub du dépôt, ou une équipe Linear parmi celles que la clé voit).
3. « Déplacer les tâches ouvertes » (activé par défaut) puis « Changer de source » : les tâches sont
   créées dans Linear avec un lien vers l'ancienne ; sur GitHub, un mot puis la fermeture.
4. Les tâches s'affichent avec la référence Linear (« PRO-12 ») ; une tâche ajoutée va dans Linear ;
   la routine prend sa tâche dans Linear ; les comptes rendus s'écrivent en commentaire Linear.

## Exigences

- FR-1 Une seule source lue à la fois ; aucune copie gardée par Pono.
- FR-2 Le déplacement crée, commente et ferme ; le plan suit ; le nombre déplacé est dit.
- FR-3 Refus du déplacement pendant qu'une tâche est programmée, en cours ou en contrôle.
- FR-4 Console seulement ; journal `tasks.source_changed` avec le nombre déplacé.
- FR-5 Isolation par organisation.

## Preuve

- `apps/api/tests/task-source.test.ts` (3) avec un outil de suivi en mémoire : déplacement, lecture,
  ajout, routine, retour à GitHub, refus.
- Captures `proof/` : la carte et la liste avec les références Linear.
- Preuve réelle avec Linear : en attente d'une clé Linear de l'auteur (T7).
