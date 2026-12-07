# 069 — Les contrôles après la tâche

Décisions : D-074, D-076. Phase B de la feuille de route 2027. S'appuie sur 068 (le modèle de
tâche) et 049 (`verify`).

## Récits

1. **Pono vérifie avant de me demander.** Un essai « fait » passe par Vérification : le verdict
   `verify` pris pendant l'essai et les critères du ticket. Vert : la tâche arrive dans À décider.
2. **Le rouge ne m'atteint jamais.** Un contrôle rouge renvoie la tâche à la routine avec ce qui a
   échoué (dans l'historique, le ticket et la réponse à l'agent) ; épuisée, elle m'est rendue.
3. **L'agent sait quoi faire.** Sans verdict sur un projet avec sandbox, `report_attempt` répond
   « Vérification » et demande `verify` ; la fin de `verify` fait avancer la tâche.
4. **Je vois les contrôles.** Le tiroir de la tâche montre une ligne par contrôle (passé, échoué, à
   améliorer, non vérifié) et le détail de ce qui a échoué ; les deux captures restent avec la tâche.

## Exigences

- E1. Le jugement est pur (`tasks/checks.ts`) et testé.
- E2. Un nouvel essai efface le verdict et les contrôles du précédent.
- E3. Les captures ne sortent que par `GET …/tasks/:n/shots`.
- E4. Aucune interrogation en boucle : c'est `verify` qui déclenche.

## Hors champ

Le tiroir complet (onglets, captures avant et après, `show_task`) : 070.

## Preuves

- `tests/tasks.test.ts` « the checks after the task (069) » : critère ouvert → repart ; projet avec
  sandbox → Vérification, verdict rouge → repart, verdict vert pendant l'essai → À décider avec ses
  deux captures, historique complet ; jugement pur.
- Captures clair et sombre du bloc Contrôles (`proof/`).
