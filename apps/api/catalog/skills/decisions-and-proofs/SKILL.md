---
name: decisions-and-proofs
description: 'Write each decision once in docs/DECISIONS.md and finish a feature only with its proof written. Use when you choose between options, or before saying a feature is done.'
metadata:
  family: opinion
  description-fr: 'Écrire chaque décision une fois dans docs/DECISIONS.md et ne finir une fonctionnalité qu’avec sa preuve écrite. Quand on choisit entre des options, ou avant de dire qu’une fonctionnalité est finie.'
  author: pono
---

- **A decision is written once**, in `docs/DECISIONS.md`, as `## D-NNN — title (spec)`: the date,
  what was decided, what it replaces, and why in one or two lines. Before deciding, read the file:
  never decide again what is already decided; if it must change, write a new decision that says
  which one it replaces.
- **A feature is done when its proof is written**: the test that shows it, a capture of the screen,
  or a measure. Put the path of the proof in the spec. « It should work » is not a proof.
- **Say what is not proven.** If a real account, a key or a person is needed to prove something,
  write it under « What is missing » instead of hiding it.
- **Lessons**: when something surprised you (a tool, a provider, a bug), add one concrete line to
  the project's learnings file, never a secret or a client's data.
