# MIZIZI Recording research product contract

Status: implementation requirements. Production acceptance requires the complete workflow below.

See the [three-pass implementation plan and acceptance criteria](mizizi-recording-implementation-plan.md).

## Targets and authority

The Admin research workspace supports a published chart edition, one Recording selected from an edition, and an explicitly selected group of Recordings. Selection resolves to immutable Recording IDs and current determination revisions. Show the exact set and policy before approval. Preserve historical editions and current determination checks. Never substitute the latest edition for the selected one.

An authorized steward approves a versioned research grant binding the target set, dimensions, source policy, territory, budgets, expiry, requester and reason. Approval and revocation are append-only decisions with actor and timestamps. The Admin can inspect active, expired, revoked and superseded grants, revoke a stale grant with a reason, and issue a new grant. Revocation stops new source reservations and canonical actions for that grant. Preserve completed evidence and receipts. Show in-flight work and its eventual disposition.

Starting research is a separate explicit action against a current grant. Repeated starts reuse the same work and spend journal. A new grant does not erase earlier knowledge. Target, policy or determination changes require a fresh authorization. Show progress and per-dimension outcomes for every selected Recording.

## Research dimensions

| Dimension | Evidence and result |
| --- | --- |
| Identity | Bound recording version, title, artist, provider object and conflicts |
| ISRC | Normalized code, provenance and independent corroboration under the source policy |
| Registry | Active canonical Track, Release and membership matches, unresolved identities and conflicts |
| Release | Album identity, title, date, type, UPC and track position where evidenced |
| Duration | Milliseconds, version binding, source and disagreement |
| Artwork | Provider artwork identity and availability, provenance and applicable display rights |
| Credits | Credited names, roles, ordering and canonical matches where established |
| Preview | Provider destination and availability by territory, with separate playback rights |
| Destination | Canonical provider page and territory, with identity binding |

Each dimension reports observed, established, contested, unavailable or unresolved with evidence references and dependencies. A search result, title match, ISRC match or availability flag alone cannot establish a version, image identity or rights. Record provider-specific absence and temporary failure separately from verified absence. Researching a URL never grants permission to fetch media or publish it.

## Research and reuse

Read current Registry knowledge and current evidence before spending. Reuse applicable conclusions by exact Recording version, dimension, territory and policy. Track provenance, source lineage, conflicts and dependencies. A changed determination, revoked source or material policy change invalidates dependent conclusions. A failed provider does not erase prior evidence. Use Brave for discovery, including relevant African sources. Apply source classes and independent corroboration to claims, with stronger checks for consequential decisions. Do not require individual publisher certification for discovery.

Use existing Apple, Spotify, MusicBrainz, web and Admin discography adapters where appropriate. Bound requests and concurrency per grant and retain reservations across crashes. Search is a lead. Retain sufficient provider observations to verify facts independently, with sensitive credentials excluded. Avoid repeat requests when retained evidence suffices.

## Enrichment and review

Use the existing typed Registry operations and exact grants, with immutable evidence, state checks, write receipts, independent verification and governed correction. Resolve Registry identity before creating or modifying entities. Reuse active memberships and existing Admin snapshots. Preserve unrelated credits and metadata. Apply only policy-authorized fields with conflict handling and row budgets. Require human decisions for unresolved material exceptions. Keep media display and playback authorization separate from factual research.

The Admin can inspect evidence and decisions, approve or reject exceptions and revoke source or display decisions. Expose why a dimension is held, what was reused, and what was written. A completed job does not imply all dimensions were established.

## Release acceptance

Exercise the real Admin-to-worker path for an edition, a single Recording and a selected group. Prove grant approval, expiry, revocation while queued and running, stale determination rejection, idempotent restart and no cross-target access. Prove all dimensions with positive, missing and conflicting source fixtures. Prove Registry reuse, exact governed enrichment and correction, denial of unrelated writes, and no playback or display without independent authority. Verify bounded spend and reuse on a second run. Promote reviewed SQL through the repository workflow, deploy only changed surfaces, verify the worker and Admin in Production, and retain receipts. A provider pilot or a successful acquisition alone cannot close this product.
