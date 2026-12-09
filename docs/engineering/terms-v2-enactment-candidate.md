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

## Operator-reported SQL and schema acceptance

- Migration `20261208204026_terms_versioned_acceptance_v1.sql`, SHA-256 `f1e002a26b054325ede5ff28cc5e7177e1f448dfe73f33691fc72545894eeabf`: exact 290/290 local migration ledger, read-only ACL verifier, rollback-only receipt behavior verifier, inactive empty state and isolated cleanup all passed on `d9b968a10e2829aea3d6a24f46fe517cc9a23b16`.
- Two independent operator runs on `3cab29a42f111bd71cd8b5bfbf10d25c72e2cf11` (local Supabase CLI 2.121.0) established the 289/289 baseline and 290/290 candidate, the exact two added table declarations, zero removed/changed existing declarations, and preservation of the committed hosted schema outside those additions. The 75 existing local-versus-hosted declaration differences were present at baseline. Committed types SHA-256 `dff8dce8b190e048c16a4c3290caf4e61ac74914a6fd3fe2f8850a4718e5ee1b`.
- Both Auth runs stopped at first-time magic-link verification (`otp_expired`); no completed genuine transport proof is claimed. GoTrue changes a magic-link request for an unknown email into signup verification, so the test now requires the returned signup type and separately exercises a returning magic-link session. The auth-only resume pins the already accepted migration, document and types, starts a fresh unlinked stack, verifies the full ledger and destroys the stack. No hosted mutation or provider test is claimed.

This is operator-reported acceptance evidence, not a protected GitHub Actions replay receipt or a completed schema seal. Google provider/browser acceptance, full account retirement and explicit enactment remain outstanding.

## Operator-reported genuine local Auth acceptance

On source `f58acc00993d1dc6a8b933a18ad21516f562af04`, the operator ran the pinned auth-only runner (SHA-256 `30a9d4c1882a0ee539f2be26ebbac5703e7ca206fadb004c255b7aa11df497ce`). The isolated local stack replayed the exact 290/290 ledger and reused the accepted types SHA-256. All markers passed: `WK_TERMS_REAL_AUTH_EMPTY_EXACT_LEDGER`, `WK_TERMS_REAL_SIGNUP_AND_PASSWORD_SESSIONS`, `WK_TERMS_REAL_PASSWORDLESS_NEW_ACCOUNT`, `WK_TERMS_REAL_SIGNUP_PASSWORD_MAGIC_LINK_SESSIONS`, `WK_TERMS_REAL_POSTGREST_RECEIPT_AND_DENIAL`, `WK_TERMS_REAL_RETURNING_RECEIPT`, `WK_TERMS_AUTH_FIXTURES_REQUIRE_STACK_CLEANUP`, `LOCAL_CLEANUP`, and `TERMS_REAL_AUTH_RESUME`. The prior OTP verification defect is resolved. These are real local GoTrue and REST protocol results, not a Google provider round trip, actual email delivery, browser UI, governed retirement RPC or protected CI proof. No hosted target was used. No further repetition of these local protocol or schema tests is needed to establish this evidence.

## Operator-reported enacted browser and retirement rehearsal

On source `0b5e1aa0c61e4ea4cb7c5d525bfa52cf39f4dbe2`, the operator verified the runner blob `100d0457724b276256007ae8159e55f4066a0529` and browser harness blob `6ba4f5ef526750f7eef3932ea5d57209f924c530`. The 26 Registry onboarding and guest-follow regressions and eight Terms interaction tests passed. Chromium preflight, exact 290/290 ledger, accepted schema fingerprint, isolated release fixture and enacted fixture build passed. The first browser attempt on `7d9bc751abf371015969835a204ad12c325e3ff6` stopped at document navigation; the correction shares the enacted legal access exception with Registry onboarding without bypassing ordinary onboarding after consent. The subsequent run passed `WK_TERMS_BROWSER_FRESH_ACCOUNT_PROMPT`, `WK_TERMS_BROWSER_EXACT_DOCUMENT_ARCHIVE_NO_INFERRED_CONSENT`, `WK_TERMS_BROWSER_ONBOARDING_AFTER_ACCEPTANCE`, `WK_TERMS_BROWSER_ACCEPT_RETRY_PERSIST_RELOAD`, `WK_TERMS_BROWSER_MOBILE_DECLINE_AND_ACCOUNT_ISOLATION`, `WK_TERMS_GOVERNED_ACCOUNT_RETIREMENT_RECEIPT_CASCADE`, `WK_TERMS_BROWSER_RETIREMENT_FIXTURES_REQUIRE_STACK_CLEANUP`, `LOCAL_CLEANUP` and `TERMS_BROWSER_AND_RETIREMENT_ACCEPTANCE`. This confirms governed retirement compatibility and local browser behavior with actual email/password sessions. The fixture release was synthetic, not a legal effective date. No hosted provider round trip, protected CI proof, or Production enactment is implied. The accepted local replay, schema, Auth and browser results do not require repetition simply to establish their existing evidence.
