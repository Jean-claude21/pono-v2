---
version: alpha
name: Atelier Sémé
description: Un atelier de cordonnier — cuir tanné, craie, lumière chaude — où la chaussure se montre en grand.
colors:
  primary: '#7a3e1d'
  on-primary: '#fbf6ee'
  background: '#f6f1e8'
  surface: '#fffdf8'
  text: '#231a14'
  text-muted: '#6b5a4c'
  line: '#e2d6c4'
typography:
  headline-display:
    fontFamily: Fraunces
    fontSize: 64px
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Fraunces
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.1
  headline-md:
    fontFamily: Fraunces
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.2
  body-lg:
    fontFamily: Instrument Sans
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.55
  body-md:
    fontFamily: Instrument Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.55
  label-md:
    fontFamily: Instrument Sans
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.3
fonts:
  Fraunces: 'opsz,wght@9..144,600'
rounded:
  none: 0px
  sm: 2px
  md: 2px
  full: 2px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 32px
  xl: 72px
  gutter: 24px
  content: 1160px
motion:
  state-change:
    duration: 140ms
    delay: 0ms
    timingFunction: ease-out
components:
  page:
    backgroundColor: '{colors.background}'
    textColor: '{colors.text}'
    typography: '{typography.body-md}'
  page-muted:
    backgroundColor: '{colors.background}'
    textColor: '{colors.text-muted}'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.sm}'
    padding: 24px
  divider:
    backgroundColor: '{colors.line}'
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    typography: '{typography.label-md}'
    rounded: '{rounded.sm}'
    padding: 14px
---

# Le design d'Atelier Sémé

## Overview

Un atelier de cordonnier : cuir tanné, craie, lumière chaude. La chaussure se montre en grand, comme
posée sur l'établi ; le texte reste court et précis, comme une étiquette d'atelier. Pas de vitrine
clinquante : de la matière et du soin.

## Colors

- **Cuir (`primary`)** : la seule couleur d'action, « Ajouter au panier » et rien d'autre.
- **Craie (`background`)** et **papier (`surface`)** : le fond de l'atelier et les fiches produit.
- **Encre brune (`text`)** et **cuir clair (`text-muted`)** : le texte et les détails (pointure,
  matière).
- **Couture (`line`)** : les séparations.

## Typography

**Fraunces** pour les titres : un sérif doux, artisanal, qui porte le nom des modèles. **Instrument
Sans** pour le texte : sobre, lisible sur téléphone.

## Layout

Une colonne de 1160 px au plus. Le premier écran : le nom, une phrase, « Voir les modèles », une
grande photo de chaussure. Une idée par section.

## Elevation & Depth

Pas d'ombres : le papier posé sur la craie, un trait de couture fin.

## Shapes

Angles presque droits (2 px) : l'atelier est net, pas arrondi.

## Motion & Micro-interaction

Un changement d'état en 140 ms. Rien ne bouge pour décorer. `prefers-reduced-motion` respecté.

## Voice & Content Strategy

- **Ton** : précis, chaleureux, sans superlatif. « Cuir pleine fleur, semelle cousue », pas
  « qualité exceptionnelle ».
- **Boutons** : un verbe et son résultat : « Ajouter au panier », « Choisir ma pointure ».

## Components

- **Fiche produit** (`card`) : la photo, le nom, la matière, le prix, un bouton.
- **Bouton principal** (`button-primary`) : un par écran.

## Do's and Don'ts

- Do : la vraie photo de chaque modèle, sur fond neutre.
- Do : la pointure et la matière écrites en mots.
- Don't : des promotions qui clignotent, des avis inventés.

## Images

Les photos de l'atelier d'abord. Sinon une banque libre, source et licence dans
`public/images/CREDITS.md`.

## Tests before a pull request

- **La marque** : sans le logo, on reconnaît l'atelier (cuir, craie, Fraunces).
- **L'image** : la photo principale montre une vraie chaussure.
- **La hiérarchie** : en cinq secondes, on sait qu'on peut acheter des chaussures faites main.
