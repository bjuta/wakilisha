# Charts Public Experience & Cultural Intelligence: execution plan

Date: 2026-12-17. Companion to charts-public-experience-cultural-intelligence-20261217.md. Founder requested repository recording before execution. This plan supersedes any earlier suggestion to redesign existing chart URLs.

## Verified baseline and corrections

- Production Gen13 remains accepted; deployed commit 5e3b4608ca034726c1adeb7e3911a53e3dcc0578.
- Three published editions dated 2026-11-30, 2026-12-08 and 2026-12-14, each containing 100 entries. Read-only Production SQL found two canonical Track links, exact slug matches, artwork-bearing entries (entry or linked Track URL), and stored Registry previews per edition. Six of 300 occurrences (2%); 294 lack canonical Track links. Unique Recording count and total provider evidence coverage remain unknown. Stored preview URLs do not establish actual playability.
- Founder confirmed existing public family /charts/top100 and dated edition /charts/top100/2026-11-30. Preserve these routes. Internal hexadecimal edition identifiers are not evidence of an SEO defect.
- Deployed src/services/chartsPublic/playbackEnrichment.ts restricts governed enrichment to canonical Track ID plus slug and excludes governed entries from legacy title-only matching. Preserve identity safeguards. Do not restore fuzzy title matching.
- Founder reports obsolete deleted editions ranking above current editions, weak search visibility, and incomplete chart listening experience. Indexing causes and audience metrics remain unverified.

## Phase 0: complete and commit evidence audit

Inspect actual public ingress for /charts, /charts/top100 and all three dated editions, plus identified retired URLs. Verify HTTP status, initial HTML, canonical, robots, sitemap, structured data, ranked content, and internal links. Establish Search Console indexing, canonical selection, impressions and clicks if authorised access exists; explicitly record unavailable evidence. Identify actual retired URLs rather than guessing. Audit existing MIZIZI authority, research execution, provider evidence, identity keys, public projections, playback and provider entitlements. Count unique governed Recordings across editions and reusable evidence before external research. Record exact source paths, owners, evidence and minimal implementation scope.

## Parallel workstream A: search authority

A1. Fix demonstrated technical SEO defects only, using existing route and SEO infrastructure. Preserve valid historical editions; permanently withdrawn invalid editions return appropriate 404/410; redirect only genuine replacements. Keep drafts out of public indexing. Verify actual public HTML and sitemap after deployment.
A2. Strengthen accurate titles, descriptions, ranked content, methodology and internal links: Charts hub for Kenya music charts, family for Top 100 songs in Kenya, dated editions for historical and weekly queries. Evaluate accurate structured data without promising rich results. No route redesign.
A3. After discoverability is verified, develop permanent shareable achievements, weekly editorial coverage, milestones and citable results. Measure non-branded impressions, clicks, indexed editions and legacy removal. Distinguish technical discoverability from earned authority.

## Parallel workstream B: MIZIZI cultural enrichment

B1. Exhaust existing Registry, provider evidence, chart observations and MIZIZI knowledge before external requests. Identify stable Recording identity and authorised evidence projection. No parallel cultural database.
B2. Separate enrichment (verified public artwork, permitted previews and links), reconciliation (existing canonical identities), and proposed admission (existing governed review). Evidence may enrich without canonical admission; no unrestricted mutation authority. Preserve provenance, confidence, version identity, territory, rights, freshness and uncertainty.
B3. Proposed pilot: top ten Recordings of 14 December edition. Verify correct Recording/version, artwork, Apple Music ID/preview/link, Spotify ID and permitted playback, verified official YouTube video/audio, ISRC, credits and Release relationships as available. Respect provider terms; no extracted YouTube audio or assumed Spotify previews. Record unavailable and ambiguous results; no forced matches.
B4. After pilot acceptance, enrich unique Recordings across all three editions, reusing evidence across occurrences and future editions. Establish recurring gap-driven enrichment only after proven execution.

## Workstream C: public listening experience

Reuse existing player and chart UI. Restore sequential authorised previews, individual playback, verified artwork and external destinations, graceful skipping/unavailability, Artist/Recording/Release exploration and historical edition enrichment. No autoplay assumption. Preserve rank, eligibility, historical snapshots and methodology regardless of metadata availability. Evaluate design changes only after functionality works.

## Proposed targets (not verified commitments)

Artwork coverage 95%; verified playable coverage 80% subject to provider rights and availability; valid published editions in sitemap 100%; ranking preservation 100%. Baseline is 2% Registry-backed artwork and stored previews, not verified total playable coverage. Establish actual search and audience baselines before growth targets. Measure chart plays, listening depth, returning visitors, cultural discovery, identity resolution and evidence reuse.

## Execution and acceptance

0. Commit completed evidence audit.
1A. Targeted SEO correction PR; 1B. MIZIZI authority and enrichment pilot, independently scoped after audit.
2. Enrich three existing editions after pilot passes.
3. Restore public playback using verified evidence.
4. Establish recurring enrichment lifecycle.
5. Historical intelligence and distribution.

Use project deployment workflow, Cultural Operating Layer Doctrine, Language and Tone Bible, and operator working instructions. Diagnose first, smallest viable patch, preview acceptance, actual public ingress and real client class, governed production release and Finish. No new tables, migrations, Edge Functions, schedulers or CI workflows unless existing capability is demonstrably insufficient. No Production mutation authorised by this planning record. Preserve Gen13 and historical evidence. Record blockers, qualifications and decisions explicitly.
