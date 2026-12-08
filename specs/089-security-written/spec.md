# 089 — La sécurité écrite

**Phase H · Finition et preuve.** Décision : D-095. Branche : `089-security-written`.

## But

Que chaque menace sur Pono soit écrite, avec sa protection et sa preuve, et qu'un lecteur nouveau
comprenne l'architecture.

## Contenu

1. `docs/MENACES.md` : ce qu'on protège, contre qui, onze menaces avec leur protection et leur
   preuve (un test du dépôt), et ce qui reste hors de portée.
2. Revue de la passerelle, des jetons de travail et des webhooks : chacun a déjà son test
   (`gateway.test.ts`, `jobs.test.ts`, `incidents.test.ts`, `errors.test.ts`).
3. Essai d'injection par un ticket et par une erreur : il a trouvé un vrai défaut. Le texte du
   ticket arrivait dans `.pono/tache.md` au milieu des consignes de la personne, sans marque ; un
   ticket pouvait imiter « Consignes de la personne ». Corrigé : consignes et limites d'abord, le
   ticket en dernier, dans une clôture qu'aucune de ses lignes ne peut fermer, présenté comme une
   donnée ; titre sur une ligne ; la consigne de lancement et les descriptions des outils qui
   rendent ces textes le disent.
4. `docs/ARCHITECTURE-EXPLIQUEE.md` : les portes, le chemin d'une demande, le rangement, les
   rythmes, une tâche de bout en bout, les tests, par où commencer.

## Preuve

- `apps/api/tests/security.test.ts` (4) : ticket qui imite les sections de Pono gardé dans sa
  clôture, vraies sections avant et une fois ; titre sur une ligne ; consigne de lancement ; clôture
  toujours plus longue que le ticket.
- Chaque menace de `MENACES.md` renvoie à son test.
