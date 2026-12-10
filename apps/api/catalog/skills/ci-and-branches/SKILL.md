---
name: ci-and-branches
description: 'Work on branches, merge through pull requests with green checks, never push to protected branches or bypass them. Use before committing, pushing or merging anything.'
metadata:
  family: opinion
  description-fr: 'Travailler sur des branches, fusionner par des PR aux vérifications vertes, ne jamais pousser sur une branche protégée ni la contourner. Avant tout commit, push ou fusion.'
  author: pono
---

- **Two lasting branches** when the project has them: `staging` (the test environment) and the
  production branch (`main`). Work happens on another branch (`dev`, or one per spec) and reaches
  them only by a pull request.
- **Green checks before any merge**: type check, lint, tests, build. A red check is fixed, never
  skipped, never merged « just this once ». Tests that touch data run on a real database.
- **Never** push to a protected branch, never use an admin bypass, never disable a check to pass.
- **Small pull requests** that say what changed and how it was proven; one spec, one pull request.
- **Secrets never in git**: `.env` files stay out of the repository; keys come from the host's
  settings. If a key was ever committed, it is rotated, not just removed.
- If the project has a CI file, keep it passing; if it has none and the project will live, add one
  that runs the checks above on every pull request.
