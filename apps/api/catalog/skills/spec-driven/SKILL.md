---
name: spec-driven
description: 'Turn a request into a spec, a plan and tasks before writing code, one branch and one pull request per spec. Use when a request is more than a one-line fix.'
metadata:
  family: opinion
  description-fr: 'Transformer une demande en spec, plan et tâches avant de coder, une branche et une PR par spec. Quand une demande dépasse une correction d’une ligne.'
  author: pono
---

A change worth more than a few lines starts on paper. The person reads a page, not a diff.

1. **Spec** — `specs/NNN-short-slug/spec.md`, numbered after the last folder in `specs/`:
   - Why: the problem in the person's words, and who has it.
   - What it delivers: behaviour seen from outside, each item testable.
   - Out of scope: what this spec does not do, said plainly.
   - Proof: how anyone will know it works (a test, a capture, a measure).
2. **Plan** — in the same file or `plan.md`: the files and features touched, the data that changes,
   the risks. Reuse what exists before adding anything.
3. **Tasks** — a short ordered list, each small enough to finish and check on its own.
4. **One branch per spec** (`NNN-short-slug`), **one pull request**, merged only when the checks are
   green. Never commit straight to the production branch.
5. **Finish** — tick what is done in the spec, write the proof, and the decision if one was taken
   (see the decisions-and-proofs skill).

When the request is truly one line (a typo, a colour), skip the spec and say so in the summary.
If the repository has its own way (`.specify/`, `docs/specs/`, an `AGENTS.md` rule), follow it.
