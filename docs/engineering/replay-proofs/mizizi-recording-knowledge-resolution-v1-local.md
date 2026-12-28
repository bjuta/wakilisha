# Recording knowledge resolution v1 — local acceptance receipt

27 December 2026. Comparison-only replay; no production data or grants changed.

| Check | Local result |
| --- | --- |
| Frozen edition | 100 distinct subjects, 100 distinct rank positions, one ranking fingerprint |
| Dimension outcomes | 900 |
| Independently discovered candidate sets | All independently found candidates present; 17 subjects with candidate rows |
| Identity classification | 4 confirmed, 7 probable, 1 identity conflict, 1 inactive-review, 87 unresolved |
| Historical ISRC | 16 reviewed: 6 current, 10 prior determination |
| Historical duration | 16 reviewed: 6 current, 10 prior determination |
| Cross-subject collision | Both duplicate-title subjects retained individually and surfaced for review |
| Negative controls | Unrelated title matches not confirmed |
| External provider network / canonical mutation | 0 / 0 during isolated read-only replay |
| Focused TypeScript suite | 123 tests, 8 files passed |
| Strict worker TypeScript / Admin production build | Passed |
| SQL | Migration and exact captured prior function definitions loaded into isolated PostgreSQL WASM; private catalogue replay and synthetic resolver/privilege assertions passed |

The private replay uses a minimized snapshot of the authorized edition's chart determinations, retained evidence, verified decisions, and independently selected Registry candidates and relationships. Raw identifiers, receipts, provider and media references are deliberately excluded from this public receipt.

The local SQL environment is not a complete Supabase stack. The full migration-ledger replay, generated public/editorial type equivalence, actual Admin-to-worker grant lifecycle and existing SQL acceptance suites remain CI gates. This receipt does not assert that these have passed or that production is approved for deployment. The full replay workflow emits its own commit-bound artifact.
