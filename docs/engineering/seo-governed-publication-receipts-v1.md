# Governed SEO publication receipts: offline parity contract v1

**Work item:** #1377  
**Status:** original offline parity tranche; subsequent lifecycle and operational acceptance are recorded below.  
**Current historical acceptance:** [13 December 2026 Production and scheduler acceptance](#production-and-scheduler-acceptance-13-december-2026). Earlier deployment statements are tranche-specific, not current release authority.

## Purpose

The current `wakilisha-accepted-prerender-index.json` proves static file integrity, not whether a publication, correction, withdrawal, visibility change or canonical route change occurred after capture. A timestamp on `seo-metadata-manifest.json` does not prove source freshness.

This tranche adds `scripts/seo/verify-governed-publication.mjs`, a **read-only, offline comparator and artifact audit**. Its presence does **not** make an arbitrary JSON file a valid source of publication authority. A future source collector must produce both receipts under separately verified, consistent, bounded, read-only source access.

## Inputs and trust boundary

Two JSON receipts, independently pinned by the release operator, have:

- `format: 1`, `origin: "https://wakilisha.africa"`, `complete: true`, an immutable transaction/source `sourceEpoch` digest, and a UTC `capturedAt`.
- Exact, complete `surfaces` for **static, magazine, artists, releases, tracks, genres, labels, guides, briefings, charts, playlists, people, organizations, taxonomy, and authors**. Each surface carries `complete: true`, the common `sourceEpoch`, `rowCount`, and an exact SHA-256 `digest` over its complete canonical input. Empty surfaces are explicitly represented.
- `routes` with canonical `path`, governed `source`, stable `subjectId`, immutable `revision` SHA-256, and `seoSha256` for the actual rendered SEO head block. Duplicate canonical paths, conflicting subject ownership, private paths and unknown sources fail closed.
- `retired` route receipts with exact previous path, source and subject, `eventSha256` and one of `withdrawn`, `private`, `superseded`, or `redirected`. Redirects must name an active target with the same source subject; nonredirect retirements cannot contain a target.

Do not populate source digests from merely the public route inventory. They must reflect the underlying canonical publication state, including visibility, relationships, metadata/credit updates, and withdrawals. Otherwise the contract cannot detect a source mutation. Both receipts must be generated from **complete source scans**, not page- or request-limited samples. The future collector must separately verify publication capability/identity and exact transaction consistency. A self-reported `complete: true` is not sufficient evidence of either.

**This version does not create or authenticate those receipts.** It does not sign receipts, fetch current production state, or generate publication snapshots. No automatic release may rely solely on receipt content, regardless of hashes.

## How to inspect without network calls

The verifier requires caller-pinned SHA-256 digests and files from a separately authorized source and accepted snapshot generation:

```bash
export WAKILISHA_ACCEPTED_PUBLICATION_SHA256="<exact-accepted-receipt-sha256>"
export WAKILISHA_CURRENT_PUBLICATION_SHA256="<exact-current-receipt-sha256>"

node scripts/seo/verify-governed-publication.mjs --plan \
  /absolute/accepted-publication.json \
  /absolute/current-publication.json \
  /absolute/accepted-snapshot

node scripts/seo/verify-governed-publication.mjs --verify \
  /absolute/accepted-publication.json \
  /absolute/current-publication.json \
  /absolute/accepted-snapshot
```

`--plan` refuses to approve snapshot reuse if any source surface digest/row count, route revision, SEO digest, publication membership, or governed retirement differs. Missing retirement evidence, path reuse, torn scans, replayed retired route history, changed state within one source epoch, an older supposedly current receipt, and tampered pinned receipts all fail closed.

`--verify` additionally checks each public route's actual HTML canonical/robots/JSON-LD SEO head digest and sitemap membership. It rejects unexpected public sitemap URLs or retired HTML/metadata/sitemap entries. Source scans and rendered output must agree.

For a newly generated, separately pinned candidate (not reuse of an existing snapshot), the same verifier also accepts:

```bash
node scripts/seo/verify-governed-publication.mjs --verify-candidate \
  /absolute/accepted-publication.json \
  /absolute/current-publication.json \
  /absolute/new-candidate
```

This mode validates the same receipt transition, including exact retirement lineage and newly recorded historical retirements, then audits candidate HTML, sitemap and retirement exclusion against the **current** receipt. It reports only `GOVERNED_PUBLICATION_CANDIDATE_PARITY=PASS`, never the existing snapshot-reuse parity markers. The result explicitly reports `GOVERNED_PUBLICATION_ORIGIN_HTTP_VERIFIED=false` and `PUBLICATION_ACTIVATION_AUTHORITY=NONE`. It does not establish provenance, a fresh independent source read, live HTTP 308/410 behavior, or an accepted immutable release. All those gates remain required.

The three parity modes have **zero Production HTTP/SQL/Edge requests** and cannot mutate files; the separate retirement-plan mode writes only a fresh private output file. A PASS is valid only for source receipts that have independent provenance and a verified publication epoch.

## Release boundaries

1. **Do not insert this into the default `npm run build` yet.** The current 3,328-route accepted snapshot has a v1 *file inventory*, not the independent v1 *publication source receipt* defined here. This tranche must not break its deployed code-only release.
2. The out-of-band, rate-limited publisher will first generate stable receipt pairs from canonical sources, then materialize new SEO output with explicit retirement/redirect behavior; it must validate a consistent source epoch before activation.
3. A withdrawn route that still resolves to an SPA fallback HTTP 200 is not yet a valid retirement. The future publication slice must configure and test exact public 410/308 behavior on the canonical frontend origin and public CDN, with rollback semantics.
4. Before merge or Production Finish of that future runtime: independently compare the latest source receipt; run the accepted snapshot seal/check, default build (zero source fetches), permanent SEO tests, direct-origin/browser SEO, and post-activation gateway workload review.
5. No SQL migration, Supabase Edge deploy, frontend deploy, or runtime source authority is conferred by this contract-only change.

## CI consolidation

The new scenarios extend `test/seo/public-vertical-seo-contract.test.ts`, which is already in the protected Critical suite. They add **four coherent contract cases**, not a new permanent test file or a new CI workflow. Existing SEO offline-build assertions remain authoritative for a separate invariant and are not duplicated.

Source fixture tests cover unchanged replay, new publication, corrected content, withdrawal, route move, incomplete/older source capture, forbidden paths, canonical-route ownership, tampering, sitemap/index parity, and retired HTML exclusion. They are contract tests, **not** live authorization or Source Registry acceptance tests.

## Remaining issue #1377 gates

This PR is only the receipt and pure comparison foundation. The following remain **open and must not be reported as complete**:

- Governed out-of-band read-only source collector with complete source epoch and verifiable receipt provenance.
- Bounded restartable materialization, replay/idempotent publication lineage, and immutable artifact pinning.
- Real withdrawal/redirect origin HTTP semantics and rollback behavior.
- Independent current-source acceptance, staging/preview verification, end-to-end browser and load acceptance.

## Gate B: bounded out-of-band source evidence scan

The next stage is scripts/seo/collect-governed-publication-source.mjs. This is a **pre-publication source evidence collector**, not a complete v1 receipt generator, static HTML renderer, approval mechanism, or Production deployment. Its output explicitly records publicationReceipt=false and publicationActivationAuthority=false. The scan does not satisfy the v1 route and SEO receipt contract on its own.

**Scope.** The existing package.json already pins pg 8.11.5. This command must run only out of band from the frontend build, in an explicitly authorized maintenance environment. Its --inventory mode requires no credentials or network. Its --collect mode needs an explicit *private* environment configuration and a new, absolute evidence file path. Never put database credentials in PRs, logs, command transcripts or chat.

Connection environment:

- WAKILISHA_SEO_SOURCE_PROJECT_REF: pgzizndxdyhqmtyywjmt
- WAKILISHA_SEO_SOURCE_DB_HOST: db.pgzizndxdyhqmtyywjmt.supabase.co
- WAKILISHA_SEO_SOURCE_DB_ROLE: supabase_read_only_user
- WAKILISHA_SEO_SOURCE_DATABASE_URL: exact TLS PostgreSQL URI for that host and approved role, with password supplied by the accepted private secret process; no connection string overrides
- WAKILISHA_SEO_SOURCE_DB_CA_FILE: absolute path to the project's verified PEM **database root CA**, downloaded through the authenticated Supabase Dashboard → Database Settings → SSL Configuration → Download Certificate. Never retrieve CA trust from the unverified TCP endpoint or use TLS verification bypasses.

**TLS trust (verified after the network incident):** The collector now fails closed without a valid, non-symlink project CA PEM, checks that its X.509 certificate is a current CA, and configures the direct PostgreSQL driver with `ssl: { rejectUnauthorized: true, ca: <approved certificate>, servername: db.pgzizndxdyhqmtyywjmt.supabase.co }`. Transport may use the already approved Lightsail SSH forward, but TLS must continue to validate the *original database hostname*, not `127.0.0.1`. Supabase documentation explicitly requires the Dashboard certificate for verified PostgreSQL TLS. A private reader URI remains a separate requirement. No permission change, SQL mutation, or paid IPv4 add-on is part of this work.

**Read-only role evidence.** On November 14, the database role catalog established that supabase_read_only_user is login-enabled, BYPASSRLS, non-superuser, not CREATEROLE/CREATEDB, with SELECT on all 229 Public and 92 Editorial tables and no table-level write grants. That is a metadata check, not proof that the credential, direct-host connectivity, or a live collector run is available. The collector independently verifies transaction mode, role, BYPASSRLS, selected table privileges and zero DML grants at runtime. No role creation or SQL migration is proposed here.

**Operator syntax after connection authority approval:**

    node scripts/seo/collect-governed-publication-source.mjs --inventory
    node scripts/seo/collect-governed-publication-source.mjs --collect /absolute/private/unique-source-evidence.json

The approved role connects over TLS with peer validation. A single PostgreSQL REPEATABLE READ READ ONLY transaction covers the complete allowlisted scan. The fixed inventory contains **40 existing source tables and 383 selected columns**, plus three static route/code authority files. It includes Registry relationships and credits, SEO overrides, Magazine publication and featured guides, public Resource Index, People/Organization identity links, Playlist publication versions and lifecycle, Chart editions/entries/aliases, and image references. Both public and nonpublic source states are fingerprinted conservatively so withdrawals and status changes are not concealed by published-only filters.

Each source query pages 250 rows with fixed ordering. Limits: 20,000 rows per table, 100,000 total rows, 600 source queries, 90-second wall-clock budget, query/lock/connection timeouts. A missing/invalid table, unexpected role, RLS-filtered read, write grant, incomplete page, content tamper, or transaction identity change **fails closed**. The scan commits only a read-only transaction and writes a new mode-0600 output JSON exclusively after success. Individual source rows, content bodies and credentials are never written to this evidence file. Source surfaces are deterministically hashed and a sourceEpoch digest changes when relevant scanned source content changes or disappears.

**No false authority:** The result is kind=wakilisha-governed-source-scan, not a source-signed publication receipt. The separate governed publisher must still establish independent executor provenance, exact publication route inclusion/exclusion and retirement events, renderer digest binding, accepted immutable snapshot, redirect/410/308 behavior, and a complete preview/Production release gate. Hashes and database role declarations alone cannot authenticate an arbitrary uploaded receipt. Overinclusive draft changes may intentionally invalidate a scan until a narrower canonical projection has been reviewed.

**Acceptance so far:** local Node mock harness 13/13 PASS; JavaScript syntax PASS; exact GitHub source blob matches local tested bytes. Independent read-only schema audit: 40/40 tables and 383/383 selected columns present, the existing role can SELECT every one, and has zero table DML grants. Two consolidated permanent contract cases extend the existing test/seo/public-vertical-seo-contract.test.ts; no new workflow or permanent standalone test file. Live Production SQL transaction acceptance, real client connectivity, and end-to-end publication are **not yet accepted**.

**What must not change in this stage:** the full frontend build, accepted SEO snapshot validator, Lightsail runner, Supabase SQL, Supabase Edge, Registry writers, and current deployed #1376 frontend release. Issue #1377 stays open until the complete publication/withdrawal lifecycle is proven and released.

**Governed source correction (14 November 2026):** The initial inventory mistakenly listed two filtered API views as physical source tables: public.wk_guides and public.wk_resource_index. Both views filter or assemble the underlying publication state, so they cannot independently prove withdrawal/correction coverage. They have been replaced by the actual physical authorities: public.guides and editorial.resources, editorial.resource_aliases, editorial.article_resources, and editorial.registry_artist_resources. The updated inventory consists of **40/40 physical tables, 383/383 selected columns and 40/40 declared unique keys**. Independent read-only Production catalog checks confirmed all selected columns, SELECT access for the exact reader role, and **zero table-level write privileges**. No indexes, view definitions, migrations, SQL mutations or Production frontend changes were made. The former two-view count/distinct compatibility exemption is no longer required; future sources without declared unique keys remain subject to an explicit reviewed cardinality gate. Current source authority is still marked `review-required` until an approved direct client scan is accepted.

## 22 November source-authority expansion: immutable Article publication state

The original 14 November **40-table/383-column** managed source scan is historical evidence. It predates the Alusa Continua publication and does not include the public Article publication snapshots or their immutable Editorial versions. Those omissions are material: `wk_articles` is an editable working record, not the canonical public Article version. A read-only Production reconciliation found **one** of 208 active Article publication snapshots already differs from its working Article's excerpt.

The reviewed source scanner therefore now fingerprints **42 physical tables**, adding:

- `public.wk_article_publication_snapshots`: published Article ID, Resource/version pointers, visibility via active snapshot, exact published headline, excerpt, SEO, hero asset URL and lifecycle timestamps, including retired `is_active=false` records.
- `editorial.article_versions`: all immutable Article versions, publication/correction fingerprints, content, hero media and version lifecycle state.

Both additions have been independently verified on 22 Nov as physical tables with declared unique `id`, SELECT privilege for `supabase_read_only_user` and **no INSERT/UPDATE/DELETE/TRUNCATE** grants. Together they contain 533 rows at this checkpoint (210 snapshots + 323 versions), within the scanner's existing budget. The expansion changes the managed SQL query SHA, table/surface digests and source epoch. No 14 November capture or old 40-table wrapper may be reused or relabeled as the new 42-table source epoch.

The native managed read-only query path remains separate from database-admin `execute_sql`. The managed adapter still returns only counts/digests in one statement and requires independently pinned two-capture replay. The scanner is **not** a signer, route materializer, immutable release or Production activation authority; #1377 remains open. No SQL, Edge or Production frontend mutation is authorized by this expansion.

## 10 December current-main reconciliation (source-only; publication HOLD)

Accepted deployed main `33429c406cd5c067da2f3e82bc65c6a4ca8b7d1a`; 290 migrations. Preserve historic 14/22 November evidence without relabeling it as current. Catalog-only read against the current Production project: the exact 42 physical tables and 423 selected columns in the existing scanner are present, all 42 grant SELECT to supabase_read_only_user and none grant table-level INSERT/UPDATE/DELETE/TRUNCATE. No source rows scanned, no live managed role execution, no data mutation. The 8 December chart disclosure policy remains intact; no reader grants or RLS modifications. This establishes compatibility, not complete publication coverage.

Reconcile existing draft #1379 into exact current main without rewriting history. Preserve the accepted Article snapshot/override contracts and all current SEO tests. Carry forward the existing two collector scripts and four grouped source-scanner cases into the one existing SEO test file. Expand the repository static fingerprint to the existing metadata renderer, Magazine/sitemap builders, assembler, source collectors, route authority and SEO metadata Edge source. This changes static/source epoch authority; historical captures cannot be reused. The managed SQL comment derives the current allowlist length. The assembler and replay now share exact scanner-envelope integrity validation: known table identities, row totals/budget, current query digest, read-only provenance flags, derived surface digests and source epoch; old count-only synthetic evidence is rejected. These are integrity checks, not authentication or publication authority. Direct-DB connector remains unaccepted; the existing authenticated managed read-only execution class is the intended operational path.

Remaining gates: independent managed-role full source capture/replay with bounded runtime proof; assess coverage against current route and public metadata dependencies (including chart methodology, route bindings, aliases, public People/Organizations and Media authority); verify actual route/source publication and retirement receipts; materialization/410/308/rollback/activation. Do not run the source query from database-admin connector, use a service role, resume live build fanout, or merge this draft on static evidence. No SQL/Edge/frontend or default build changes. No new test file or workflow.

## Bounded metadata discovery and source identity

The existing live metadata collector now requires exact count and unique source identity across ordered 500-row pages, with a 20,000-row per enumeration ceiling. Detail requests are capped at 250 IDs and must return exactly the requested identity set. Article discovery requires both active and published snapshots and checks current eligibility again when reading detail metadata. The metadata pass reuses the same ordered credits already used to select sitemap routes, rather than issuing a second unbounded relationship query. A conflicting route identity, incomplete count, missing detail, provider lookup failure, conflicting provider images or duplicate active override fails closed. The new helper is covered by the existing SEO source static evidence allowlist. These controls detect truncation and identity errors; they do not turn independent API requests into an atomic database snapshot. The public resolver parity, full governed source-to-route binding, retirement semantics and independent acceptance remain separate requirements. No live deployment authority is conferred.

## Integrated canonical Track and materialization contract

The public Track resolver and SEO enumerator share the existing semantic-slug and bound-primary ordering rule. Canonical discovery requires the same Artist UUID tie-break, includes stored and semantic scoped lookup matches across all active primary credits, and refuses ambiguity or the public resolver's 500-credit scope overflow. No credit or Registry mutation is authorized. Release and Chart resolver coverage still requires separate complete source binding.

For full-source format-2 projection only, the renderer now emits exactly the independently pinned metadata route set (plus explicitly nonindexable utility shells), with a `governed-seo-inventory.json` control file carrying the source epoch, exact metadata-byte SHA-256 and sorted paths. Root, Magazine and the special flat `/sitemap.html` route must be in that input. The collector includes methodology and sitemap static routes. The same inventory helper audits the emitted HTML, sitemap links, manifest digest, exact canonical and robots membership, and rejects unexpected HTML or symlinks. The sitemap builder consumes that inventory rather than taking a union of legacy seed paths; the seal/restore path preserves the control file and flat sitemap. Existing format-1 Article repair and legacy accepted snapshot builds retain their existing compatibility path. A governed candidate receipt now additionally requires independently pinned `manifestSha256` matching the exact inventory and source epoch, and the offline verifier refuses a missing marker or mismatching artifact. Existing legacy receipt verification remains compatible, but cannot stand in for strict candidate acceptance. The inventory is an output integrity check, not authenticated source authority, freshness or activation permission. Complete source/retirement acquisition, semantic entity data, event-triggered publisher and atomic origin activation are still required by #1377.

The existing verifier also supports `--emit-origin-retirements ACCEPTED.json CURRENT.json SNAPSHOT_DIR /absolute/new-retirements.conf` after strict candidate and transition verification. The private plan file is created exclusively outside the public artifact; it emits only exact old-route locations (slash and non-slash) with same-subject 308 targets or 410 for nonredirect retirements. It refuses unsafe paths and conflicting targets. This is **not** a server installation or activation command; the actual canonical Lightsail/Nginx/CDN integration, fresh source recheck, atomic release and rollback remain unaccepted. A local disposable Nginx fixture validated 200/308/410/404 and a tracked query variant; this does not establish Production origin behavior.

Strict artifact parity also requires a current `sourceEvidenceValidUntil` from independently approved source replay, at most 15 minutes after capture, and refuses expiry or a future capture. This is a validity check, not authentication of self-supplied receipts. The canonical frontend wrapper explicitly holds governed inventory activation until independent current-source provenance and the atomic origin publication contract are integrated and accepted. Legacy accepted snapshots are unchanged. The permanent SEO test now includes a synthetic 1,000+ route full-source render → both sitemaps → seal → fresh shell restore → exact inventory audit; it is not a Production capture or an activation receipt.

## Local dedicated-reader publication projection

The existing sitemap metadata implementation is shared between the Edge handler and a bounded SQL adapter; no second route generator is introduced. The adapter allows only reviewed columns, parameterizes values, requires exact ordered page counts and has no write methods. The new restricted public resolver function returns only selected public Person, Organization and Playlist fields under the already-approved read-only repeatable transaction role. It grants no broad RPC access. Public rows and table fingerprints are acquired together, and two captures must agree on the metadata bytes and source epoch before output. Published Chart editions are included as distinct source subjects. This capture is not an accepted artifact or activation receipt: retirement event binding, complete structured entity/semantic content, automatic publication and origin activation remain required.

## Dedicated-reader Chart transport

The existing Chart resolver retains its service JWT transport, ACL, owner and integrity checks. Its only added transport permits the dedicated reader in a read-only repeatable transaction through the private SEO resolver. The direct reader RPC remains denied. Synthetic populated Chart reader parity, private-field exclusion and corruption rejection are exercised against the actual resolver in an isolated local clone. These fixtures do not claim Chart publishing workflow or Production activation acceptance.

Provider artwork enrichment is restricted to typed Registry Artist, Release and Track UUIDs. Chart text IDs, publication snapshots and unrelated taxonomy identities cannot enter Registry provider reads; provider records must match the requested entity type, status and ID.

## Governed route identity and transition planning

Article metadata retains the immutable snapshot sourceId while separately carrying the underlying Article subjectId and immutable version revisionId. Chart programme and dated edition identities remain distinct. The source-pinned assembler has an explicit managed-publication mode that requires the independently accepted previous receipt and an independently acquired, checksum-pinned retirement-event envelope bound to both epochs. Missing routes are never converted to guessed redirects or withdrawals. This mode holds unresolved ownership, path reuse, incorrect targets, event tampering, retired-path resurrection and changed historical redirect targets. The existing managed-projection mode continues to hold any missing baseline route. A candidate receipt binds exact projected metadata, the validated managed source scan, every rendered SEO digest and the inventory audit; it conveys no origin activation authority. Event acquisition from existing lifecycle/alias authorities, first live receipt reconciliation, real-browser acceptance and the activation/scheduler path remain separate gates.

## Delivery staging and origin activation boundary

The out-of-band `governed-publication-stage.mjs` coordinator requires a privately sealed fresh Vite shell and independently accepted metadata/receipt. It uses the existing strict dedicated-reader collector, compares the two source captures, and holds unresolved retirements rather than manufacturing events. It does not send SQL credentials to offline renderers, denies their network operations, runs the existing artifact audit, and retains private evidence and an exclusive pending-candidate marker. Unchanged epochs do not rebuild. A pending candidate or abandoned lock must be reconciled before another run. The coordinator cannot activate Production; an operator must independently reconcile and accept the pending candidate, including freshness, before clearing it. No scheduler is installed by this milestone.

The origin switch module is a primitive for the canonical frontend runner, not a second deployment command. It binds an immutable release root and verified retirement rules in one Nginx include, refuses conflicting exact locations, replaces the include in one filesystem operation, validates Nginx before reload, and restores the previous configuration on failed validation or health probe. Old workers may continue to serve the prior generation while draining. The disposable local Nginx test covers 200/308/410/404, query preservation, conflicting locations, invalid configuration, failed health rollback and explicit rollback. It does not validate the actual Lightsail virtual host, old asset continuity, TLS/CDN cache, interrupted-operation journal, or the complete browser path. Keep the canonical Production runner activation HOLD in place until those are accepted. Independent live retirement acquisition and initial legacy receipt reconciliation remain required. The existing disposable SQL CI lane now verifies the exact 292-to-294 migration delta using the already accepted TypeScript comparator; populated replay remains runtime acceptance rather than adding another CI lane.


### Managed single-statement source transport (December 13, 2026)
The already authenticated Supabase CLI 3.1.0 read-only endpoint reports READ COMMITTED. The direct-reader repeatable-read contract remains intact. Migration `20261213052147_seo_managed_statement_snapshot_v1.sql` (SHA-256 `dec76f15f04df3acebe4aeb01c090c7273707f0696f143ff3a3bbfeea99db851`) installs only private SEO resolver copies, pinned dependencies and a single guarded resolver bundle. No public ACLs, writer grants or database-token activation. The actual operator disposable-clone run proved 3,153-route byte-stable metadata parity with the original collector, two independent captures, restricted reader denial and original ledger 294 restoration. This is not a Production source epoch.

The coordinator now invokes `--collect-managed-statement` with the previously authenticated absolute `WAKILISHA_SEO_MANAGED_CLI` path. The v4 receipt binds statement identity, complete source fingerprints, minimized offline relations/public resolver digest, immutable Article digest and canonical renderer metadata digest. Raw relation rows are transient, not exported into the receipt. v3 repeatable-read receipts and old SQL guards are unchanged. The existing disposable worker replays 292→294→295, compares public/editorial generator bytes 294→295, exercises the populated fixture and a concurrent approved-cover withdrawal, then deletes the clone before existing worker checks. No new workflow. The new protected receipt and schema seal must be attached only after a genuine successful run; Production deployment remains HOLD. Legacy origin observations and identity bindings remain observation-only until a separately verified initial adoption path completes.

Clean local replay provisions the already-existing hosted reader identity through the existing `supabase/roles.sql` local bootstrap only, as a NOLOGIN role with no password or extra grants. This avoids adding a hosted role-creation migration or a parallel Auth startup path. Never use `--include-roles` against Production.

### First legacy adoption planning boundary (December 13, 2026)

The existing governed transition requires an actual previously accepted governed source epoch. The legacy origin does not have one. The pure `planLegacyAdoption` entrypoint shares the existing transition checks but requires a separately pinned normalized legacy baseline rather than a fabricated accepted receipt. Its format 1 `wakilisha-normalized-legacy-adoption-baseline` envelope is a **new normalized input contract**, not a claim about the existing private observation file format. It binds SHA-256 pins for the original origin observation, exact legacy manifest, accepted artifact index, identity evidence, and separately observed existing retirement rules. Every observed indexable path must have exactly one independently reconciled subject binding; existing retirement history is explicit. The normalized envelope is pinned using SHA-256 of the canonical lifecycle serialization. A legacy retirement event envelope binds this baseline digest and the real current source epoch, not an invented previous epoch. Same-path ownership is retained without claiming historical source-revision parity; missing paths HOLD absent independent events. Existing redirect and withdrawal guards remain in force.

The planner is not a live evidence adapter, source authentication, candidate receipt generator, scheduler or activation authority. The actual private legacy observation, manifest, and identity binding formats and bytes must be inspected before writing that adapter. Current capture provenance/freshness, artifact auditing and actual origin continuity remain separate. The normal staging coordinator and Production HOLD are unchanged. Existing lifecycle test case is extended; no new permanent test file or workflow.

### Historical ownership reconciliation (December 13, 2026)

The operator supplied the original observation and managed identity files. Their byte SHA-256 values match the previously accepted pins `2d0cbe0548366456c75080e52e8d5fbe20dbcfcae0b3e1168a282c813641ea8b` and `e63be286c26f05f85edf1148c474ed1f33e1dbe75dd9edd042d9a6c9f10707db`. The new offline `governed-legacy-observation.mjs --reconcile` reader consumes those actual format-1 contracts, verifies the shared manifest pin, joins exactly by path and Article snapshot or dated Chart programme ID, and emits 3,324 distinct historical owners (208 Article, two dated Chart bindings). Legacy root duplication and the three sitemap-only paths are explicitly classified: /search and /player/full robots mismatches, /sitemap.html missing primary SEO block. These are not retirement events. Six additional HTML files are non-manifest utility shells. Unknown exceptions and unused bindings fail closed. The exact locally executed adapter blob is `427f17b631049dd9084b8a005c21738dedbca107`; real-file reconciliation and eleven tampered-input rejection cases passed under Node 22. The private reconciliation output SHA-256 is `715b3a090fbb7d94e330dfb636c906c727ac512f6d618e1ea13d23093b8c7f90`. No private rows or evidence bytes are committed.

This is historical ownership observation, not the normalized adoption baseline: the uploaded files record the manifest, Nginx dump and entry asset checksums but do not include the actual artifact index, origin configuration or independently reconciled prior retirement rules. The adapter therefore emits `artifactIndexVerified:false`, `originRetirementsVerified:false`, no source epoch and no activation authority. Do not promote its output to a governed receipt or infer an empty retirement history. Candidate staging, actual origin continuity and independent current source acceptance remain held.

### First-adoption staging and candidate verification

Use the existing private staging runner's explicit `--stage-legacy PRIVATE_STATE FRESH_VITE_SHELL LEGACY_MANIFEST LEGACY_BASELINE [RETIREMENT_EVIDENCE]` mode with independently accepted `WAKILISHA_LEGACY_BASELINE_SHA256` and `WAKILISHA_ACCEPTED_METADATA_SHA256` pins, `legacy-artifact-index.json` and `legacy-redirect-evidence.json` beside the canonical baseline, existing fresh shell pin and existing managed CLI. Canonical baseline bytes are both the byte pin and lifecycle pin. The stage reuses bounded acquisition, offline rendering, lock and pending record; no prior epoch is invented. Missing routes HOLD. The separate `--emit-legacy-origin-retirements` verifier reopens pinned evidence, audits actual new artifacts, recomputes route ownership from the manifest, replays the first-adoption lifecycle and compares full retirement history before emitting a nonactivation plan. Optional event input must be independently pinned, linked to the baseline and real current epoch. Normal staging is unchanged. The canonical HTTPS origin switch can preserve equivalent existing relative 308s with exact target and query preservation; conflicts HOLD. Actual canonical server preimage, retained assets, exclusive deployment lock, rollback and live acceptance remain prerequisites. No activation authority is created.

### Journaled first-adoption origin transaction

`governed-origin-transaction.py` consumes an independently pinned origin dump, historical full file inventory and candidate tree seal under a nonblocking origin lock. It verifies actual site and redirect snippet bytes against the dump, retains the old root untouched, copies only old immutable assets with exact parity (rejecting conflicting same-name bytes), preserves every other site directive, and atomically replaces the one canonical root line with the immutable root and additional retirement locations. The existing numbered-track include stays intact. Private preimage, candidate configuration and pending journal are durably recorded before release preparation; health-probe failure invokes the existing rollback primitive. An unfinished journal blocks blind retry, including after a successful origin probe until external Finish. The caller must establish a shared lock across all deployment writers, independently pinned source and retirement acceptance, bounded freshness and actual verified direct/public HTTP and browser probes. This transaction is not a production CLI and does not authorize activation. Existing disposable Nginx acceptance exercises successful activation, old-asset delivery, redirect query preservation, security route preservation, rollback, drift, collision and lock rejection. The legacy frontend guard remains unchanged.

### Explicit canonical first-adoption release

The v6 wrapper accepts `--governed-legacy` only with absolute private `WAKILISHA_LEGACY_EVIDENCE_DIR`, `WAKILISHA_GOVERNED_STATE_DIR`, independently accepted `WAKILISHA_LEGACY_BASELINE_SHA256`, `WAKILISHA_ACCEPTED_METADATA_SHA256`, and existing authenticated `WAKILISHA_SEO_MANAGED_CLI` (3.1.0). The evidence directory contains the three sealed historical files plus the exact original `seo-metadata-manifest.json`. Optional retirement event file and pin are accepted by the existing stage contract. The wrapper keeps exact merged-main/dependency/critical-test authority and delegates only the explicit governed mode to the Python caller. The ordinary code-only build keeps its old offline contract and must never route a governed snapshot through live rsync. Legacy activation now shares the origin lock and refuses a retained first-adoption journal. No automatic old-writer unlock or journal deletion is permitted.

The caller uses the accepted Lightsail SSH identity, preflights the pinned nginx dump and old artifact HTTP, obtains provider-published Cloudflare Origin CA roots over validated HTTPS, validates the live origin hostname and TLS chain, and uses normal public HTTPS verification. Real Chromium direct-origin navigation uses an explicit leaf SPKI exception derived only from the separately CA/hostname-verified TLS session, not global certificate-error suppression; public Chromium has no exception. The full existing build audits and fresh Vite shell precede bounded managed staging. Before the atomic switch, a second independent managed capture must match epoch, metadata and Article fingerprints within the original freshness window. Transfer, receipt and retirement plan pins are verified on the origin. The synchronous probe channel returns PASS only after new HTTP/retirement/asset and real browser checks; negative or lost response triggers rollback while the remote transaction is alive. An interrupted process leaves a pending journal and requires reconciliation. The caller does not claim workload or accepted-receipt Finish; `PRODUCTION_FINISH=HOLD_WORKLOAD_AND_ACCEPTED_RECEIPT` is explicit. First-adoption activation is not proof of repeated governed publication, code-only governed reuse or scheduled invocation. Actual Mac build, authenticated SSH, origin CA and CDN/browser acceptance remain release tests. No configuration or credentials changed in this rehearsal.

## Successive governed publication, recovery and acceptance

The explicit repeat modes extend the same canonical v6 frontend runner. They do not change the ordinary offline `npm run build` contract or unlock the legacy rsync path. Generation 1's original journals remain the genesis evidence. The origin derives a linear accepted chain from immutable records under the existing origin lock, independently pins its tip, checks the complete Nginx dump and active/rollback inventories, and refuses forks, orphaned records, unresolved attempts and drift. Local generation records bind the exact retained pending, receipt, stage result, source and activation captures. A new generation requires its own independently accepted checkpoint; an origin switch alone grants no publication acceptance.

### Source decision and bounded retirement acquisition

On a repeat stage, missing routes first undergo the existing pure lifecycle comparison. When the canonical caller enables automatic acquisition, a single additional authenticated read-only statement combines the same complete managed public projection with bounded (at most 100 requested paths) narrow source facts for those exact prior subjects. No requests are issued for unchanged route membership. Registry artists/releases/tracks/genres/labels, guides/authors, Magazine Article identity, Playlist/People/Organization Resource identity and Chart programme/edition identity are covered by explicit fixed relations. The statement's role, query, snapshot, exact source epoch, metadata and Article fingerprints must match the staged capture. The later independent activation capture must still match the source epoch. No arbitrary table or column names are supplied by an operator.

A positive, timestamped canonical source-state transition relative to the accepted receipt is the observed decision basis, not an invented writer event. An explicit archived row can prove a withdrawal; a positively nonpublic Resource state can prove privacy retirement; an Article archive additionally requires trash status and zero active published snapshots. Same-subject 308 requires the exact unique current canonical projection and positive public source state with a newer source observation or an exact retired Resource alias. Missing rows, unrecognized states, pending working revisions without positive retirement authority, ambiguous identity, unsupported static retirement and changed historical redirect targets HOLD. The existing independently reviewed retirement-envelope input remains available for separately established source authority. It is never inferred from path absence. The source proof, query digest, accepted pin, current scan, event bytes and decision hashes are retained privately; the result binds the envelope digest and historical Finish reconstructs its basis. This deliberately does not claim every possible deletion or domain operation is automatically safe to retire; no arbitrary 410/308 fallback exists.

### Canonical invocation

Use the exact clean merged main and the original approved private evidence directory, private stage directory, independent legacy baseline pin, existing managed CLI and `WAKILISHA_ACCEPTED_CHECKPOINT_SHA256`. `scripts/deploy/production-frontend.sh --expected-main MAIN --label governed-publication --forbid-ref PREVIEW_REF --governed-repeat` performs the same protected critical/build audits, verified origin preflight, bounded source acquisition, sealed offline rendering, independent fresh replay and journaled activation. Unchanged epoch on the same app revision is a verified no-op. A different application revision with the same epoch may stage a code-only candidate only if accepted route/SEO digests, surfaces, manifest, retirements, inventory, both sitemaps and semantic Magazine fallback all agree. Only the fallback generation timestamp can differ. Default npm build does not acquire source data. The repeat caller never overwrites a live root.

`--governed-observe-repeat` is a read-only postflight; it does not build or deploy. It verifies actual origin and rollback bytes, source evidence at activation, public/direct/browser parity, changed routes and retirements. If the local success response was lost, the exact durable remote success journal and recorded origin probe time can recover the local activation record without another switch. No result means no recovered success. The current reviewed postflight budget is 100 changed routes and 200 retirement rows; larger releases hold for explicit capacity/acceptance review rather than exceed the bounded probe plan.

`--governed-finish-repeat` requires the separately pinned `WAKILISHA_REPEAT_POSTFLIGHT_FILE`/`WAKILISHA_REPEAT_POSTFLIGHT_SHA256` and `WAKILISHA_REPEAT_WORKLOAD_FILE`/`WAKILISHA_REPEAT_WORKLOAD_SHA256`. The independent workload JSON has format 1, kind `wakilisha-repeat-workload-acceptance`, main, parentCheckpointSha256, evidenceSha256, decision `accepted`, resourceDisposition `accepted` or `accepted-with-recorded-qualification`, reference, resourceEvidenceReference, observedFrom, observedThrough, acceptedAt, publicationActivationAuthority false. The observed interval must cover activation through postflight. Explicit acceptance is not inferred from missing errors. Finish validates historical source at the actual activation instant, never extends the old freshness deadline, atomically seals the origin checkpoint and reconciles the local generation. Lost responses can replay the exact same immutable decision. Preserve every journal and rollback asset.

`--governed-recover-repeat` is an explicit recovery action, not an activation. A fully journaled failed attempt, an independently bound durable pre-activation prefix, or an unstarted transfer can be recorded as rejected only while the exact accepted parent still serves. It independently observes the journal, binds the local plan and artifact, verifies configuration and rollback bytes, probes actual parent HTTP/browser under the origin lock, retains the rejected attempt and opens a new private retry state. It never fabricates success or reloads a different active origin. A malformed/ambiguous journal or candidate still active without a verified success result requires explicit incident reconciliation; it remains fenced. Same main/artifact identity is immutable and cannot overwrite a rejected directory; a new attempt requires newly acquired source evidence and a distinct sealed artifact. A rolled-back/rejected candidate cannot become an accepted tip or be reused as the accepted publication snapshot.

### Scheduled and explicit refresh

`python3 scripts/deploy/governed-publication-refresh.py PRIVATE_CONFIG CONFIG_SHA256` is the single out-of-band refresh tick for an already authorized operator host. Configure the private mode-0600 JSON with format 1, exact main, repo, state, legacyEvidence, legacyBaselineSha256, acceptedCheckpointSha256, managedCli, intervalSeconds (reviewed 900–86400 seconds), forbidRef, publicationActivationAuthority false; optional retirementEvidence and retirementEvidenceSha256 must be paired. An existing host scheduler or explicit publish trigger invokes this identical command. It holds a nonblocking lock, persists the throttle reservation before calling the canonical wrapper, refuses CI, overlapping or pending attempts and superseded pins, and never auto-accepts or automatically advances a pin. A failed invocation is throttled and retains its evidence. A scheduled invocation is not a workload acceptance or Finish. Host, authenticated managed CLI/SSH availability, cadence and live schedule installation must be verified at promotion; no schedule or credentials are created by the repository changes. No separate deployment system or per-page fan-out is introduced.

### Consolidated verification

Extend the existing SEO contract for authoritative acquisition/hold and the existing disposable Linux Nginx acceptance for successive origin generations, rollback, replay, local/origin journal binding and partial/unstarted recovery. No new permanent critical-test file or test count is required. Synthetic local inputs never represent hosted source authority. Exact merged-main activation, real managed statement acquisition when needed, live direct/public/browser/retirement probes, bounded resource/workload acceptance and actual scheduler-host invocation remain operational acceptance, not evidence supplied by a branch or a PR.

## Production and scheduler acceptance (13 December 2026)

**Historical status:** Generation 2 lifecycle and scheduler acceptance completed with recorded operational qualifications. #1377 has subsequently reopened for the outstanding discoverability scope. PR #1467 is the consolidated lifecycle implementation. This section is a dated operational record, not a new authorization to deploy. Earlier sections describe historical implementation tranches and their then-current gates; they must not override this later accepted record or a newer independently verified release.

### Accepted release

| Evidence | Accepted value |
| --- | --- |
| Reviewed commit | `3234e0dc909d7bcf5ba7a47e3236710116b59e8d` |
| Deployed main | `4432163c7b3f04d4813b51ceeb325147fd063fd2` |
| Exact reviewed and merged tree | `e68dc45a1445462bd3255bea8ef0f96749e983e2` |
| Protected review CI / exact-main CI | [49117332987](https://github.com/bjuta/wakilisha/actions/runs/49117332987) / [49118181763](https://github.com/bjuta/wakilisha/actions/runs/49118181763), PASS |
| Accepted parent (Generation 1) | `d54c035d6be9b8d5205af156faafd38ad1181f564a329999e997c179303bee33` |
| Accepted checkpoint (Generation 2) | `b935201be0bc1ca18c25ffbef2d5dac758f1edd83312f9372bd06735b19ad022` |
| Generation 2 artifact SHA-256 | `cc377c02423601b6ab7c2618f4d03e2b09424059667d8a9d747281199f92ef17` |
| Generation 2 receipt SHA-256 | `ddfb802dbf4f594f9f2e9c299ff6987d1884b93897b7e8181a1a8735db61e2dd` |
| Source epoch | `0dcfe3b61255f1550979236efc23724b37313b7a96c4c8f4b163b2606870fce2` |
| Postflight SHA-256 | `1ab5323ac5de4a7f979c58092dfeee5773c725fb4fcbd6badebc457b19b7c7bd` |
| Local Finish acceptance SHA-256 | `e3855fd53edb1bad2a91f89b454b87cb0d30dc3f6eb207f0cbf6321a2ddc147a` |
| Activation (UTC) | 2026-12-13T14:03:41.538430Z |
| Public routes / retained retirements / changed routes | 3,355 / 78 / 0 |
| Finish | `PRODUCTION_FINISH=PASS`; journalsRetained=true; publicationActivationAuthority=false |

Protected core/browser and aggregate CI passed. The live repeat passed 804/804 protected tests, origin preflight, atomic activation, and independent direct-origin/public/browser postflight. The manifest remained identical and Generation 1 rollback was preserved. No SQL or Edge Function changes were required for #1467. The operator's Finish receipt was recorded after separately accepted workload evidence; the issue record does not substitute for checking actual checkpoint bytes in future operations.

Evidence: [merge](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7673567914), [activation and workload](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7673741152), [Finish](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7673796951), [final closure](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7674287137).

### Installed scheduler and acceptance

The existing authorized Mac operator host runs a user LaunchAgent, `africa.wakilisha.seo-governed-refresh`, with calendar minute 37 each hour, RunAtLoad=false, KeepAlive=false. The refresh tick's persistent minimum interval is 86,400 seconds. Hourly triggers do not imply hourly builds or database scans. The LaunchAgent calls the existing pinned refresh script through a stripped environment and `caffeinate -i` during execution. No power settings, credentials, or existing chart scheduler were changed. Host preflight proved noninteractive GitHub, managed CLI 3.1.0 read-only Production access, strict batch SSH and noninteractive sudo.

Private configuration, stdout/stderr, lock and throttle record are retained under the accepted private stage root's `refresh-scheduler/` directory. The installed plist is in the operator's `~/Library/LaunchAgents/`. Do not commit local evidence bytes, absolute operator paths, or credentials.

| Evidence | Recorded value |
| --- | --- |
| Configuration SHA-256 | `2f58a706be5aec0edddfb0fb53c4db465b1ce604e556e1eef3aac62673e703ff` |
| LaunchAgent SHA-256 | `12a0d38bc1ac0286ae53a0645bd0d2b1398ce891db7a975dd963d61bacf2ad9f` |
| First invocation started (UTC) | 2026-12-13T14:12:42.263633Z |
| First invocation | 64/64 test files; 804/804 tests; accepted origin and build/analytics audits PASS |
| First outcome | `GOVERNED_PUBLICATION_UNCHANGED=PASS`, `PRODUCTION_FINISH=NO_DEPLOYMENT`, `GOVERNED_REFRESH=CALLER_COMPLETED` |
| Calendar invocation | runs=2, last exit code=0, `GOVERNED_REFRESH=THROTTLED`; original completed throttle record unchanged |

The first invocation used launchctl kickstart; the second was the autonomous calendar invocation in the operator sequence. The second invocation did not enter the canonical caller. No new generation was activated. Generation 2 remains the accepted parent for the next attempt. See [host preflight](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7673828735), [first execution acceptance](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7674060216), and [calendar acceptance](https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7674287137).

### Operator handover and pin reconciliation

- Observe the installed LaunchAgent with `launchctl print "gui/$(id -u)/africa.wakilisha.seo-governed-refresh"`. Read the retained scheduler stdout/stderr and `last-attempt.json` in the approved private state. Check exit status and evidence, not just whether the job is running. An idle job is normal.
- `THROTTLED` is a successful no-op before local preflight or caller execution. `CALLER_COMPLETED` means the canonical caller returned success; inspect its outcome to distinguish no deployment from a newly activated candidate requiring independent observation, workload acceptance and explicit Finish.
- A HOLD or interrupted attempt is a diagnosis/reconciliation gate. Preserve every journal, throttle record, private evidence file, and rollback artifact. Do not clear locks or reset the throttle to force another attempt. Never infer acceptance from a successful origin switch.
- Any change to merged main, **including documentation-only merges**, makes the installed exact-main pin stale. Before the next eligible invocation, coordinate the exact-main release/reconciliation and independently verify the accepted origin/checkpoint, then explicitly replace the pinned private configuration and corresponding LaunchAgent argument through the approved operator workflow. Do not merely edit the main or checkpoint string to bypass the guard. The canonical wrapper fetches main and enforces exact-main authority; a stale configuration is not permission to deploy.
- A new accepted generation also requires explicit configuration reconciliation. The scheduler never advances its accepted pin. If a changed-source invocation activates a candidate, do not allow another attempt to bypass the pending journal; follow the observe/Finish or recovery contract above.

### Remaining operational qualifications

- The Mac is not an always-on service. Sleep is enabled on battery and AC; logged-out, closed-lid or powered-off availability is not guaranteed. An hourly calendar trigger with a persistent 24-hour throttle is not a freshness SLA.
- Publication, correction, withdrawal, route move, rollback and recovery contracts passed controlled acceptance. The live repeat had zero changed routes; no new live retirement or changed-source calendar activation is claimed. The explicit trigger shares the same guarded command, but no separate automatic publication-event hook is installed.
- Resource acceptance is bounded, not infrastructure clearance. Generation 2's independent workload acceptance and the first scheduler invocation showed no evidence of prior-scale SEO Edge fan-out. The scheduler observation window 14:12:42–14:25:50 UTC contained 21 function-edge events and 642 gateway events (not exact process-attributed counts); the preceding hour had 258 function-edge events. At 14:25:50 UTC there were nine client backends, one active, zero lock waiters, and unchanged postmaster start (13 November). Two logged statement durations were approximately 19.37 and 15.96 seconds, and ten PostgREST timeout-manager messages were observed without causal attribution. No PostgreSQL ERROR/FATAL/PANIC text markers were observed. These log counts are not the same metric as the historical Deno Edge-origin gateway request count.
- Memory commitment/swap pressure and absent fresh CPU/RAM/I/O time-series remain under [#1371](https://github.com/bjuta/wakilisha/issues/1371#issuecomment-7674059730). No resource remediation or compute change is implied by the lifecycle acceptance. Worker backpressure remains separate under #1370.

No further deployment or database mutation is required merely to record this accepted lifecycle milestone. The broader discoverability scope remains open: see the [reopened issue](https://github.com/bjuta/wakilisha/issues/1377). Historical checkpoint and configuration pins above are evidence, not reusable authority for a future release.

For the version-scoped managed reader, canonical migration CLI and disposable acceptance CLI, see the [Supabase CLI authority and convergence policy](supabase-cli-authority.md). The source-envelope v2 is not a CLI version upgrade.
