# 086 — Chaque geste dans chaque chat

**Phase G · L'entrée et les chats.** Décision : D-092. Branche : `086-every-gesture-in-chat`.

## But

Voir, décider et planifier depuis n'importe quel assistant, sans ouvrir la console.

## Parcours

1. « Qu'est-ce qui m'attend ? » → `whats_waiting` : la carte « À décider », une phrase par chose ;
   une tâche à décider porte « Accepter » et « Plus tard ».
2. « Montre-moi le Bureau » → `show_desk` : À décider, Pendant ton absence, les projets et leur
   état, « Pour que ça avance sans toi ».
3. « Montre la tâche 9 » → `show_task` : la tâche, ses critères, son essai, ses boutons.
4. « Qu'est-ce qui est prévu ? » → `show_planning` : les 7 prochains jours, ce que l'agent prendra
   ensuite, les créneaux et les pauses.
5. Un bouton de carte appelle l'outil MCP déjà existant (`decide_task`), avec les mêmes droits.

## Exigences

- FR-1 Chaque outil rend le texte complet (JSON) **et** une carte (`structuredContent.card`) :
  un assistant sans cartes garde tout (D-073, multiplateforme).
- FR-2 Une seule vue de carte, autonome, déclarée en ressource MCP Apps (`ui://pono/card.html`) et
  en modèle ChatGPT (`ui://pono/card.skybridge.html`).
- FR-3 Les boutons passent par l'appel d'outil de l'hôte ; une carte n'a aucun droit propre.
- FR-4 Le Bureau et le planning viennent des mêmes fonctions que la console (`deskView`,
  `planningView`) : un seul calcul.
- FR-5 Guides de connexion pour VS Code (Copilot), Cursor et « autre assistant » à l'accueil.

## Preuve

- `apps/api/tests/chat-cards.test.ts` (3) : texte et carte ensemble, boutons Accepter et Plus
  tard, ressource de la vue lisible ; `mcp.test.ts` : budget d'outils à 63.
- Captures dans `proof/` : cartes Bureau, tâche, planning en clair et sombre ; guides VS Code et
  Cursor au bureau et au téléphone.
- **Preuve réelle en attente** : le même parcours (voir, décider, planifier) dans ChatGPT,
  Claude, VS Code et Cursor, avec les comptes de la personne.
