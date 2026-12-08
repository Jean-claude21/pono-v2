# 085 — L'inscription

**Phase G · L'entrée et les chats.** Décision : D-091. Branche : `085-sign-up`.

## But

Un nouveau compte arrive au Bureau avec ses projets importés, en quelques minutes.

## Parcours

1. « Continuer avec GitHub ». Sans compte GitHub : un guide en trois lignes vers un compte gratuit.
2. Bureau → l'accueil en trois étapes, dans l'ordre : GitHub, les dépôts, l'assistant.
3. Importer : la liste des dépôts avec ce que Pono a compris (langage, hébergeur parmi ceux
   branchés, en ligne ou non), à cocher ; « Importer N projets » les importe l'un après l'autre,
   puis mène au Bureau. « Un dépôt manque ? Choisir les dépôts sur GitHub » ouvre la page de
   l'application Pono chez GitHub (choix des dépôts, ajout d'une organisation).
4. Brancher l'assistant : Pono attend le premier appel en direct (au retour sur l'onglet, sans
   interroger la base en boucle).
5. Bureau : la carte « Pour que ça avance sans toi » dit ce qui manque (un sandbox pour l'agent,
   un créneau, des outils) et où le régler ; elle part quand tout y est.

## Exigences

- FR-1 La liste vient d'un seul appel au dépôt de code ; seuls les 20 dépôts poussés le plus
  récemment sont regardés de près (un appel par hébergeur branché, puis l'adresse essayée).
- FR-2 Rien n'est gardé de cette lecture ; un dépôt déjà importé mène à son projet.
- FR-3 Les pages GitHub viennent des installations de la personne, jamais d'une adresse écrite
  dans le code.
- FR-4 La carte du Bureau se lit en base, dans l'appel du Bureau.

## Preuve

- `apps/api/tests/onboarding.test.ts` (2) : langage, hébergeur, en ligne ; deux imports ; liste à
  jour ; carte du Bureau ; dépôt de code manquant dit d'abord.
- Suite complète : 448 verts. Captures dans `proof/`.
- **Preuve réelle en attente** : un nouveau compte GitHub réel au Bureau avec deux projets en
  moins de 5 minutes, chronométré. Elle demande un compte GitHub neuf de la personne.
