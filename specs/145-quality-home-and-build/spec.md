# 145 — La qualité se mesure sur l'accueil ; la construction passe par IPv4

## Pourquoi

En refaisant « Atelier Fil d'Or » avec la chaîne de 144, la revue a signalé la page des mentions
légales « sans image » et « étroite » : à tort, une page de texte n'a pas à montrer une photo. Et
deux déploiements de production ont échoué sur un délai réseau du serveur vers le registre npm, en
IPv6 (D-150).

## Ce qui change

| Avant                                                            | Après                                                                  |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Les points de qualité valent pour toute page revue               | Ils valent pour la page d'accueil, ce qu'un visiteur voit d'abord      |
| La construction de l'image de Pono suit la route IPv6 du serveur | Elle prend IPv4 d'abord et retente plus longtemps vers le registre npm |

## Grille UX (avant le code)

| Personne    | Moment                                    | Attendu                                          |
| ----------- | ----------------------------------------- | ------------------------------------------------ |
| Retoucheuse | Son assistant revoit les mentions légales | Pas de fausse alerte « il manque une photo »     |
| L'auteur    | Il valide une mise en production          | Le déploiement ne tombe plus sur un délai réseau |

## Preuves

- `proof/desk-essai2-after.webp` : l'accueil refait avec 144, sans point de qualité.
- Le prochain déploiement de production, construit avec ces réglages.
