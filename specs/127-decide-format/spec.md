# 127 — Un seul format pour À décider

## Pourquoi

À décider montrait dix-sept sortes de décisions, et chacune avait ses propres cas, écrits trois
fois : dans la console, dans la carte du chat et dans la phrase remise à l'assistant. Ajouter une
sorte demandait trois retouches, et les trois textes divergeaient. Le plan validé (D-126, étape 4)
demande un format générique.

## Ce qui change

| Avant                                                            | Après                                                                  |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Trois textes par sorte : console, carte du chat, phrase          | Un bloc par décision, en français et en anglais, lu par les trois      |
| La console choisissait boutons et appels sorte par sorte         | Chaque geste dit son appel ou sa page, et ce qu'il dit une fois fait   |
| Le chat ne savait quels boutons montrer que pour 2 sortes        | Le chat montre les gestes qui ont un outil Pono, sous les mêmes règles |
| Les faits (clé attendue, arguments, note de l'agent) cas par cas | Une liste de faits commune : libellé et texte                          |

Le bloc : sorte, ligne, raison, ton, outil (pour sa marque), faits, vue riche éventuelle, gestes.
Les vues riches restent : les deux images d'une mise en ligne (094), le verdict d'une tâche avec
A, R et L (068), la barre d'un palier gratuit (098). Aucun geste n'a été retiré.

## Grille UX (avant le code)

Écrans : À décider (liste et détail), le Bureau, la carte À décider du chat.

| Personne              | Question                              | Réponse de l'écran                                                         |
| --------------------- | ------------------------------------- | -------------------------------------------------------------------------- |
| Personne pressée      | « Qu'est-ce qui m'attend ? »          | Une ligne par décision, sa sorte dessous, la marque de l'outil en tête     |
| Personne qui décide   | « Pourquoi, et que fait ce bouton ? » | La raison, les faits utiles (la clé attendue, les arguments), les gestes   |
| Développeur           | « Quelle clé exactement ? »           | Fait « Par exemple : RESEND_API_KEY », en chasse fixe                      |
| Dans le chat          | « Que dois-je décider ? »             | La même ligne que la console, et les seuls boutons qu'un chat peut presser |
| Assistant sans cartes | « Que dire à la personne ? »          | La même ligne en anglais, la raison, et les outils à appeler               |
| Téléphone             | « Je décide depuis mon téléphone »    | Liste puis détail, l'un sous l'autre, gestes pleine largeur                |

## Preuves

- `apps/api/tests/decision-format.test.ts` : chaque sorte a une ligne, une sorte, une raison et au
  moins un geste faisable, dans les deux langues ; ce qu'une boucle a dit, l'outil qu'elle appelle,
  le palier d'un outil ; le chat reçoit les mêmes lignes et seulement les gestes permis.
- `tests/chat-cards.test.ts` et `tests/mcp.test.ts` inchangés sur les règles (boutons d'une tâche,
  mise en ligne seulement si la personne l'a permis), phrase mise à jour.
- Suite complète verte (76 fichiers, 586 tests), `pnpm check` vert.
- Captures : `proof/decide-*-desktop.webp` et `proof/decide-*-phone.webp` (mise en ligne, clé
  manquante, palier gratuit).
