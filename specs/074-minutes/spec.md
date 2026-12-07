# 074 — Minutes, plafond et jetons

Décisions : D-040, D-041, D-077, D-080. Phase C de la feuille de route 2027.

## Récits

1. **Je sais ce que je consomme** : minutes de sandbox du mois, ce qu'il en reste, par projet, par
   jour, par origine (créneaux, chat, console), et les jetons des agents que Pono lance.
2. **Je ne dépasse jamais ce que j'ai choisi** : mon plafond de minutes (et de jetons si je veux),
   pour le compte ou par projet. À 80 % je suis prévenu ; à 100 % Pono s'arrête et me le dit.
3. **Je vois la même chose partout** : tuile « Ce mois » du Bureau, page Consommation, tiroir de la
   tâche (ses minutes et ses jetons), et « Pono, où j'en suis ? » dans mon assistant.
4. **L'opérateur fixe les minutes de chaque forfait** dans l'administration.

## Exigences

- E1. Tables `usage_minutes` et `budgets` avec RLS dans la même migration (0035) ; minutes du forfait
  dans `plan_offers` ; jetons dans `task_runs`.
- E2. Comptage aux changements d'état et au relevé horaire seulement ; aucune interrogation entre deux.
- E3. À 100 % : aucun lancement, `next_task` refuse avec la raison « budget », sandboxes en veille au
  cycle, réveil refusé (402 `minutes.reached`).
- E4. Pas de nouvel outil MCP : `read_usage` porte les minutes, `show_task` les minutes et jetons de
  la tâche, `whats_waiting` les décisions.
- E5. Textes fr et en ; la limite des jetons est dite franchement.

## Hors champ

Les packs de minutes (prix à fixer par l'auteur) ; la lecture du temps éveillé chez le fournisseur.

## Preuves

- `apps/api/tests/minutes.test.ts` (7) : découpe à minuit UTC ; seuils 80 et 100 % ; jetons de
  Claude Code et de Codex ; 30 minutes éveillé comptent 30, un endormissement seul compte au plus
  le délai de veille, rien n'est compté endormi, réveil et veille par la personne ; plafond atteint
  qui prévient, endort, refuse le réveil, ne lance rien, puis repart quand la personne le relève ;
  plafond d'un projet qui n'arrête que lui ; le Bureau et la Consommation donnent le même chiffre,
  et un autre compte ne voit rien.
- `apps/api/tests/jobs.test.ts` : jetons reçus par le webhook rangés avec la tâche ; **dans un vrai
  shell Linux (CI)** : lancement, fichier `.pid`, rappel unique avec rapport et jetons, suivi en
  direct, et Arrêter qui ne laisse rien de la session (agent sous `timeout` compris).
- Captures clair, sombre, téléphone dans `proof/` (données de démonstration locales).
- **Pas encore de mesure sur un vrai sandbox** de 30 minutes : même attente que 072.

## Corrigé au passage (073)

- Le fichier `.pid` était écrit sans le numéro du travail (`$J` n'existait pas dans le `sh -c`).
- Arrêter ne visait que le groupe du `sh` ; `timeout` met l'agent dans son propre groupe : Arrêter
  termine désormais toute la session ouverte par `setsid`.
