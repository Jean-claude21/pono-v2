# Proof — 067 Project tabs

Run on 2026-12-07, local console, demo account.

| Check                                                                   | Result                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `pnpm check`, `pnpm test`                                               | green, 375 passed                                                          |
| Seven tabs; clicking writes the anchor (`#settings`)                    | yes                                                                        |
| `#variables` opens Réglages; `#dev` opens Sandbox (also without reload) | yes                                                                        |
| ArrowRight moves to the next tab                                        | yes                                                                        |
| Page errors                                                             | none; the 409 of the sandbox tab are the demo's missing sandbox, as before |
