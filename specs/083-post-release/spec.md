# 083 — Après la mise en ligne

**Phase F · Les boucles.** Décision : D-089. Branche : `083-post-release`.

## But

La mise en ligne est surveillée une heure.

## Parcours

1. Une mise en ligne est fusionnée. Pendant l'heure qui suit, le cycle horaire regarde la
   production : elle ne répond plus, ou des erreurs arrivent qui n'existaient pas avant la fusion.
2. Selon la boucle « Après la mise en ligne » (Réglages → Règles → Boucles) :
   - **Observer** (par défaut) : rien de plus qu'avant ; les signaux « production » et « erreur »
     existent déjà là où la personne les laisse signaler.
   - **Proposer** : un signal « la mise en ligne n° N a cassé la production » arrive dans
     À décider, avec « Revenir à la version précédente » ou « Ignorer cette fois ».
   - **Agir dans un créneau** : Pono revient en arrière si un créneau de travail est ouvert.
   - **Agir seul** : Pono revient en arrière tout de suite, une fois, et le dit (alerte, courriel).
3. Une mise en ligne que Pono a fusionnée seul en mode automatique revient en arrière seule quand
   la production ne répond plus, comme avant (D-006, mode 2).

## Exigences

- FR-1 Une seule fois par mise en ligne : un retour arrière, automatique ou fait par la personne,
  arrête la surveillance de cette mise en ligne.
- FR-2 Seule la dernière mise en ligne fusionnée d'un projet est regardée, pendant une heure.
- FR-3 « Agir seul » n'est offert qu'à cette boucle : le retour arrière se défait par la mise en
  ligne suivante. Les autres boucles restent à « Agir dans un créneau » au plus.
- FR-4 La boucle de retour arrière ne crée jamais de tâche ; `/loops/signals/:id/task` la refuse.
- FR-5 Un retour arrière (par la boucle ou par la personne) ferme le signal.

## Preuve

- `apps/api/tests/operations.test.ts`, bloc « after going live » (4) : Observer ne change rien,
  Proposer met la proposition dans À décider et la personne revient en arrière ; Agir seul sur de
  nouvelles erreurs revient en arrière une fois (deux cycles, un seul retour) ; Agir dans un
  créneau attend un créneau ouvert ; une mise en ligne saine n'est pas touchée. Les tests d'avant
  (mode automatique, jamais en mode « demander ») restent verts.
- `apps/api/tests/loops.test.ts` : sept boucles, « Agir seul » refusé aux boucles non réversibles.
- Captures dans `proof/` : la boucle dans Règles (clair, sombre, téléphone) et la proposition de
  retour arrière dans À décider.
- **Preuve réelle en attente** : une version cassée exprès sur un vrai hébergeur. Elle touche une
  production réelle ; elle se fera sur un projet de test avec l'accord de l'auteur.
