# 096 — Coûts dans Administration, relier en un clic, outils par MCP

**Branche** : `096-one-click-connect` · **Décision** : D-102 · **Date** : 2026-12-08

## Pourquoi

Trois corrections demandées par l'auteur après 095 :

1. Aucun coût pour une personne : des montants restaient (Bureau de l'administrateur, page des
   sandboxes, projet, créneaux). Les coûts sont dans la section Administration, seulement.
2. Relier Claude ou ChatGPT doit se faire en cliquant, pas en lisant des étapes.
3. La plupart des outils ne se reliaient que par clé API ; le MCP du fournisseur doit venir
   d'abord, la clé en secours.

## Grille par écran

| Écran               | Question                      | Avant                               | Après                                         |
| ------------------- | ----------------------------- | ----------------------------------- | --------------------------------------------- |
| Bureau, « Ce mois » | « Où j'en suis ? »            | un montant (administrateur)         | des minutes, pour tous                        |
| Consommation        | « Combien il me reste ? »     | coûts et compteurs (administrateur) | minutes et alertes, pour tous                 |
| Sandboxes, projet   | « Mon sandbox tourne ? »      | un prix par mois                    | l'état, l'agent, la taille                    |
| Créneaux            | « Jusqu'où il peut aller ? »  | plafond en dollars et en minutes    | plafond en minutes                            |
| Administration      | « Combien ça me coûte ? »     | revenus et sandboxes                | plus « Coûts du compte »                      |
| Assistants          | « Comment je relie Claude ? » | trois étapes à lire                 | un bouton par assistant, les étapes dessous   |
| Outils              | « Comment je relie Neon ? »   | une clé à créer et coller           | « Se connecter avec Neon », la clé en secours |

## Preuves

- `apps/api/tests/servers.test.ts` : un sandbox n'est jamais envoyé avec son prix.
- `apps/api/tests/desk.test.ts`, `usage.test.ts` : le Bureau ne porte aucun montant ; une
  personne ne reçoit ni total ni compteur.
- Vérification réelle des onze serveurs MCP officiels (découverte OAuth, inscription) ; départ
  réel par Pono vers la page d'autorisation de Neon, Linear, Netlify et Stripe, puis retrait.
- Captures dans `proof/` : Assistants (Claude, ChatGPT, Cursor), Outils, Consommation,
  Sandboxes, Bureau d'une personne ; Administration et Consommation de l'administrateur.
