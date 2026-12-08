# 088 — Journal, réglages, consommation

**Phase H · Finition et preuve.** Décision : D-094. Branche : `088-journal-settings-usage`.

## But

Savoir d'où vient chaque geste, trouver chaque réglage à sa place, lire le mois en trois lignes.

## Parcours

1. Journal : chaque ligne dit d'où elle vient : « dans la console », « par Claude » (le nom de
   l'assistant connecté), « par l'agent lancé par Pono », « boucle « CI cassée » », « par Pono ».
   Filtres : Gestes (tout sauf les relevés de Pono), Console, Chats, Agent, Boucles, Relevés de
   Pono ; un projet ; « Plus ancien » charge la page d'avant.
2. Réglages en sections, dans l'ordre où on les cherche : Créneaux, Règles et boucles,
   Permissions, Compte rendu, Apparence, Consommation, Forfait, Sandboxes. Les assistants connectés
   restent dans Outils.
3. Permissions : « Mise en ligne depuis un chat » (087) et ce qu'une IA ne fait jamais.
4. Apparence : thème (clair, sombre, système) et langue.
5. Consommation : « Ce mois-ci, en trois lignes » : Pono (le forfait et son prix), Sandbox
   (minutes sur le plafond), Agent (jetons comptés, payés chez le fournisseur d'IA de la personne).

## Exigences

- FR-1 L'origine est portée par la requête ou le cycle (assistant, agent, boucle) : chaque ligne
  écrite dedans la reçoit, sans la passer à chaque appel.
- FR-2 Les filtres se font en base (index par canal), par pages de 50.
- FR-3 Aucune action du journal sans libellé (15 libellés ajoutés).

## Preuve

- `apps/api/tests/chat-cards.test.ts` : une tâche ajoutée par un assistant « Cursor » est notée
  `chat:Cursor` ; filtres Chats et Console ; page suivante.
- `apps/api/tests/loops.test.ts` : la tâche faite par la boucle et sa ligne portent
  `loop:site_down`.
- Captures dans `proof/` : Journal (gestes, chats), Permissions, Compte rendu, Apparence,
  Consommation ; bureau clair et sombre, téléphone.
