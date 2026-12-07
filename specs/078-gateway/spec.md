# 078 — Les MCP branchés dans Pono, et la passerelle

Décisions : D-073, D-084. Phase E de la feuille de route 2027.

## Récits

1. **J'ajoute mon serveur MCP** (Sentry, Linear, le mien) par son adresse ; je l'autorise chez lui,
   ou je colle une clé. Pono la garde ; je ne la redonne jamais à un agent.
2. **Je choisis ce que l'agent peut en faire** : lire, proposer, agir.
3. **L'agent lancé par Pono et mes chats s'en servent** par Pono, sans voir de clé.
4. **Je décide des appels proposés** dans À décider.
5. **Le jeton de l'agent meurt avec sa tâche.**

## Exigences

- E1. Migration 0038 : `outside_servers`, `work_tokens`, `outside_proposals`, RLS ; recherche du
  jeton par une fonction du propriétaire qui ne lit que les jetons.
- E2. OAuth avec enregistrement dynamique ; sinon clé scellée ; renouvellement du jeton.
- E3. `list_outside_tools`, `use_outside_tool` ; droits ; données marquées ; journal avec la tâche.
- E4. Jeton de travail créé au lancement, révoqué à la fin ; dans l'environnement, jamais sur le
  disque ; `--mcp-config .pono/mcp.json` pour Claude Code.
- E5. Écran Outils (« Tes serveurs MCP ») et décision « Appel proposé » ; fr et en.

## Preuves

- `apps/api/tests/gateway.test.ts` (6) sur vraie base, contre un serveur MCP en mémoire :
  clé vérifiée et jamais rendue ; lecture marquée comme donnée et journalisée ; action refusée en
  « Lire », proposée puis faite après accord en « Proposer », faite en « Agir » ; OAuth avec
  enregistrement dynamique et PKCE ; jeton de travail limité à la passerelle, avec la tâche au
  journal, refusé une fois révoqué et après trois heures ; aucun jeton dans les fichiers écrits.
- Captures (réponses simulées, sans serveur MCP en local) dans `proof/`.
- **Reste, avec un compte réel** : l'agent d'un vrai sandbox lit les erreurs Sentry par la
  passerelle ; recherche d'un jeton sur le disque du sandbox après la tâche.
