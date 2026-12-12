# 119 — La carte des boucles

## Pourquoi

Les boucles (081) existaient comme une liste de réglages au fond de la page Règles. On ne voyait ni
d'où elles lisent, ni si leur source est reliée, ni ce qu'elles ont fait. La maquette validée
(écran 3, « Boucles ») les montre en carte : sources, boucles, projets, et une fiche par boucle.

## Ce qui change

| Avant                                  | Après                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| Une ligne par boucle dans Règles       | Une page `/loops` : carte Sources → Boucles → Projets, ou liste                        |
| On ne sait pas si la source est reliée | Le bloc source porte l'outil relié et son logo, ou « pas relié » en pointillé          |
| Pas d'historique                       | Fiche : huit derniers passages, et les 30 derniers jours rejoués sur les vrais signaux |
| Le circuit n'existe que dans la tête   | Source, test, action, toi, effet ; le dernier passage s'allume                         |
| Rien dans le chat                      | `list_signals` (`loops: true` ou `loop: id`) rend phrase et circuit en carte           |

## Grille UX (avant le code)

| Personne                 | Question                                    | Réponse de l'écran                                                    |
| ------------------------ | ------------------------------------------- | --------------------------------------------------------------------- |
| Fondatrice qui débute    | « Qu'est-ce que Pono surveille pour moi ? » | La carte : 7 boucles, 5 surveillent, 2 attendent leur source          |
| Freelance avec 8 projets | « Ça couvre tous mes projets ? »            | Le bloc « Tous les projets (8) » et la ligne « Sur » de chaque boucle |
| Développeur prudent      | « Qu'a-t-elle fait le mois dernier ? »      | Les 30 derniers jours : nombre, projets, passages réglés ou ouverts   |
| Personne pressée         | « Que faire maintenant ? »                  | La barre dit quelle source relier pour démarrer la boucle qui attend  |
| Téléphone                | « Je lis la même chose ? »                  | La liste remplace la carte ; la fiche s'ouvre en plein écran          |

## Limites dites franchement

- Le rejeu ne montre que ce qui est arrivé ; il ne calcule pas ce qu'un autre niveau aurait fait.
- Le rythme de lecture n'est pas réglable : une heure au plus, webhooks d'abord.
- Les boucles sur mesure (« Ventes à zéro ») et les modèles de boucles viennent en 120.

## Preuves

- `apps/api/tests/loops.test.ts` : sources reliées ou non, historique, 30 jours, cartes du chat
  (phrases, circuit, boucle inconnue refusée).
- Captures : `proof/loops-map-{desktop,phone}.webp`, `proof/loop-open-{desktop,phone}.webp`
  (base locale, deux signaux CI d'exemple pour allumer le circuit).
