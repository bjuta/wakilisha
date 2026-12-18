# Stage 1 Recording research, 17 December 2026

## Pass 2 completed — 18 December 2026 (Mac Docker acceptance)

The actual 14 December Top 100 cohort was imported into the existing isolated Docker project. The historical ten completed jobs and eleven private observations were preserved. The cost-independent replacement was exercised against the confirmed rank-one Recording, Mvua Ya Baraka by Zuchu & Diamond Platnumz: three direct HTTP requests followed a permitted publisher index to the [original Elizabeth Records article](https://www.elizabethrecords.net/blog/mvua-ya-baraka-reaches-1-across-tanzania), retaining the supported producer credit (Mr LG). No paid model/search request or credential was required. Repeat execution made zero new requests and zero worker cycles. Chart ranking, Registry state, private provenance and publication/playback holds were preserved. This is one real direct-web Recording proof in addition to the previous ten-Recording structured-source acceptance, not a claim that every listed source or all ten new-policy web investigations succeeded.

Local acceptance passed the exact 307-to-309 ledger transition, the existing rollback-only SQL harness (including same-case renewed-policy admission, replay, duplicate/concurrent denial, media-authority rejection, provenance retention and completion), and 98 focused regression tests. The candidate public/editorial types are the exact CLI output (SHA-256 `3ede458283c91ae9fae979339fd8d7128e231af33b7e94cbfe710cb1b10d2f98`). The two CLI-generated migrations are `20261218095332_mizizi_recording_research_engine_v1.sql` and `20261218132208_mizizi_recording_policy_job_admission_v1.sql`. The second fixes the observed stage-key collision while preserving the existing stage uniqueness fence. The original executor login was restored. Durable reports and source receipts remain private in the Mac Docker acceptance directory.

Pass 3 is one coordinated release: the paired migrations share a single successful 307-to-309 disposable CI replay and schema seal, without inventing a separate intermediate CI result. Existing tests and workflow are extended in place, with no new test file or workflow. The new replay assertion protects the paired release contract, not another copy of the SQL behavior tests. No hosted preview, repeat live research, or new paid dependency. Production promotion, Edge/frontend activation and the first authorized Production run remain outstanding until proven; review/publication/playback authority remains independent.

## Cost-independent research execution — 18 December 2026 (current decision)

**Decision:** Remove mandatory paid LLM inference and metered web-search services from routine MIZIZI research before releasing the Recording research engine. MIZIZI must be able to discover, read, extract, verify and retain factual observations using its own server-side software and permitted source access, with no Anthropic or OpenAI key configured. This decision supersedes the flagship-model web adapter, mandatory `webModel` and `ANTHROPIC_API_KEY` requirements described in the earlier implementation record below. It does not discard the existing case/job, evidence, identity, review or Charts projection work.

### Why this decision was made

The 14 December Top 100 ten-Recording Mac Docker acceptance completed all ten existing jobs, with 11 retained private observations (10 Apple Music, one MusicBrainz), 97/97 focused regression tests, and zero additional provider requests or worker cycles on repeat. The web provider made 53 recorded requests, but produced no verified factual observations. Seven web investigations returned no validated evidence and three were unavailable. Spotify was not authorized. Independent Production review, public enrichment and playback were not authorized or proved. Chart and Registry state remained unchanged.

These are observed local results from the user-reported acceptance, not a GitHub CI replay receipt or Production deployment. They establish that the private retention/reuse machinery works and that paid model-mediated search is not delivering sufficient factual research value. Do not repeat the paid batch or reset its source-request budgets. Preserve the existing Docker reports and the verified local runtime patch separately from this documentation commit.

### Operating constraint

- **Zero incremental paid research API fees:** no paid inference, paid search subscription, billable fallback, compulsory external AI subscription, or new hosting subscription. Use the existing authorized runtime and infrastructure. Existing provider credentials and subscriptions are not assumed to be free to obtain; reuse them only where already available and authorized.
- Public pages are not blanket permission to crawl, republish or redistribute content. Respect each source's actual access policy, rate limit, authorization, robots directives and applicable licence. Do not bypass access restrictions or send private Registry/workspace data to external services. Missing or inaccessible material is a legitimate research outcome.
- Free API quotas are limits, not guarantees of unrestricted availability. Disable any path that could incur paid charges; pause/defer research when quotas are exhausted. Existing compute, storage and bandwidth still have operational costs.
- A locally executed open-weight model may optionally assist with difficult text in the future, subject to its licence and existing hardware capacity; it must not be required to operate, verify or complete routine research.

### Replacement approach

| Research capability | Initial sources and methods |
| --- | --- |
| Internal lookup and structured metadata | Existing Registry, chart observations, retained evidence, Apple Music with existing authorized access, MusicBrainz, Wikidata, and other explicitly permitted APIs. |
| Discovery of official sources and music credits | Exact provider object IDs, ISRC, artist/title aliases, official artist and label sites, YouTube Data API within its available quota, official video descriptions, and links from existing sources. Discogs and other catalogues only when access is established. |
| Open-web discovery | Permitted publisher/site-search endpoints, RSS feeds, sitemaps and relevant links from known sources. Use the free Common Crawl URL index/archive selectively when useful for known URLs or domains; it is not a turnkey full-text search service for the whole web. No dependency on scraping a commercial general-purpose search engine or on a paid metasearch backend. |
| Source reading and extraction | Bounded direct HTTP requests through the existing worker; parse structured metadata (JSON-LD, HTML metadata, explicitly labelled credits), text and relevant contextual facts. Match source identity and Recording version before retaining small supported factual values. No media download or raw page retention as evidence. |
| Search and reuse | Existing PostgreSQL search/Registry and evidence receipts first. A lightweight index of lawfully accessible cultural-source references may be developed incrementally if useful; it is a discovery aid, not a second evidence store and not a prerequisite for this release. |

Source authorities: [MusicBrainz API rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting), [Wikimedia API access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy), [YouTube Data API quotas](https://developers.google.com/youtube/data/determine_quota_cost), [Common Crawl data access](https://commoncrawl.org/get-started) and [URL index](https://index.commoncrawl.org/). Revalidate availability and authorization in the actual runtime before using a source; these links do not constitute an integration test or permission to retain content.

### Implementation and release endpoint

1. Replace the model-mediated open-web adapter in `scripts/registry/agents/mizizi/runtime/recording-research-sources-v1.ts` with direct discovery, bounded retrieval and deterministic factual extraction; update policy validation and the existing batch entry point so a paid-model key is not required. Reuse the established JIT worker, provider request budgets, case/evidence receipt writer, independent source verification and review. Enforce source-domain and redirect validation, private-network denial, time/size limits, caching, rate limiting and explicit source outcomes. Preserve historical policy fingerprints and completed evidence; a changed research policy must use the existing governed admission/revalidation path, never rewrite old jobs or receipts to make a new run appear free.
2. Prove the replacement in the existing Mac Docker environment on an actual confirmed Recording with a permitted original web source, with no paid-inference or paid-search credentials. Capture actual discovery and successful source reading, at least one supported factual observation where evidence is available, provenance, the private retention boundary, and a repeat with no duplicate evidence or unnecessary requests. If the source yields no support, report that outcome instead of manufacturing a positive finding. Use the existing focused regression/SQL harness; retain the ten-Recording acceptance as historical evidence rather than replaying paid requests.
3. Release the completed engine on the existing implementation branch through the one coordinated PR, generated type verification, actual CI migration replay receipt and repository promotion contract. No separate provider release, new scheduler, parallel evidence store, hosted preview, or unrelated infrastructure. Do not start the Production research batch or expose enrichment unless the cost-independent runtime and its required authority have been proved.

**Definition of done (additional):** the Recording researcher operates and safely completes bounded research without a flagship LLM subscription or paid search provider; all discoveries, unavailable sources, validated facts and unresolved questions are reported truthfully. Source discovery and original-source factual retention are demonstrated in the new runtime, not inferred from the previous web-search calls. Production may operate on existing approved infrastructure only after the established release checks.

---

## Revised implementation plan — 18 December 2026 (historical provider design)

The current cost-independent decision above supersedes the paid-model web-provider selection and its corresponding configuration; the remaining research mandate, governance and release sequence still apply.

**Decision:** Build a reusable MIZIZI cultural research engine, with Charts as its first operational application. Deliver one integrated implementation on `feat/charts-mizizi-stage1-complete`, one end-to-end Mac Docker acceptance exercise and one coordinated PR/release. This plan supersedes the earlier staged next-gate/deployment sequencing below; the dated baseline and evidence remain historical records.

### Starting position

[PR #1497](https://github.com/bjuta/wakilisha/pull/1497) established the private Recording evidence writer and governed `research_observation` retention. The live Apple Music Kenyan storefront pilot found Finale by Bien & Alikiba (catalogue object `1846452662`) and retained a factual observation in the disposable Mac Docker database; this was not a live Production Recording evidence write. Publication and playback remained held, without retained media asset URLs. The corrected permanent migration was deployed separately. Do not repeat that component pilot or treat it as proof of the complete researcher.

Existing MIZIZI case, job, research planner, evidence, review and Charts public-read infrastructure are the foundation. The outstanding work is an operational research handler, broader source discovery, durable research reuse and verified enrichment delivery.

### 1. Connect research sources

Give the existing server-side research worker three complementary capabilities, rather than creating individual integrations for every website:

| Capability | Research sources | Implementation |
| --- | --- | --- |
| Internal research | WAKILISHA Registry, archives, chart determinations and retained evidence | Reuse existing database readers and source references. |
| Structured research | Apple Music, Spotify, MusicBrainz | Reuse existing API adapter/client code; validate actual permitted credentials and scope. Apple Music is the only live source proved for this Recording pipeline. |
| Open-web research | Discogs, Wikidata, YouTube, Audiomack, Mdundo, Boomplay, official artist/label/distributor websites, publications, interviews and other relevant sources | Implement one real server-side web search and source-reading capability. Use the original cited sources, not generated answers or search-result snippets as evidence. |

Open-web investigation is part of this release, not deferred. The exact web-search runtime/provider must be selected from accepted deployment authority and verified against real source access before acceptance; ChatGPT session tools are not a Production dependency. Named sources are research scope, not a claim of currently operational integrations or permissions. Read only permitted sources, respect source-specific restrictions, and report unavailable material honestly. No audio, video or artwork acquisition.

### 2. Implement the actual researcher

Connect `recording-research-mandate-v1.ts`, `run-exact-case-research-job.ts` and `research-worker-cycle-v1.ts` to a real handler. Reuse the existing Apple Music pilot and trusted evidence writer. Use the existing `mizizi.case_research_v1` case/job infrastructure, not a second queue.

For each confirmed Recording:

1. Read existing knowledge and retained evidence before spending external requests.
2. Identify missing or contradictory information and formulate specific research questions.
3. Select the most relevant permitted sources; follow useful leads instead of querying every provider mechanically.
4. Check identity and version against exact current determination, provider IDs, ISRC where available, release, duration, credits and corroboration. Title similarity or search confidence does not establish identity.
5. Compare sources; retain factual observations, provenance and contradictory evidence. Distinguish supported findings from unresolved questions.
6. Complete the existing job only after its actual research outcome and evidence receipts are verified. Respect existing bounds, expiry, revocation, retry and cancellation.

Research example: for Finale by Bien & Alikiba, Apple Music can supply a catalogue lead and release metadata; official video descriptions, artist/label announcements and interviews may supply producer, songwriter and collaborator credits. Investigate those sources rather than inventing missing credits.

### 3. Retain and reuse research memory

Use the existing evidence/assertion and case receipt infrastructure to store findings, source object IDs or original URLs, observation dates, source lineage/fingerprints, context, conflicting claims, uncertainty and prior conclusions. Extend existing trusted worker source verification to accept scoped factual `research_observation` receipts. A private observation is not a publication or playback right.

Reuse prior current, permitted evidence across chart editions and later investigations. Do not create duplicate cases or repeatedly request unchanged information. Revalidate superseded determinations and expired/revoked evidence; preserve historical observations. Use existing review mechanisms for independent verification, conflicts and disposition; do not invent reviewer approvals or automatically overwrite canonical facts.

### 4. Integrate with Charts

Read distinct currently confirmed Recording identities from the latest published Kenya Top 100, then create/reuse existing MIZIZI research cases and jobs for missing knowledge.

Research Recording/version identifiers, ISRC, release title/date/type, duration, artist and collaborator attribution, songwriter/producer/contributor credits, label and distributor relationships, listening destinations, artwork/preview availability, and relevant cultural context.

Extend the current `charts2_public_recording_projection_v2` and existing public-content read transport to expose independently verified, eligible enrichment without requiring canonical Track admission. Keep private evidence private. Artwork, links and previews are distinct from factual research; expose only fields that have their own actual display/use/territory authority. No automated canonical admission, ranking or score changes, frozen identity changes, historical edition rewrites or chart redesign.

Provide one operational batch entry point (proposed command: `npm run registry:mizizi:recording:research -- --latest-chart --limit=10`), configurable to cover the full Top 100. Execute through the existing authorized server-side job runtime in Production, independently of the Mac. The command is a deliverable, not a claim it already exists.

### 5. One integrated acceptance exercise

Use the Mac's existing Docker installation, exact clean repository baseline and candidate migrations, and authorized local JIT execution. No hosted preview. Preserve existing unrelated containers and pilot evidence. Transfer only the minimum authorized real cohort snapshot: exact currently confirmed Recording/determination identities and relevant source leads, not invented test identities or a Production write. Generate any migration filename with the accepted CLI; prove clean replay, schema parity and the existing SQL verifiers.

Run the complete system on ten distinct current Recordings from the latest published Top 100, beginning with the known Apple Music lead where present. Compare the exact edition and ranking digest before and after. For each Recording report initial knowledge, sources investigated, actual requests, new observations retained, conflicts/unresolved fields, independent verification and eligible public enrichment. Report artwork and playable coverage separately, with no fabricated availability.

Repeat the same batch to prove durable research reuse and deduplicated cases/jobs; exercise retries, stale/revoked authority and conflicting/alternate versions. Acceptance requires genuine open-web research in addition to structured sources, durable factual findings, no unsupported identity promotion, no unauthorized canonical mutation or private leakage, and no ranking/history change. Unavailable sources or facts are truthful outcomes, not reasons to fabricate coverage. Expand execution to the full Top 100 once the integrated acceptance succeeds.

Extend/consolidate the existing Recording acceptance SQL, worker, evidence-binding and provider tests and the existing focused CI/replay workflow. No new CI workflow or automatic net test growth.

### 6. Release and operate

- One implementation branch, one coherent PR, and one release through the existing protected CI and repository migration promotion contract.
- One consolidated forward migration where SQL changes are required; generate it with the accepted CLI, never invent the timestamp.
- Deploy only changed runtime/Edge surfaces; frontend deployment only if actual frontend changes need it.
- Verify Production schema/runtime and existing Chart read behavior, then run the first authorized Production research batch. Record actual outcomes and retain the evidence. Routine subsequent editions reuse the existing authorized job execution mechanism; no separate scheduler or framework.
- No new dashboards, parallel evidence stores, parallel queues, hosted previews, unrelated infrastructure, or redesign.

**Definition of done:** MIZIZI researches beyond streaming catalogues, follows genuine leads, retains and reuses evidence, distinguishes supported facts from conflicts, and delivers verified enrichment to Charts. Ten-recording and repeat-run acceptance on Docker, existing regression/replay checks, and actual Production deployment/operation must be observed. Documentation, source code, mock tests or the previous Apple Music pilot alone do not establish completion.

## Pass 1 implementation candidate (18 December)

Historical implementation and prerelease configuration. The cost-independent decision above requires replacing the mandatory model-mediated web adapter before release.

The implementation branch contains the batch runner, bounded structured and open-web source adapters, existing shared job completion and private evidence persistence, independent review in the existing Headquarters case panel, and the existing Charts public transport extension. There is one CLI-generated forward migration, `20261218095332_mizizi_recording_research_engine_v1.sql`. No new queue, evidence table, scheduler, or CI workflow. Historical evidence, rank and canonical admission remain unchanged. The prior grant-based planning API remains available; the batch handler enforces its current scoped JIT authority from leased SQL gateways instead of manufacturing a planner grant.

Operational entry point for the isolated Mac Docker run (only after migration replay and cohort import):

```bash
npm run registry:mizizi:recording:research -- --latest-chart --limit=10 --local-docker --confirm=MIZIZI_RECORDING_PRIVATE_RESEARCH
```

The runtime takes the existing short-lived `mizizi_executor` PG login for private operations and a separate local service-role REST endpoint via `MIZIZI_WORKER_SUPABASE_URL` and `MIZIZI_WORKER_SERVICE_ROLE_KEY`. The local adapter refuses a remote DB or REST hostname and does not disable TLS for the Production adapter. Set `MIZIZI_RESEARCH_POLICY_FILE` to a non-repository JSON policy containing `sources` (each authorized provider has a real `permissionRef` and an ISO `validUntil` at most 90 days away), `webModel` (supported Claude model), and, if MusicBrainz is authorized, `musicbrainzUserAgent` (identifying contact). The required web source has an explicit `allowedDomains` list of permitted sources. Source credentials stay in the authorized runtime: `APPLE_MUSIC_PRIVATE_KEY`, `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID`, optional `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`, and `ANTHROPIC_API_KEY`. Only include source permissions actually in force. Do not fill missing permissions with test labels or claim a credential exists. A completed policy/determination is replayed without new requests; stale/revoked completed receipts are reported as requiring revalidation, not success. Revalidation uses renewed authority/policy.

The Mac acceptance must run clean 307→308 migration replay, regenerate public/editorial database types from the local candidate, execute the extended rollback-only SQL harness, and run the actual ten-Recording batch twice. Capture the same chart ranking digest, receipt IDs, actual source outcomes, coverage, unresolved fields and current public eligibility. Source availability is not a licence. Web must make real search and source-reading calls, not merely produce an answer. The CI workflow now checks that committed types equal the candidate database-generated types; do not hand-edit generated types or fabricate the replay/seal.

Pass 1 verification: 94 focused tests, strict runtime TypeScript check, application build, and isolated SQL function-definition compilation against a synthetic catalog. The latter is not migration replay, schema parity, or a live source test. The existing Docker cohort and actual source credentials are not accessible from the build environment. Full SQL execution, real open-web provider access, review/projection acceptance, generated types, proof receipt, and both live batch runs are outstanding for Pass 2. No new live production changes or PR at this point.

---

## Historical baseline — 17 December 2026

The following original record describes the earlier baseline, including its then-open pilot and proposed preview gate. It is retained for provenance, not as current runtime authority or the revised execution sequence.

The private planner implements part of the [Charts mandate](https://github.com/bjuta/wakilisha/blob/a0573d231280b08d50f79e83feaa44d8bfe09934/docs/engineering/charts-stage1-cultural-research-mandate-v1-20261217.md) on main `5e3b4608ca`. Provider execution, case admission, public projection and the pilot remain open.

## What the latest top ten already tell us

The 14 December Top 100 has ten distinct, currently confirmed Recording determinations in positions 1 to 10. None has a canonical Track link. Five include duration, five Release title, five Release date and three credit assertions. A display artist is available for every row. Those assertions do not establish complete credits.

| Provider | Recordings with an object ID | Exact Registry provider overlaps | Matched links to active Tracks |
| --- | ---: | ---: | ---: |
| Apple Music | 7 | 1 | 0 |
| Audiomack | 7 | 0 | 0 |
| Mdundo | 5 | 0 | 0 |
| YouTube | 10 | 0 | 0 |

A Recording can occur in several rows. No Spotify object appeared in this sample. Exact provider and object comparisons against the three other track evidence sources in the query found no overlap. One Kenyan Apple Music link contains artwork, a preview and an ISRC. Its Track is inactive. It supplies a lead only. Playback, rights and correct version remain untested.

Of 300 published occurrences covering 152 Recordings, all 300 match an original confirmed event. Three have newer determinations, two on 30 November and one on 8 December. Revalidate these before enrichment. Leave the original ranking intact. The latest ranking digest was unchanged across two read-only observations. This is a baseline for the pilot. No provider requests were made.

## Compatibility and boundaries

Main and Production share the ordered list of 306 migration versions through `20261217090239`. This comparison covers version IDs only. No development branch was listed. The October stack through #1251 diverges from main. Its six draft migrations are absent. The [paired replay report](https://github.com/bjuta/wakilisha/blob/df1423f86ec6ce72ae81493e9797fcb07791d07f/docs/engineering/mizizi-chart-branch-lineage-incompatibility-20261025.md) records incompatible baseline checks. Keep those files and their historical guards unchanged.

- The current worker and #1243 use the same source provenance checks. The planner shares that check with the worker and uses its existing job and case revision types. It accepts verified facts from a trusted server only. Never accept an authority snapshot from a request body or a model.
- The existing case table admits Recording UUIDs. The current finding gateway in migration `20261014182214` admits Track and Release findings only. The Registry assertion subject constraint excludes Recording. The #1249 source review scope excludes it too. #1248, #1250 and #1251 supply no deployed Recording permission. No Recording cases were present.
- The planner uses one question key per workspace, Recording, determination event and revision, question, territory and policy. A verifier must rebind retained observations to the active case and validate original context, lineage, exact object, version, independent review and permissions. Search confidence cannot stand in for that review.
- An absent capability means prohibited. An empty list permits reuse only. Each new lookup consumes one planning slot in question order. The next attempt must reload the consumed budget. The ceiling neither reserves nor spends capacity. Do not forward a plan as a worker completion or public response.
- Publication is always held or prohibited. Private research may reuse a conclusion even if public display or playback is forbidden. A direct observation can stand without a canonical Track. A Registry-derived observation additionally requires its own active, matched Track on the same determination.

## Verification and next gate

The existing worker suite passed 45 cases. Three grouped tests cover new Recording authority, reuse and conflict boundaries. Existing lifecycle and transport tests still cover independent behavior. No new test suite or CI workflow. Focused strict TypeScript and the application build passed. The wider MIZIZI and provider identity run passed 414 of 416. Both failing workbench source assertions in `mizizi-recorded-case-subject.test.ts` also failed on unchanged main.

Before a provider pilot, prove a narrowly scoped Recording case and evidence binding in Preview, verify provider access and permitted uses, then test a single Recording without a Track. No grant expansion, historical migration replay, canonical mutation or publication is part of this change. Recheck expiry and revocation before each use. Compare the same edition and digest before and after, report actual requests, reuse, artwork and playable coverage separately, and require independent identity review.

### Private read-only baseline

Run with existing authorized read access. Only aggregates and the digest leave the query. Compare the same edition across runs. Require exactly ten positions and ten distinct current Recordings before the pilot. This query does not replace publication integrity checks.

```sql
WITH published AS (
  SELECT e.edition_date, fr.ranking
  FROM public.wk_chart_editions_v2 e
  JOIN public.admin_audit_events a ON a.target_record_id=e.id
    AND a.event_type='charts2_recording_published_v2'
  JOIN platform_private.charts2_private_freezes_v1 fr ON fr.id::text=a.metadata->>'freeze_id'
  WHERE e.status='published' AND e.program_id='top100'
), cohort AS (
  SELECT p.edition_date, (r->>'position')::int pos, r->>'recording_id' frozen_id,
    d.recording_id, d.canonical_track_id, d.appearances, d.assertions
  FROM published p CROSS JOIN LATERAL jsonb_array_elements(p.ranking) x(r)
  LEFT JOIN platform_private.charts2_current_determinations_v1() d
    ON d.id::text=r->>'determination_event_id' AND d.recording_id::text=r->>'recording_id'
    AND d.revision::text=r->>'determination_revision' AND d.state='confirmed'
), sample AS (
  SELECT * FROM cohort WHERE edition_date=(SELECT max(edition_date) FROM published)
    AND pos BETWEEN 1 AND 10
), objects AS (
  SELECT DISTINCT recording_id, a->>'provider_key' provider, a->>'provider_track_id' item
  FROM sample CROSS JOIN LATERAL jsonb_array_elements(appearances) t(a)
  WHERE nullif(a->>'provider_track_id','') IS NOT NULL
), coverage AS (
  SELECT o.provider, count(DISTINCT o.recording_id) recordings,
    count(DISTINCT o.recording_id) FILTER (WHERE obs.id IS NOT NULL) retained,
    count(DISTINCT o.recording_id) FILTER (WHERE el.id IS NOT NULL) linked,
    count(DISTINCT o.recording_id) FILTER (WHERE src.id IS NOT NULL) sources,
    count(DISTINCT o.recording_id) FILTER (WHERE rtl.id IS NOT NULL) AS registry_links,
    count(DISTINCT o.recording_id) FILTER (WHERE rt.id IS NOT NULL) AS active_matches
  FROM objects o LEFT JOIN public.provider_field_observations obs
    ON obs.provider=o.provider AND obs.provider_item_id=o.item AND obs.entity_type='track'
  LEFT JOIN public.provider_entity_links el
    ON el.provider=o.provider AND el.provider_entity_id=o.item AND el.registry_entity_type='track'
  LEFT JOIN public.registry_provider_sources src
    ON src.provider=o.provider AND src.provider_entity_id=o.item AND src.provider_entity_type='track'
  LEFT JOIN public.registry_track_provider_links rtl
    ON rtl.provider_key=o.provider AND rtl.provider_track_id=o.item
  LEFT JOIN public.registry_tracks rt
    ON rt.id=rtl.track_id AND rt.status='active' AND rtl.match_status='matched'
  GROUP BY o.provider
)
SELECT (SELECT max(edition_date) FROM published) AS edition,
  (SELECT count(*) FROM cohort) AS appearances,
  (SELECT count(DISTINCT frozen_id) FROM cohort) AS distinct_recordings,
  (SELECT count(*) FROM cohort WHERE recording_id IS NULL) AS needs_revalidation,
  (SELECT encode(extensions.digest(ranking::text, 'sha256'), 'hex') FROM published
   WHERE edition_date=(SELECT max(edition_date) FROM published)) AS ranking_sha256,
  count(*) AS sample_size,
  count(DISTINCT pos) AS positions, count(DISTINCT recording_id) AS current_recordings,
  count(canonical_track_id) AS track_links,
  (SELECT jsonb_agg(to_jsonb(c) ORDER BY provider) FROM coverage c) AS provider_overlap,
  (SELECT jsonb_object_agg(field, n) FROM (
    SELECT a->>'field' AS field, count(DISTINCT recording_id) AS n
    FROM sample CROSS JOIN LATERAL jsonb_array_elements(assertions) t(a) GROUP BY 1
  ) counts) AS asserted_fields
FROM sample;
```
