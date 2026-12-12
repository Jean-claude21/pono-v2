---
name: impeccable
description: 'Design a site or screen that looks made for its subject, not generated: a visual world from the audience, real fonts and palette, honest content, then a look with review_design and fixes. Use before any visible change. Based on Impeccable 4.10.0 by Paul Bakaus (Apache-2.0).'
license: Apache-2.0 (references from Impeccable 4.10.0 by Paul Bakaus; see LICENSE)
metadata:
  family: design
  description-fr: 'Concevoir un site ou un écran fait pour son sujet, pas généré : un univers tiré du public, vraies polices et couleurs, contenu honnête, puis une relecture et des corrections. Avant tout changement visible.'
  author: pono
---

# Design with Impeccable, through Pono

The references in `references/` are Impeccable's own, copied as they are. Where one names an
Impeccable command (`shot`, `detect`, `live`, `concept-seed`), use Pono instead: `review_design` to
look and get the findings, `show_site` to show the person.

## Before the first visible change

1. **Read the brief** (`PRODUCT.md`): who the site is for, what they must do, the tone, the content
   the person gave. Nothing visible is decided before it.
2. **Know the mode.** A showcase site, a shop, a booking page is **Persuade**: the visitor decides
   and acts; read `references/mode-persuade.md`. A dashboard or a tool is **Operate**: clarity and
   consistency first.
3. **Choose a visual world from the audience's own world**, never the category's default. List
   three to five things the audience knows by heart (their places, documents, crafts, signage),
   pick the one that carries the brief best, and take from it: a palette of 4 to 6 named colours, a
   display face and a body face that suit it, one signature detail only this subject would have.
4. **Load real fonts** (a web font for the display and one for the body, with a fallback stack).
   The browser's defaults read as unfinished: `review_design` reports them.

## While building

- Read `references/craft-floor.md` before editing: the quality floor and the bans.
- Type: `references/typeset.md`. Colour: `references/colorize.md`. Space and hierarchy:
  `references/layout.md`. Words: `references/clarify.md`. Phones: `references/adapt.md`.
- **Only real content.** Use what the person gave. Never invent figures, reviews, clients, awards
  or promises; where something is missing, write a neutral sentence and tell the person what to
  provide. The template's demonstration is replaced entirely (a release is refused while it
  remains).

## Looks to refuse unless the brief asks for them

Warm cream with a serif and a terracotta accent; near-black with one acid-green accent; a purple to
blue gradient hero; emoji as section markers; everything centred; the same rounded card with an
icon, a heading and a line, repeated as the whole page; a coloured bar down one side of a box;
gradient text; numbered sections that are not a real sequence.

## Before showing the person

1. `review_design` on the home page and on each page you changed, desktop and mobile. Fix every
   finding, then look again.
2. Judge both captures against the brief and `references/critique-rubric.md`: hierarchy, spacing,
   contrast, a layout specific to this subject.
3. Finish with `references/polish.md`; for a page people will use for real, `references/audit.md`
   (accessibility, performance, responsive) and `references/harden.md` (errors, empty states, long
   text).
4. Then `show_site`, and say plainly what is not done yet (a key to give, content to provide).

The project's own design system, when it has one, wins over any of this: never replace its tokens.
