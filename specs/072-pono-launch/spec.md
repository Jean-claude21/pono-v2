# 072 — Le lancement par Pono

Décisions : D-066 (modifiée), D-073, D-076, D-077, D-078. Phase C de la feuille de route 2027.

## Récits

1. **Pendant mon créneau, Pono lance mon agent tout seul.** À l'heure pleine, la tâche suivante de
   chaque projet part dans son sandbox, avec son contexte : la tâche, mon dernier mot, mes consignes,
   jusqu'où aller.
2. **Rien n'est perdu** : un point de restauration du sandbox précède chaque lancement.
3. **Quand l'agent s'arrête**, Pono le sait par un seul appel du sandbox ; Pono envoie le code, le
   vérifie, et la tâche arrive dans À décider, ou repart.
4. **Un échec a droit à un second essai** dans le même créneau, avec un contexte neuf.
5. **Trois échecs de suite** et Pono s'arrête sur ce projet ; je le vois dans À décider, je regarde
   le journal et je reprends d'un geste.

## Exigences

- E1. Table `jobs` avec RLS, et `job_hook` (SECURITY DEFINER) qui dépense le jeton haché en une
  seule requête ; `projects.launch_paused_at` (migration 0034).
- E2. Le lancement ne passe que par le cycle horaire (D-047) et le webhook ; aucune boucle
  d'interrogation (règle de sommeil de la base).
- E3. L'agent ne fait pas de commit ; Pono envoie avec les gardes de `push_changes`.
- E4. Une étape qui échoue (réveil, sauvegarde, dépôt absent, aucun agent) termine l'essai avec ce
  qui s'est passé : jamais de tâche « en cours » pour rien.
- E5. Décision `launch_paused` dans À décider, avec « Reprendre les lancements » ; textes fr et en.

## Hors champ

Le suivi en direct et le bouton Arrêter (073) ; minutes, budget et jetons mesurés (074).

## Preuves

- `apps/api/tests/jobs.test.ts` (6 tests) : rien hors créneau ; lancement dans le créneau avec le
  contexte écrit ; pas de double lancement dans la même heure ; mauvais jeton 410, bon jeton une
  fois, second appel 410 ; commit « Closes #3 » et passage en vérification ; « fini » sans fichier
  devient un échec et le second essai part ; aucun agent connecté rend la tâche ; échéance dépassée,
  disjoncteur à 3, décision « Lancements suspendus », reprise.
- Suite complète : 393 tests verts.
- **Pas encore de preuve sur un vrai sandbox** : il faut un compte d'agent de code avec du crédit
  (geste de la personne listé dans la feuille de route, ligne 072). Le parcours réel sera rejoué
  avec `scripts/devloop-live.ts` dès que ce compte est là.
