# 109 — Corrections de clarté (lot 1 de la refonte)

**Branche** : `109-ux-fixes` · **Décision** : D-113 · **Date** : 2026-12-10

## Pourquoi

L'audit du 2026-12-10 (personas : fondatrice débutante, développeur, auteur multi-projets, agence,
téléphone) a relevé quatre défauts qui gênent dès le premier jour, sans attendre la nouvelle
navigation.

## Ce qui change

1. **Le journal parle en mots** : `tool.dropped`, `agent.shared`, `agent.forgotten` et
   `release.branch_changed` s'affichaient tels quels. Un test de garde lit chaque code écrit au
   journal par l'API et échoue s'il n'a pas de libellé dans la console.
2. **Le Bureau ne montre que tes projets** : un compteur de base de données est lu pour toutes les
   bases du compte du fournisseur ; seules celles d'un projet Pono (nom ou référence de base)
   arrivent dans À décider. La page Usage les montre toujours toutes.
3. **L'agent de code se connecte de partout** : sans projet ouvert, Pono choisit un sandbox (l'éveillé
   d'abord, sinon le plus récent), le réveille s'il dort, et ouvre la connexion de l'agent. Sans
   aucun sandbox, il le dit (`agent.no_sandbox`). Toujours depuis la console seulement.
4. **Les messages ne renvoient plus à « l'onglet Sandbox »** : l'erreur d'une tâche sans agent et
   la consigne donnée aux chats renvoient à la page Outils.
5. **Une seule liste de serveurs officiels** : « Tes serveurs MCP » ne répète plus la liste ; une
   ligne renvoie à « Tous les outils », et le formulaire garde l'ajout par adresse.

## Preuves

- `apps/api/tests/journal-labels.test.ts` : chaque code du journal a ses mots.
- `apps/api/tests/versions.test.ts` : une alerte de base d'un autre projet n'arrive pas dans À décider.
- `apps/api/tests/agent.test.ts` : connexion sans projet, sandbox réveillé, refus sans sandbox et
  depuis un chat.
- `proof/` : Outils (carte de l'agent, serveurs MCP), Journal, À décider — desktop et téléphone.
  À décider passe de 7 à 3 éléments sur le compte local (alertes Neon de cresco, dym, struo écartées).
