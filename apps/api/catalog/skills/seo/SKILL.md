---
name: seo
description: 'Make public pages findable and quick: titles and descriptions, structure, sharing previews, sitemap, local business data, speed. Use for showcase sites, shops and every public page.'
metadata:
  family: opinion
  description-fr: 'Rendre les pages publiques trouvables et rapides : titres et descriptions, structure, aperçus de partage, plan du site, données d’entreprise locale, vitesse. Pour vitrines, boutiques et toute page publique.'
  author: pono
---

# Found, understood, fast

## Every page

- A unique `<title>` (about 60 characters: what the page is, then the brand) and a meta description
  (about 150 characters: what the visitor gets here), both written from the brief.
- One `h1` that says what the page is about; headings in order beneath it.
- `lang` on `<html>`, a canonical URL, Open Graph and Twitter tags (title, description, a
  1200×630 image that shows the brand, not a stock photo with text).
- Images: real `alt` texts that describe them, explicit width and height, modern formats, lazy below
  the first screen.
- Links whose words say where they go (never « cliquez ici »).

## The site

- `sitemap.xml` and `robots.txt` generated from the routes; no preview or test page in them.
- Pages rendered on the server (the Pono stack does): content readable without JavaScript.
- A local business (a lawyer, a restaurant, a shop): `LocalBusiness` structured data with the real
  name, address, phone and hours the person gave, never invented. Tell the person to claim their
  business profile on the search engines: it matters more than any tag.
- Speed: no layout shift (sizes on images and embeds), fonts with `font-display: swap` and only the
  weights used, no script the page does not need.

## Check

`review_design` reports a missing title, description or language. Before the first release, read
the home page's title, description and Open Graph tags as a share preview would show them.
