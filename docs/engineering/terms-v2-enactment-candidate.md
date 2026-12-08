# Terms v2.0 enactment candidate

Status: source candidate only. No enactment, Production SQL, Edge Function deployment or frontend activation is authorized by this record.

## Exact document authority

- Registered operator: WAKILISHA Creative Enterprises, supplied by the owner.
- Version 2.0 canonical text: `src/pages/terms/documents/terms-v2.0.json` (15 reviewed sections).
- Prior Terms: preserved byte-for-byte in the existing renderer, identified by the displayed last-updated date 19 June 2026; do not invent a historical version number or acceptance.
- Canonical route remains the prior Terms. The explicit archive selector is `/terms?version=2026-06-19`.
- `TERMS_V2_RELEASE` is null. No effective date is established yet. Vite derives `__WK_TERMS_V2_ENACTED__` exclusively from that committed release record, not environment flags. Both the document renderer and receipt boundary are lazy imports guarded by that build-time constant (local development also enables document review). Inactive production output must exclude both the draft text and acceptance UI.
- The review text's crawler-policy references need an actual published policy or an owner-reviewed conditional wording before enactment. No crawler implementation is included in this slice.

## Acceptance boundary

Use one shared post-authentication interaction for password registration, Google, magic links and returning signed-in sessions. Never convert a session, signup metadata, previous account creation or page view into consent. Only a deliberate acceptance action records an exact version and SHA-256; read back the persisted receipt before continuing. The server records the acceptance timestamp. A failed check or write is not acceptance. Do not block public legal, recovery, contact or account settings surfaces. Preserve existing authorization and account-retirement controls. The frontend interaction is not an API authorization gate; it does not claim to block arbitrary authenticated Data API clients.

The CLI-named migration `20261208204026_terms_versioned_acceptance_v1.sql` creates a published-version catalogue and account-owned receipt table with explicit grants, RLS, current-effective-version admission, exact version/digest FK, and no client updates/deletes. No version rows are inserted by the foundation. The original SQL template was replaced by the CLI-generated filename supplied by the operator. No connector-generated migration history. The read-only verifier and rollback-only verifier run in the existing disposable SQL job. A structural cascade check is not proof of the full account-retirement command.

Retention decision for review: receipts are retained for the lifetime of the account, with FK cascade at account retirement, so this feature does not obstruct the existing governed deletion path. Longer legal retention requires a separately documented lawful basis, retention period and restricted access; do not add an undeclared permanent personal-data archive. No retroactive acceptance backfill.

## Required acceptance before PR and enactment

1. Verify exact prior Terms body unchanged, reviewed v2 JSON content, no active version or draft bundle content while inactive.
2. Run focused UI tests and real disposable GoTrue sessions for password/verification, Google callback and magic-link paths, returning accounts, multi-account switch, decline/sign-out, failed transport and retry. Do not treat a mock session as a hosted provider proof.
3. Full disposable migration replay; verify grants, RLS, anonymous and cross-account denial, old/future/wrong-digest denial, server timestamp and duplicate acceptance, immutable receipts, zero at-rest acceptance/versions, and account-retirement cascade with disposable fixtures only.
4. Regenerate database types and replay evidence according to existing control-plane rules; consolidate checks into existing protected gates, avoid new CI workflow.
5. Record explicit owner enactment approval, effective instant/date, SHA-256 of exact canonical JSON, and notice/renewed acceptance policy. Bind SQL publication and frontend release config to identical version, digest, operator and effective instant. Recheck crawler-policy wording, no backdating. The existing Terms remain active until this gate.
6. Protected merge, SQL promotion and verifier, full exact-main frontend build using approved SEO artifact, origin and real browser checks, cleanup. No Edge Function change is currently required.

No Charts migration, reader or edition mutation is in scope.

## Operator-reported initial local acceptance

Source `d37e4caa3e81ae5c9133a62ec709f05e1798beaa`: 7/7 focused tests, Vite application build, inactive legal bundle exclusion, existing public-route output audit (501950 raw entry bytes, 148594 gzip bytes, 330 JavaScript chunks). Canonical legal JSON SHA-256 `00a3348acdfac3afee2846262f056b4ab57dc4a5058243d08b36e396621d2832`. These results do not certify a live enacted build or SQL behavior.
