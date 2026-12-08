# 091 — Ce que le vrai test a cassé

**Branche** `091-real-test-fixes` · **Décision** D-097 · **Date** 2026-12-08

## Le vrai test

Un projet réel mené par un assistant via MCP, avec les vraies clés (GitHub, sandbox, Netlify) :
lancement, aperçu, modification, mise en ligne, validation par la personne, sauvegarde. Puis les
22 écrans de la console parcourus sur ordinateur et téléphone avec ce projet.

- 1er essai : `launch_project` a dépassé 60 s. Le client MCP a abandonné ; Pono a fini le
  lancement quand même et laissé un projet orphelin. Un assistant qui réessaie recevait
  « nom déjà pris ».
- 2e essai : 14 étapes sur 14, 3 minutes du projet vide à la production validée.
- 23 défauts d'interface relevés écran par écran.

## Ce que la personne voit maintenant

1. **Relancer ne crée jamais de doublon.** Un `launch_project` avec le nom d'un projet lancé dans
   l'heure répond ce projet et son sandbox. Pendant que le premier appel alloue encore le
   sandbox, le second est prié d'attendre (`launch.in_progress`). La description de l'outil le dit.
2. **Aucun code interne à l'écran.** Le Planning nomme la cause (« le dépôt n'existe plus chez
   l'hébergeur de code », « le service ne répond pas »), une ligne par cause, trois noms au plus.
3. **Plus de contradictions.**
   - Le Bureau titre « Fait sans toi » ce qui ne compte que le travail de l'agent seul.
   - Le chemin du projet regarde la production quand elle n'a jamais été lue, au lieu
     d'afficher « inconnu » en orange sous « Tout va bien ». Il ne dit « Tout va bien » que si
     la production a répondu.
4. **Retirer un projet de Pono.** Menu « … » du projet → « Retirer de Pono », avec une
   confirmation. Les sandboxes sont rendus, puis le projet quitte Pono. Le dépôt et le site
   restent chez leur propriétaire ; le journal garde le geste, avec le nom.
5. **Lisible.**
   - Pluriels sans « (s) ».
   - Actions du journal toutes traduites (fichiers, commandes, outils extérieurs), avec une
     majuscule.
   - Barre latérale : projets triés par activité. « Sandboxes actifs · Éveillés : 1 sur 10 »,
     et « Agent au travail » seulement quand une tâche tourne.
   - Budget au format de la langue.
   - Textes du chemin coupés avec « … ».
6. **Téléphone.** Plus aucun débordement sur le Bureau, le Journal ni les Règles.

## Hors de cette spec

- Décisions groupées, logos partout, miniatures des sites : le design system (093).
- Outils et usages libres : 092.

## Preuve

- Tests : `launch.test.ts` (relance avec le même nom), `handover.test.ts` (retrait de Pono).
  Suite complète : 464 tests verts.
- Captures après correction dans `proof/` : projet, Planning, Bureau ordinateur et téléphone.
- Ménage : les 15 projets laissés par les essais retirés par le nouveau geste, le dépôt orphelin
  supprimé.
