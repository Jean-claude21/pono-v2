# Paires de polices

Toutes sur Google Fonts, sous licence libre (SIL Open Font License). Une police de titre qui a du caractère, une police de texte sobre : deux familles au plus. Choisis d'après le sujet et le ton de PRODUCT.md, pas d'après l'habitude.

Dans DESIGN.md, la police de titre va dans `headline-*`, celle du texte dans `body-*` et `label-*`. Une police variable dont tu utilises un axe (largeur, taille optique) se déclare dans `fonts:` ; sinon Pono charge les graisses utilisées.

| Titre              | Texte                 | Pour                                      | Le caractère                                                         |
| ------------------ | --------------------- | ----------------------------------------- | -------------------------------------------------------------------- |
| Fraunces           | Instrument Sans       | artisanat, épicerie fine, café            | un sérif doux et gourmand, un texte net                              |
| DM Serif Display   | DM Sans               | restaurant, traiteur                      | des titres à fort contraste, un texte rond et lisible                |
| Young Serif        | Figtree               | boulangerie, maison d'hôtes               | un sérif chaleureux et rétro, un texte amical                        |
| Cormorant Garamond | Karla                 | mode, beauté, joaillerie                  | un Garamond fin et élégant (titres grands seulement), un texte sobre |
| Bodoni Moda        | Karla                 | luxe, vitrine, parfumerie                 | le contraste du Bodoni, un texte discret                             |
| Archivo            | Spline Sans Mono      | catalogue, nuancier, design               | une grotesque à largeur variable, une mono pour les références       |
| Libre Caslon Text  | Public Sans           | santé, juridique, conseil                 | un sérif de livre, sérieux, un texte institutionnel                  |
| Literata           | Atkinson Hyperlegible | éducation, administration, lecture longue | un sérif de lecture, un texte conçu pour la lisibilité               |
| IBM Plex Sans      | IBM Plex Mono         | logiciel B2B, finance, tableau de bord    | une seule famille, précise ; la mono pour les chiffres               |
| Newsreader         | Schibsted Grotesk     | presse, culture, blog                     | un sérif de journal, une grotesque nette                             |
| Syne               | Manrope               | événement, musique, agence                | des titres expressifs, un texte neutre                               |
| Barlow Condensed   | Barlow                | sport, coaching, transport                | des titres serrés et rapides, le même ADN pour le texte              |

## Les axes à déclarer

```yaml
fonts:
  Fraunces: 'opsz,wght@9..144,600'
  Bodoni Moda: 'ital,opsz,wght@0,6..96,400..900;1,6..96,400..900'
  Archivo: 'wdth,wght@62..125,400..900'
```

## À éviter par défaut

Inter, Roboto, Arial et Space Grotesk : ce sont les polices de presque toutes les pages générées. Garde-les seulement si la marque ou la fiche les demande.
