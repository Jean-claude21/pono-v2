---
name: design-direction
description: "Write the design direction of a project as its DESIGN.md (Google format: YAML tokens + prose), from its brief, before building pages; then check it and look at the result. Use when a project is launched, when DESIGN.md is still the starter's « Classique », or when the person asks for a new look."
metadata:
  family: design
  description-fr: "Écrire la direction de design d'un projet dans son DESIGN.md (format Google : jetons YAML + texte), à partir de sa fiche, avant de construire les pages ; puis la vérifier et regarder le rendu. Au lancement, quand DESIGN.md est encore le « Classique » du starter, ou quand la personne veut un autre style."
  author: pono
---

A clean design comes from a written direction, not from a theme picked in a list. The tools that
build good-looking sites from one sentence all work the same way: they decide the direction in
writing first, then derive a small system (colours, two fonts, shapes) from it, build with it, and
check the result in a browser. This skill is that method for every Pono project, in any assistant.

The direction lives in `DESIGN.md` at the root of the repository, in Google's DESIGN.md format
(https://github.com/google-labs-code/design.md): YAML tokens between `---` lines at the top, prose
sections below. In a Pono starter, `src/design/tokens.css` is generated from it on every start and
build: never edit tokens.css, never write a colour or a font in a component.

## 1. Before writing: read the subject

Read `PRODUCT.md` (the brief). Answer in one line each, in the person's terms:

- **Subject**: what is sold or shown (shoes, a salon, invoices…), and its materials and vernacular.
- **Audience**: who looks at it, on what device, in what moment.
- **Job of the first screen**: the one thing a visitor must understand and do.
- **Kind of surface**: a page that persuades (shop, landing), a tool that operates (dashboard,
  back office), a page that is read (docs, blog). A tool gets restraint and density; a shop front
  gets one bold idea.

If the brief does not say, ask the person these questions in one message. Do not guess a brand.

## 2. Write the direction (the prose sections, in this order)

1. `## Overview`: a visual thesis in two or three sentences: the mood, the material, the energy.
   « A cobbler's workshop: tan leather, warm light, the shoe shown large » — not « modern and clean ».
2. `## Colors`: each colour named from the subject (« Cuir », « Craie ») with its one role.
3. `## Typography`: one display face with character, one quiet text face. Two families at most.
4. `## Layout`, `## Elevation & Depth`, `## Shapes`, `## Motion & Micro-interaction`: one short
   paragraph each, with the reason.
5. `## Voice & Content Strategy`: tone, sentence case, button verbs, empty and error states.
6. `## Components` and `## Do's and Don'ts`: what this project does and refuses.
7. `## Images` and `## Tests before a pull request` (Pono's sections, keep them).

## 3. The tokens (the YAML at the top)

- `name`: the project's name. `description`: the thesis in one sentence.
- `colors`: `primary` (the single action colour) and `on-primary`; `background`, `surface`, `text`,
  `text-muted`, `line` at the top level or in `light`; a `dark` group only if the project has a dark
  mode. More colours only with a role (`secondary`, `swatch-1` with `on-swatch-1`…).
- `typography`: `headline-display`, `headline-lg`, `headline-md`, `body-md`, `label-md` at least,
  with `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`.
- `fonts` (Pono's extension): how a family loads. Google Fonts by default with the weights used;
  give the axes for a variable font (`Archivo: "wdth,wght@62..125,400..900"`) or `local` when the
  project serves the files itself.
- `rounded`, `spacing`, `motion`: the scales.
- `components`: at least `page`, `page-muted`, `card`, `divider`, `button-primary` (and their
  `-dark` twins), each pointing at colours with `{colors.…}`: Google's lint checks the contrast of
  every pair, and warns about a colour no component uses.

## Starting points

- `references/palettes.md`: twelve palettes by subject (workshop, restaurant, health, B2B…), their
  contrasts already checked; take the closest, then adjust the action colour to the project's
  material.
- `references/font-pairings.md`: twelve display + text pairs on Google Fonts (open licence), with
  what each says, and the `fonts:` axes to declare.

## 4. The rules every direction keeps

- One action colour, used for the main action only. Two font families at most.
- Not Inter, Roboto, Arial or Space Grotesk by default: they are what every generated site uses.
  Keep one only when the brief or the brand asks for it.
- No cards by default: a card is for an object the person handles (a product, an order).
- The first screen: the brand, one headline, one sentence, one main action, one real image.
- One idea per section. No numbered markers on what is not a sequence. No filler sentences.
- Text at least 4.5:1 on its background (3:1 for large text), keyboard focus visible, readable at
  390 px wide.
- Motion only to answer an action or for one entrance; honour `prefers-reduced-motion`.
- Real content: the brief's names, products and prices; never invented figures, reviews or clients.

## 5. Images

1. The person's own photos first (their products, their place, their team): ask for them.
2. Otherwise a free photo library whose licence allows commercial use; write each source and
   licence in `public/images/CREDITS.md`.
3. Never an image that shows a product, place or person that does not exist as if it did.
4. Every image has a text alternative; large images are compressed (WebP) and lazy below the fold.

## 6. Check, then look

- In a Pono starter, `pnpm check` (or `pnpm design`) runs Google's lint and Pono's rules: shared
  tokens present, contrasts in light and dark, two families at most. Fix every problem it lists.
- At launch, an assistant without a terminal passes the whole DESIGN.md as `design` to
  `launch_project`: Pono runs the same checks and answers the problems.
- To try a starting world in a starter: `pnpm design:tokens --world <name>` copies the
  world's tokens into DESIGN.md (the prose stays yours: update it).
- Then `review_design` (desktop and mobile). Before saying it is done, answer honestly:
  - **Brand test**: without the logo, could this first screen belong to another site?
  - **Image test**: does the main image show the real subject, not decoration?
  - **Hierarchy test**: is it clear in five seconds what this is and what to do?
    If one answer is wrong, change the direction or the page, not the test.
