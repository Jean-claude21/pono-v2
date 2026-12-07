# 077 — « Pour… j'utilise… »

Décisions : D-063, D-083. Phase E de la feuille de route 2027.

## Récits

1. **Je choisis mon outil par usage** : pour les mails j'utilise Resend, pour les paiements Stripe.
2. **Un projet peut faire autrement** : pour les mails de ce projet, Postmark.
3. **Mes connexions d'aujourd'hui sont reprises** sans rien ressaisir.
4. **La fiche d'un outil** dit s'il est relié, ce que l'IA peut en faire, quels projets il sert, quand
   Pono s'en est servi, et permet de le couper.
5. **L'agent suit** : changer une ligne change ce qu'il lit à sa prochaine tâche.

## Exigences

- E1. Table `tool_choices` avec RLS (migration 0037) ; `GET /v1/tools`, `PUT /v1/tools/:usage`
  (console seulement).
- E2. Ordre : exception du projet, puis choix du compte, puis connexion du même genre.
- E3. Section « Outils de la personne » dans `.pono/tache.md` et dans `get_capabilities`.
- E4. Écran Outils : tableau des usages, exceptions, fiches ; fr et en.

## Preuves

- `apps/api/tests/tools.test.ts` (3) sur vraie base : reprise des connexions, compte, exception,
  retour au compte ; **les mails d'un projet passent de Resend à Brevo et `get_capabilities` le dit
  aussitôt**, sans autre geste ; usage inconnu refusé.
- Captures sur l'API locale réelle dans `proof/`.
