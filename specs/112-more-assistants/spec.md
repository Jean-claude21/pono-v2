# 112 — Plus d'assistants : Copilot, Gemini, Le Chat (lot 4 de la refonte)

**Branche** : `112-more-assistants` · **Décision** : D-116 · **Date** : 2026-12-10

## Pourquoi

Pono marche avec l'IA de la personne, pas avec la sienne (D-101). Claude, ChatGPT, Claude Code et
Codex ne couvrent pas tout le monde : beaucoup codent avec Copilot ou Gemini, d'autres parlent à Le
Chat. La règle validée : un assistant n'est proposé qu'après un vrai essai de connexion.

## Ce qui change

1. **« Tes chats », une ligne par chat** (l'écart de la maquette 111 corrigé) : Claude, ChatGPT,
   Copilot CLI, puis « Un autre assistant » (Cursor, VS Code, Claude Code, Codex, autre). Chaque
   ligne : le logo, relié ou non avec le dernier geste, un bouton qui ouvre les étapes juste dessous.
   La liste des accès donnés reste dessous, les trois plus récents d'abord.
2. **Copilot CLI comme chat** : un bouton crée une clé pour lui et donne la commande
   `copilot mcp add --transport http pono <adresse> --header "Authorization: Bearer <clé>"`.
   **Essai réel le 2026-12-10** : depuis la page, clé créée, commande collée, Copilot CLI a listé les
   7 projets du compte à travers Pono. La configuration de Copilot a été remise comme avant et la clé
   coupée.
3. **Gemini CLI et Copilot CLI comme agents de code dans le sandbox** : une clé collée une fois
   (clé Gemini `AIza…`, jeton GitHub à granularité fine `github_pat_…` avec la permission « Copilot
   Requests »), gardée chiffrée, posée dans la variable de l'agent seulement pour le travail
   (`GEMINI_API_KEY`, `COPILOT_GITHUB_TOKEN`), jamais celle d'un autre agent. Pono installe l'agent
   sur le sandbox la première fois. Ils entrent dans le choix par défaut et les exceptions (111).
4. **Le Chat, Gemini (web) et Gemini CLI comme chats** : les étapes sont écrites, à partir des docs
   officielles.

## Ce qui attend un essai réel avec ton compte

| Assistant                   | Ce qu'il faut                        | Visible dans la console                |
| --------------------------- | ------------------------------------ | -------------------------------------- |
| Copilot CLI (chat)          | —                                    | oui, essayé                            |
| Le Chat                     | ton compte Mistral                   | non, jusqu'à l'essai                   |
| Gemini (web)                | ton compte Google                    | non, jusqu'à l'essai                   |
| Gemini CLI (chat)           | ton compte Google                    | non, jusqu'à l'essai                   |
| Gemini CLI (agent de code)  | une clé Gemini                       | non, sauf pour qui en a déjà gardé une |
| Copilot CLI (agent de code) | un jeton GitHub « Copilot Requests » | non, sauf pour qui en a déjà gardé un  |

Chacun passe visible d'une ligne (`READY_CLIENTS`, `READY`) après son essai.

## Données

Migration `0054_more_agents` : les deux nouveaux agents dans les contraintes de `agent_accounts` et
`projects.coding_agent`. RLS inchangée. API : `POST /v1/agent-accounts/gemini-cli` et
`/copilot-cli` `{token}`, geste de console seulement.

## Preuves

- `agent-shared.test.ts` « Gemini CLI and Copilot CLI, with a key pasted once (112) » : forme de clé
  refusée (jeton classique compris), clés jamais rendues, chaque agent avec sa seule clé, commande
  d'installation et de travail, défaut respecté, jeton d'agent refusé.
- Captures : `chats-*` (bureau, téléphone), `chats-copilot-open-*`, `chats-other-open-*`,
  `copilot-key-made` (clé masquée). Premier jour étape 3 : `specs/111-your-ais/proof/first-day-step3-*`
  (état simulé pour la capture : GitHub et Claude reliés).
