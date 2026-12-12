# 111 — Tes IA : le chat et l'agent de code, chacun à sa place (lot 3 de la refonte)

**Branche** : `111-your-ais` · **Décision** : D-115 · **Date** : 2026-12-10

## Pourquoi

Deux sortes d'IA travaillent avec Pono et la console les mélangeait : la page « Assistants » parlait
des chats, l'agent de code vivait dans « Outils ». Une personne qui a Claude Code et Codex ne pouvait
pas dire lequel reçoit les tâches, ni garder l'autre pour un projet. Le premier jour ne parlait pas de
l'agent de code. Maquette validée : `pono-strategie/maquette-plan/tes-ia.html`.

## Ce qui change

1. **La page « Tes IA »** (`/agents`, ancien « Assistants ») en deux blocs :
   - **Pour parler à Pono** : les chats reliés (les trois plus récents, les autres repliés), « Relier
     une IA » (Claude, ChatGPT, Claude Code, Codex, VS Code, Cursor, autre).
   - **Pour coder dans le sandbox** : Claude Code et Codex, connectés une fois pour tous les projets.
   - Puis « Plus loin avec ton chat » : routine de nuit, clé manuelle, ce qu'une IA peut faire.
     Rien n'est retiré, tout est rangé.
2. **L'agent par défaut** : « Pour tous les projets, les tâches vont à [agent] ». Seul un agent
   connecté se choisit ; avec un seul, il est utilisé partout.
3. **Les exceptions par projet** : « lectio → Codex ». Ajouter, retirer. Une exception dont l'agent a
   été oublié le dit, et le projet suit le choix par défaut en attendant : rien ne bloque.
4. **La règle du choix**, la même partout (tâche confiée par le chat, routine, plan) : l'agent nommé
   dans la demande, sinon l'exception du projet, sinon le défaut, sinon le premier connecté.
5. **Outils** garde une ligne : « Ton agent de code se connecte sur la page Tes IA », avec le lien.
6. **Le premier jour en quatre étapes** : GitHub, ton chat, ton agent de code, ton premier site.
   L'agent de code ne bloque jamais le premier site : la phrase à dire au chat est proposée à côté.
7. **Chaque assistant a son vrai logo** : Claude, ChatGPT, Claude Code, Codex, Cursor, Copilot,
   Le Chat, Gemini, Windsurf (Simple Icons, CC0). Une IA au nom inconnu a une icône neutre, jamais une
   lettre. Le bloc « Ton IA » du plan prend le logo de son chat quand le nom le dit.
8. **Dans le chat** : `hand_task` dit de laisser l'agent vide pour que le choix de la personne
   s'applique ; le plan de `show_project` met en premier l'agent qui recevra les tâches du projet.

## Données

Migration `0053_agent_choice` : `agent_accounts.is_default` (un seul par organisation, index unique
partiel) et `projects.coding_agent` (`claude-code` ou `codex`, ou vide). RLS inchangée sur les deux
tables. Nouveaux codes du journal : `agent.default_changed`, `agent.exception_changed`.

API : `GET /v1/agent-accounts` rend aussi `exceptions` ; `PUT /v1/agent-accounts/default`
`{agent}` ; `PUT /v1/projects/:id/coding-agent` `{agent | null}`. Les deux sont des gestes de
console : un jeton d'agent est refusé.

## Preuves

- `apps/api/tests/agent-shared.test.ts` « which agent gets the tasks (111) » : sans choix, le premier ;
  le défaut ; l'exception gagne ; un agent oublié est passé sans bloquer ; retour au défaut ; un jeton
  d'agent ne peut ni choisir ni nommer ; refus d'un défaut non connecté (409).
- `journal-labels.test.ts` : les deux nouveaux codes ont leurs mots.
- Captures (`proof/`) : `tes-ia-top-*`, `tes-ia-code-*` (bureau et téléphone), `agent-choice-form`,
  `agent-choice-saved` (Codex par défaut, pono-proof → Claude Code), `plan-agent-exception` (le plan
  met Claude Code en premier pour ce projet), `outils-pointer`, `first-day-*`, `first-day-step3-*` (état simulé pour la capture : GitHub et Claude reliés, ajoutée au lot 112).
