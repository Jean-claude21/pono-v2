# 068 — Le modèle de tâche

Décisions : D-074. Phase B de la feuille de route 2027. S'appuie sur 066 (À décider) et 067 (vues
des tâches).

## Récits

1. **Une tâche a un état clair.** Prête, Planifiée, En cours, Vérification, À décider, Acceptée,
   Renvoyée, Rendue, Plus tard. Une table écrite donne les seuls passages possibles ; tout autre
   geste est refusé (409 `task.move_refused`).
2. **Des critères dans le ticket.** Une section `## Critères` (ou `## Criteria`) en cases à cocher ;
   `add_task` sait l'écrire, Pono la lit et la montre dans le tiroir.
3. **L'agent rend un rapport.** `report_attempt` porte ce qui est fait, les doutes, ce qui ne l'est
   pas, la durée, le commit et le lien vers son journal. Le ticket reçoit ces lignes en commentaire.
4. **Je décide en un geste.** Une tâche faite arrive dans À décider : Accepter, Renvoyer (avec un mot
   obligatoire, qui repart à l'agent et remet les essais à zéro) ou Plus tard. Les mêmes boutons
   vivent dans le tiroir de la tâche et dans l'outil MCP `decide_task`.
5. **Une tâche a une histoire.** Chaque passage écrit une ligne `task_events` (d'où, vers où, quel
   geste, qui, par quel canal, le mot) ; `GET …/tasks/:n/history` la rend.

## Exigences

- E1. Les passages vivent dans un seul module pur (`tasks/states.ts`), testé de manière exhaustive.
- E2. `task_events` a sa politique RLS dans la même migration ; on n'y fait qu'ajouter et lire.
- E3. Renvoyer sans mot est refusé (400).
- E4. Le tableau des tâches suit les états : Prêtes, En cours, À décider, Rendues, Plus tard.
- E5. Aucun texte en dur ; tout en français et en anglais.

## Hors champ

Les contrôles réels après la tâche (069) : en attendant, un essai fait passe Vérification puis
À décider directement. Le tiroir complet avec onglets et `show_task` : 070.

## Preuves

- `tests/task-states.test.ts` : chaque état × chaque geste, critères lus et écrits.
- `tests/tasks.test.ts` « the task model (068) » : un ticket réel (monde de test) traverse tous les
  états, puis son historique est relu.
- Captures clair, sombre, téléphone dans `proof/` : À décider avec Accepter / Renvoyer / Plus tard,
  le mot obligatoire, le Bureau.
