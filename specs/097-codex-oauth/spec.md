# 097 — Codex relié par le navigateur

**Branche** : `097-codex-oauth` · **Décision** : D-103 · **Date** : 2026-12-08

## Pourquoi

La page Assistants demandait à Codex une clé d'accès à créer, copier et poser dans une variable.
Codex sait désormais se connecter par le navigateur : deux commandes, puis « Autoriser ».

## Ce que livre 097

1. Onglet Codex : `codex mcp add pono --url <adresse>`, puis `codex mcp login pono`, chacune
   avec son bouton Copier ; le navigateur s'ouvre sur Pono, la personne autorise.
2. Plus de création de clé dans cet onglet ; la clé manuelle reste plus bas pour les scripts.

## Preuve

Tour réel avec Codex 0.173 contre Pono en local : Codex s'inscrit, la page « Autoriser » de Pono
s'ouvre (`proof/codex-authorize.webp`), Codex répond « Successfully logged in to MCP server »,
`codex mcp list` montre « OAuth ». Le serveur d'essai est retiré, la configuration restaurée.
