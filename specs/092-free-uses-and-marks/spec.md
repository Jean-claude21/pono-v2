# 092 — Outils et usages libres, vrais logos

**Branche** `092-free-uses-and-marks` · **Décision** D-098 · **Date** 2026-12-08

## Le besoin

La personne doit pouvoir écrire elle-même « pour l'analytics, j'utilise ceci ; pour le suivi du
temps, cela », avec une consigne, même si Pono ne connaît pas encore cet usage. L'IA comprend
et s'en sert, dans tous les assistants. Les outils se reconnaissent à leur logo.

## Ce que la personne fait

1. **Ajouter un usage** : un nom libre (« Suivi du temps »), un outil (proposé pendant la
   frappe, avec son logo), une portée (tout le compte ou un projet) et une consigne facultative
   (600 caractères au plus).
2. **Les huit usages connus** (tâches, erreurs, déploiements, mails, paiements, visites,
   marketing, base) restent proposés : ceux qui n'ont pas d'outil attendent en suggestions sous
   la liste, au lieu de huit champs vides.
3. **Modifier** une ligne : l'outil, la consigne ; « Ne plus choisir » ou « Retirer cet usage ».
   L'exception d'un projet garde la même forme.
4. **Logos** : 57 marques de plus (Resend, Linear, Stripe, Plausible, Brevo, Paddle, Supabase,
   Clockify…), sinon l'initiale sur la teinte du nom. Sur Outils, Connexions et le chemin du
   projet (hébergeur, base). Un outil inconnu garde le nom tel qu'il est écrit.

## Ce que l'IA reçoit

Dans la fiche de tâche du sandbox et dans `get_capabilities` (donc dans tout assistant MCP) :

```
- Mails : resend (consigne : Envoie depuis contact@ le domaine du site, jamais depuis une adresse gratuite.)
- Suivi du temps : toggl (consigne : Note chaque tâche finie dans Toggl, avec le nom du projet et la durée.)
```

Chaque texte de la personne tient sur une ligne : une consigne ne peut pas ouvrir une section
de la fiche.

## Données

Migration `0047_free_uses.sql` : `tool_choices.usage` devient un nom court
(`^[a-z0-9][a-z0-9-]{0,39}$`), plus `label` (le nom de la personne) et `note` (la consigne).
RLS inchangée (même table).

## Preuve

- `tools.test.ts` : usage libre, consigne sur une ligne, exception par projet, retrait.
- Réel, dans la console locale : « Suivi du temps → Toggl » et « Mails → Resend » ajoutés à la
  souris, puis lus par un assistant via MCP (`get_capabilities`) sur le vrai projet.
- Captures dans `proof/` : ordinateur, téléphone, chemin avec le logo de l'hébergeur.
