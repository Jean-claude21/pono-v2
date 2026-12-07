# 068 — Tâches

- [x] T1 `tasks/states.ts` : états, table des passages, critères ; tests exhaustifs.
- [x] T2 Migration `0031_task_model.sql` : état fin, rapport, durée, coût, commit, journal, mot ; `task_events` avec RLS.
- [x] T3 `transition()` sous verrou de ligne, historique écrit à chaque passage.
- [x] T4 `report_attempt` porte le rapport ; `next_task` prend Prête ou Renvoyée.
- [x] T5 `decideTask` (accepter, renvoyer avec mot, plus tard, reprendre) ; route console et outil MCP `decide_task`.
- [x] T6 À décider : genre `task_to_decide`, rapport et doutes visibles.
- [x] T7 Console : neuf états, colonnes du tableau, Planning, `DecideTask` partagé par À décider et le tiroir.
- [x] T8 Messages fr et en, `pnpm check`, tests, captures.
