# 087 — La mise en ligne par chat

**Phase G · L'entrée et les chats.** Décision : D-093. Branche : `087-release-from-chat`.

## But

Valider ou refuser une mise en ligne depuis son assistant, quand la personne l'a permis.

## Parcours

1. Console → Outils → Assistants : « Mise en ligne depuis un chat », coupée par défaut.
2. Coupée : `decide_release` est refusé (`release.chat_closed`) et l'assistant dit où l'ouvrir ;
   la carte « À décider » n'a pas de bouton sur une mise en ligne.
3. Ouverte : la carte porte « Mettre en ligne » et « Refuser » ; la personne dit « mets-la en
   ligne » et l'assistant appelle `decide_release`.
4. Les mêmes contrôles qu'à la console : seule la version évaluée part (une version qui a bougé
   est refusée), tout est noté au Journal avec le canal du chat.

## Exigences

- FR-1 Le réglage ne change que depuis la console ; il est noté au Journal (ouvert, coupé).
- FR-2 Il ne couvre que valider ou refuser une mise en ligne qui attend. La règle de mise en ligne
  et le retour arrière restent à la console.
- FR-3 Seuls les assistants connectés par la personne (jeton `pono_`, droit d'agir) peuvent
  l'utiliser ; l'agent lancé dans le sandbox n'a que son jeton de travail et ne le voit pas.
- FR-4 L'outil dit à l'assistant de n'agir que sur les mots de la personne.

## Preuve

- `apps/api/tests/releases.test.ts` (« releasing from a chat », 2) : refus quand c'est coupé,
  rien de fusionné ; ouverture par la console ; version déplacée refusée ; mise en ligne réussie,
  journal au canal `mcp` ; refus d'une mise en ligne ; la règle reste à la console.
- `apps/api/tests/chat-cards.test.ts` : boutons de la carte seulement quand c'est ouvert.
- Captures dans `proof/` : le réglage coupé et ouvert (bureau clair et sombre, téléphone), la
  carte du Bureau avec ses boutons.
