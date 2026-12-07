# 070 — Le tiroir de tâche

Décisions : D-074, D-076. Phase B de la feuille de route 2027. S'appuie sur 065 (tiroir), 068 et 069.

## Récits

1. **Décider sans ouvrir GitHub.** Le tiroir d'une tâche montre l'état, le verdict des contrôles, le
   projet et les essais ; dessous, des onglets : Résumé (ce que l'agent a fait, ses doutes, ce qu'il
   n'a pas fait, les critères cochés, sa note, la durée, le commit), Changements (les fichiers du
   commit et leur diff), Contrôles (une ligne par contrôle, les deux captures), Journal de l'agent
   (son lien), Historique (chaque passage, qui, quand, le mot).
2. **Les gestes sont là.** Accepter, Renvoyer avec un mot, Plus tard en bas du tiroir ; ⋯ pour
   ouvrir sur GitHub, redonner une tâche rendue, la mettre plus tard ou la reprendre.
3. **Au téléphone,** le tiroir prend tout l'écran et les boutons restent fixés en bas.
4. **Au clavier,** dans À décider : A accepte, R ouvre le mot pour renvoyer, L met plus tard ; la
   décision suivante vient d'elle-même.
5. **Dans le chat,** `show_task` donne la même tâche en texte complet (diff raccourci), puis
   `decide_task` avec les mots de la personne.

## Exigences

- E1. `GET /v1/projects/:id/tasks/:n` : la tâche, son historique, les fichiers du commit (diff
  coupé à 20 ko par fichier, 100 fichiers au plus).
- E2. La décision tient même quand l'hébergeur de code ne répond pas (le mot sur le ticket est une
  politesse).
- E3. Les captures ne se chargent qu'à l'ouverture de l'onglet Contrôles.
- E4. Aucun texte en dur ; fr et en.

## Hors champ

La carte MCP App de `show_task` (affichage riche dans l'assistant) : le texte complet marche dans
tous les assistants (règle multi-plateforme) ; la carte viendra avec les autres vues MCP. Les
propriétés planning et créneau : 071 et 076.

## Preuves

- `tests/tasks.test.ts` « the task in full (070) » : détail, diff coupé, 404, `show_task`, décision
  sans hébergeur de code.
- `proof/keyboard.json` : trois acceptations au clavier, bureau et téléphone.
- Captures du tiroir (Résumé, Changements, Historique), clair, sombre, téléphone. Les captures du
  tiroir utilisent une réponse d'API simulée dans le navigateur : il n'y a pas d'hébergeur de code
  dans l'environnement local.
