# Charts 2.0 G2 — solo-owner factual Note integration (candidate)

> **CURRENT ACCEPTANCE — 30 NOVEMBER 2026 (supersedes the pre-execution checkpoints below):**
> The actual Preview G2 job `4f7294a2-e2ef-499a-b435-2ceeb4d235bd` and immutable research pass `3` **succeeded**, zero model cost, zero verified source findings, `paused/insufficient_evidence`. Its exact pass SHA-256 agrees with both stored bytes and job result. The steward-signed grant expired and the temporary JIT password was cleared. See [G2 real Preview acceptance](charts2-g2-live-zero-model-acceptance-20261130.md) and its executed read-only verifier. **Do not rerun either script.**
>
> A second forward migration, `20261130155124_charts2_g2_zero_model_execution.sql`, was minted with the pinned CLI and has now passed the exact **316-migration clean disposable replay plus genuine JWT acceptance**, sealed by [run 46455867434](https://github.com/bjuta/wakilisha/actions/runs/46455867434) and the 316 schema proof. The old 314-migration Preview is **not** a clean migration-chain acceptance target. PR #1449 remains **unmerged / RELEASE HOLD**, and Production/publication remain unchanged. No unverified provider recording identity has been promoted.


**Date:** 2026-11-30. **Status:** isolated branch candidate, **RELEASE HOLD**. Not merged, not deployed to hosted Preview/Production, not a completed research job. The CLI-minted migration now has successful **disposable** replay proof, but no live deployment authority. The existing G2 Preview hot repair predates this branch.

## Exact scope and preserved authority

- Preview project: `ehkmjrjjhzyjkxdfsqdc`. **Never apply to Production** without a separately reviewed, scoped authority.
- G2 research case: `69e18345-e69b-43f8-a195-6121c013b1c4`, revision 2, `in_progress/research`.
- Frozen subject SHA-256s: membership `b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4`; observations `96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66`.
- Original first-party human Note: `24185703-1edc-401a-b076-a109b0730bc5`, SHA-256 `68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710`.
- Owner-attested review revision 1; same real author/reviewer; `model_processing_allowed=false`. It remains **unverified**, not independent, and does not permit publication or inference.
- The **hosted** Preview remains at 314 migrations, head `20261129160808`; the version-controlled candidate now has 315 migrations, head `20261130130341`. No authorized new G2 research job, durable pass, provider request, chart release, or canonical Registry repair was made by this branch.

## Integration design

1. The **existing independent** `admin_mizizi_review_factual_note_v1` and **model-facing** `mizizi_private.desk_factual_note_packet_v1` are unchanged. They still require genuinely independent author/reviewer when a human Note is to become model eligible.
2. `supabase/migrations/20261130130341_mizizi_g2_owner_attested_review.sql` is a pinned Supabase CLI 2.107.0-minted **forward migration** (mint run `46424568175`). The earlier SQL candidate remains in `scripts/control-plane/candidates/` as a historical candidate, not a separate deployable migration. The migration installs the scoped owner review and a **service-only, current-lease readback** of the exact Note. The new readback returns only IDs, frozen digests, decision mode and expiry; never original Note text, URL, source payload, model permission, Registry/recording identity judgment or publication grant. It has passed disposable replay, but is **not** deployed to hosted Preview or Production.
3. `desk-owner-attestation-readback-v1.ts` strictly verifies the typed metadata. Null is an acceptable absent-owner-Note result; a malformed, unbound, expired or model-eligible response fails closed.
4. `research-worker-cycle-v1.ts` reads this pointer **only after** original-byte verification, frozen-context recheck and Registry discovery, then rechecks the current lease/context. A changed context stops before research or completion.
5. `chart-calibration-flow-v1.ts` opts into this **only for the exact G2 case**; all other cases remain on the existing worker path. Passing the pointer is not permission to launch a model, run external research, resolve identity, or publish.

## Proof completed

- Live Preview SQL preimage and owner review verified before changes. The legitimate owner-attested review is durable and has matching source SHA-256.
- The SQL candidate was executed in a single **rollback-only** Preview transaction, with follow-up structural/ACL/independent-review-guard assertions: `G2_OWNER_SQL_ROLLBACK_ONLY_TEST_PASS`.
- Independent postflight verified the new RPC is **absent** (rollback succeeded), Preview is still 314 migrations, the existing model-facing self-review guard is unchanged, and G2 has zero research jobs/passes.
- Focused negative/positive unit cases were added to the existing `test/registry/mizizi-research-worker-cycle.test.ts`; they passed the real GitHub protected `critical-core` worker transport contracts in CI-only PR #1449 run `46423608784`. That run was later cancelled as the branch advanced, so full final-head protected CI must still be checked.
- Pinned CLI 2.107.0 generated the migration path in CI-only mint run `46424568175` with no linked remote project.
- Initial 315-migration disposable run `46424792012` succeeded, with SQL ACL and guard verification and clean teardown; the new replay's second full evidence run `46426324061` passed both the disposable SQL and genuine signed-in JWT jobs, including exact leased G2 recovery and retained no-disclosure guard. A preceding first JWT attempt `46425217637` failed late; its exact failure was redacted and did not reproduce. No permanent fixture guard was removed. One-shot diagnostic was removed from final implementation content.
- Durable replay proof: `docs/engineering/replay-proofs/20261130130341_mizizi_g2_owner_attested_review.sql.json`. Schema snapshot now seals 315 migrations to exact successful disposable run.

## Remaining gates before deployment or G2 acceptance

1. Confirm **final-head** protected CI Core and Browser are green after this document/seal update. Any failure must be diagnosed against the exact gate.
2. Review narrow source diff and TypeScript import wiring. The new typed owner pointer has positive/negative tests; the existing real JWT fixture proves independent-review noninterference, but a **live, genuinely signed-in owner-attestation RPC + service lease metadata readback pair** has not yet been exercised on a clean 315-migration hosted Preview. Do not mislabel schema replay as that runtime acceptance.
3. Arrange reviewed **clean** Preview migration application (without treating the pre-existing hot repair as clean migration history). Verify direct owner-attested Note handling and scoped service reader through the actual permitted signed-in/lease path.
4. Separately verify current original Storage bytes, eligible G1 shortlist, exact worker grant, current operational policy and source/finance entitlements. **Do not renew expired owner permissions or spend automatically.**
5. Only then dispatch the actual G2 research job. Verify immutable journal/passes and provider identities individually; preserve unresolved as unresolved. Production deployment, chart publication and album identity reconciliation remain separate and not authorized.

**End state now:** the owner-Note review blocker has an explicit safe engineering integration candidate. The G2 research job itself is **not finished**; no user re-attestation or repeated Registry consultation is necessary.
