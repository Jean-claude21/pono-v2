# Proof — 066 Desk and To decide

Run on 2026-12-07, local console, demo account (three projects, one release waiting, two tasks handed
back, one task done in the last day), light, dark and phone.

| Check                                                                                                                                          | Result                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `pnpm check`                                                                                                                                   | green                                                     |
| `pnpm test` (new `desk.test.ts`: handed-back task as a decision, seen per person, desk in one call in the same order as `/v1/todo`, isolation) | 375 passed, 3 skipped                                     |
| To decide lists 4 items, the release first                                                                                                     | yes                                                       |
| `J` then `K` move the selection                                                                                                                | « Tâche rendue » then back to « Mise en ligne à valider » |
| Opened items lose their dot after a reload                                                                                                     | 2 of 4 still unseen, as expected                          |
| Page errors                                                                                                                                    | none                                                      |
