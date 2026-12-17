# Charts Stage 1: cultural research mandate v1
Status: proposed design, not runtime authority or implementation acceptance. Builds on Stage 0 disposition and MIZIZI canonical product contract dated 24 October. Charts, MIZIZI, Registry only. No UI redesign.

## Contract
A mandate asks a bounded cultural question about an existing governed Recording, independent of canonical Track admission. Charts submits a knowledge gap, not a provider search instruction. MIZIZI owns investigation; provider adapters own acquisition; Registry owns canonical mutation. The following are logical contract fields, not a new table or API authorization:
- mandate version, workspace, requesting authority, purpose, idempotency key;
- subject type recording, exact governed Recording ID and determination revision/fingerprint; verify UUID compatibility rather than coerce IDs;
- questions: identity/version, Release context, artwork, permitted listening destinations and previews, credited contributors where supported;
- existing evidence references, permitted source capabilities, territory, permitted retention/display/playback, expiry, revocation;
- bounded request/time budget, retry policy, deadline, cancellation, actor/grant and audit correlation;
- per-question conclusion, evidence references, alternatives, uncertainty, freshness, next action; independent publication disposition.
Deduplicate by workspace, subject identity, question family and policy version; reuse fresh evidence across editions. A changed determination revision invalidates affected conclusions pending revalidation. Never use rank, title similarity or fixed provider search confidence as identity.

## Execution and authority
1. Validate requesting authority and exact subject against governed determination; no private freeze exposure.
2. Read existing permitted knowledge and identify unanswered questions.
3. Select approved acquisition capabilities per question; reuse Apple Music/Spotify adapter code, not manage_registry or Artist submission credentials. No provider entitlement inferred from deployment. YouTube only after approved acquisition and display authority established.
4. Retain source observations with exact provider object, source family, time, territory, original context, fingerprint and usage restrictions. Reconcile candidate versions using ISRC where available, duration, artist, Release, version and corroborating evidence; ISRC alone is not infallible. No fixed score threshold authorizes a match.
5. Record established/supported/unresolved/contested/unknown standing separately from case lifecycle and publication. Preserve contradictory evidence and reasons. Unavailable or prohibited is a valid field outcome. Independent verification required for automatic public projection under explicit policy; ambiguous material identity escalates.
6. Publish only permitted fields through existing Charts private identity join, with field-level provenance internally and public-safe attribution. Never mutate ranking, score, frozen titles, source coverage or canonical IDs. Preview availability is territory/time dependent; skip unavailable entries. Revocation or expiry removes affected enrichment without rewriting historical ranking.
7. Canonical admission, if proposed, is a separate existing typed Registry operation, grant, Hold check, independent verification and receipt. No automatic admission.

## Reuse and gaps
Existing cases support recording subject and separate epistemic/mutation/publication/delivery states. Existing receipt links accept only enumerated authority objects; verify registry_evidence_assertions semantics and typed writer before any extension. Resource binding is case self-binding, not Recording association. Do not create parallel case, evidence, provider or identity store. Existing October draft research stack must be reconciled with current main and preview before runtime changes; no historical migration replay. No schema, Edge or scheduler changes authorized by this design alone.

## Pilot acceptance
Latest published edition top ten exact governed Recording identities; snapshot ranking digest before/after. Prove authorised provider access and permitted use first. Record evidence reuse and actual request counts. Cases: exact match, alternate version, ambiguous match, missing preview, policy prohibition, expired/revoked evidence, retry/idempotency, unauthorized actor, repeated Recording across editions. Require zero false identity promotions in independently reviewed pilot, zero ranking changes, zero unauthorized canonical writes, zero private evidence leakage. Report artwork and playable coverage separately; no forced target or fabricated provider availability. No production pilot before Preview acceptance and existing release workflow. SEO independent.
