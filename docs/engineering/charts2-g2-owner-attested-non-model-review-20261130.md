# Charts 2.0 G2 — solo-owner factual Note integration (candidate)

**Date:** 2026-11-30. **Status:** isolated branch candidate, **RELEASE HOLD**. Not merged, not deployed, not an accepted migration, not a completed research job. The existing G2 Preview hot repair predates this branch.

## Exact scope and preserved authority

- Preview project: `ehkmjrjjhzyjkxdfsqdc`. **Never apply to Production** without a separately reviewed, scoped authority.
- G2 research case: `69e18345-e69b-43f8-a195-6121c013b1c4`, revision 2, `in_progress/research`.
- Frozen subject SHA-256s: membership `b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4`; observations `96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66`.
- Original first-party human Note: `24185703-1edc-401a-b076-a109b0730bc5`, SHA-256 `68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710`.
- Owner-attested review revision 1; same real author/reviewer; `model_processing_allowed=false`. It remains **unverified**, not independent, and does not permit publication or inference.
- The 314-migration Preview head is `20261129160808`. No authorized new G2 research job, durable pass, provider request, chart release, or canonical Registry repair was made by this branch.

## Integration design

1. The **existing independent** `admin_mizizi_review_factual_note_v1` and **model-facing** `mizizi_private.desk_factual_note_packet_v1` are unchanged. They still require genuinely independent author/reviewer when a human Note is to become model eligible.
2. `scripts/control-plane/candidates/mizizi_g2_owner_attested_review_forward_candidate.sql` **is not an applied migration**. It reproduces the narrowly scoped Preview owner-attestation RPC and proposes an additional **service-only, current-lease readback** for the exact Note. The latter returns *only* IDs, frozen digests, decision mode and expiry; never original Note text, URL, source payload, model permission, Registry/recording identity judgment or publication grant. It must be turned into a properly CLI-minted forward migration, reviewed and proven on disposable PostgreSQL, then independently deployed to Preview before the worker feature is activated.
3. `desk-owner-attestation-readback-v1.ts` strictly verifies the typed metadata. Null is an acceptable absent-owner-Note result; a malformed, unbound, expired or model-eligible response fails closed.
4. `research-worker-cycle-v1.ts` reads this pointer **only after** original-byte verification, frozen-context recheck and Registry discovery, then rechecks the current lease/context. A changed context stops before research or completion.
5. `chart-calibration-flow-v1.ts` opts into this **only for the exact G2 case**; all other cases remain on the existing worker path. Passing the pointer is not permission to launch a model, run external research, resolve identity, or publish.

## Proof completed

- Live Preview SQL preimage and owner review verified before changes. The legitimate owner-attested review is durable and has matching source SHA-256.
- The SQL candidate was executed in a single **rollback-only** Preview transaction, with follow-up structural/ACL/independent-review-guard assertions: `G2_OWNER_SQL_ROLLBACK_ONLY_TEST_PASS`.
- Independent postflight verified the new RPC is **absent** (rollback succeeded), Preview is still 314 migrations, the existing model-facing self-review guard is unchanged, and G2 has zero research jobs/passes.
- Focused negative and positive unit test cases were added to the existing `test/registry/mizizi-research-worker-cycle.test.ts`. **These tests have NOT been run against the repository toolchain/CI.** Treat them as candidate code, not passing test evidence.

## Remaining gates before deployment or G2 acceptance

1. Review source diff and TypeScript imports with the exact current G2 branch head.
2. CLI-mint the actual 315th forward migration through the **established** temporary mint workflow; do not falsely label the unminted candidate as a canonical migration.
3. Run exact disposable PostgreSQL replay, real signed-in/anonymous/service JWT negative and positive tests, stale/revoked/expired owner Note checks, unchanged independent-reviewed model packet, and non-model readback shape validation. Confirm clean rollback / no fixture contamination.
4. Run focused Vitest, protected Core and Browser gates using the existing CI contract, then commit replay seal and type baseline if applicable. Avoid speculative new workflows, arbitrary approval, or a premature PR/merge.
5. Separately verify deployed Preview runner, actual original Storage bytes, authorized G1 shortlist and exact worker grant, current operational source/finance policy and JIT broker. **Never renew expired operator permissions or buy research automatically.**
6. Dispatch only after the above; verify actual job journal/passes and source rights before claiming G2 research acceptance. If insufficient evidence, retain candidate/unknown status. No canonical merge or album repair.

**End state now:** the owner-Note review blocker has an explicit safe engineering integration candidate. The G2 research job itself is **not finished**; no user re-attestation or repeated Registry consultation is necessary.
