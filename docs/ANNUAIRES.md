# Dossier des annuaires de connecteurs (Claude, ChatGPT)

> Préparé avec la spec 098 (D-104). Tant que Pono n'est pas dans ces annuaires, Claude et ChatGPT
> se relient en collant l'adresse (096) ; une fois listé, la personne clique sur « Connecter » et
> autorise, sans rien copier. Les exigences exactes se relisent sur les pages de dépôt le jour où
> on dépose : elles changent.

## 1. Ce que Pono a déjà, vérifié dans le code

| Exigence courante                                              | État                                          | Où                                                     |
| -------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ |
| Serveur MCP distant, en HTTPS                                  | Oui, sur l'adresse de production `/mcp`       | `apps/api/src/features/agents/mcp.ts`                  |
| Connexion par OAuth, avec inscription dynamique du client      | Oui (`/oauth/register`, métadonnées publiées) | `apps/api/src/features/agents/oauth.ts`                |
| Chaque outil annoté (lecture seule, destructif)                | Oui, 64 outils, 64 annotations                | `mcp.ts`                                               |
| Cartes dans le chat (MCP Apps, et format ChatGPT)              | Oui (086)                                     | `apps/api/src/features/agents/app-view.ts`, `cards.ts` |
| Aucun jeton d'IA de la personne gardé par Pono                 | Oui (D-073)                                   | `docs/MENACES.md`                                      |
| Texte d'un ticket traité comme une donnée, jamais une consigne | Oui (089)                                     | `docs/MENACES.md`                                      |

## 2. Ce qui manque, à faire par l'auteur

| Manque                                                                 | Pourquoi c'est bloquant                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| Mise en production de 064 à 098                                        | Les annuaires testent l'adresse publique                 |
| Une page de confidentialité publique                                   | Demandée par les deux annuaires ; Pono n'en a pas encore |
| Une adresse de contact du support                                      | Demandée au dépôt                                        |
| Un compte d'essai pour les relecteurs, avec un projet de démonstration | Les relecteurs se connectent et essaient les outils      |
| Le logo et trois captures                                              | Fiche de l'annuaire                                      |
| Pour ChatGPT : l'organisation vérifiée chez OpenAI                     | Condition du dépôt d'une application                     |

## 3. Le texte de la fiche (à relire avant dépôt)

- **Nom** : Pono
- **En une phrase** : Pono tient tes projets construits par ton assistant : leur état, un sandbox
  pour chaque projet, et une mise en ligne qui attend ton accord.
- **Ce que l'assistant peut faire** : montrer le Bureau et ce qui attend une décision, lancer un
  site depuis un modèle, créer et planifier des tâches, proposer une mise en ligne, lire la
  consommation en minutes.
- **Ce qu'il ne peut pas faire seul** : mettre en production (la personne valide, sauf si elle
  ouvre elle-même la mise en ligne depuis un chat, 087), lire un secret, voir un autre compte.
