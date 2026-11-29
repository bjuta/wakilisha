# Charts 2.0 and MIZIZI — actual Preview, Production and open-PR implementation audit

**Read-only audit: 29 Nov 2026 (EAT).** This is an evidence inventory, not a passed implementation gate, release instruction or permission for a live research retry. **Execution contract:** [five-pass work order](charts2-five-pass-preview-top100-release-20261129.md). Scope is **the current disposable Charts 2.0 Preview**, with up to 100 researched primary candidate hypotheses plus at most 25 ordered replacements. No public chart-history backfill, no separate WK100 engine, no new Registry.

## A. Exact source and runtime inventory

| Surface | Verified baseline | Difference relevant to implementation |
| --- | --- | --- |
| GitHub main | bjuta/wakilisha main 9847216a6946ae89f0eb52684a27231ce6e4b15d | Retains Charts Studio, public chart reader and core MIZIZI case/worker, but not PR #1443's newer desk runtime |
| Preview DB ehkmjrjjhzyjkxdfsqdc | **312 migrations**, head 20261128172350 | 37 newer migrations than Production: candidate admissions, lease/reopen, factual notes, sources, quotas and provider tools |
| Production DB pgzizndxdyhqmtyywjmt | **275 migrations**, head 20261123062500 | No Preview-only MIZIZI desk tables/candidate subjects. Production is not a safe surrogate for the user's actual Preview |
| Preview Edge charts2-capture | **ACTIVE v12**, 7-file artifact SHA 48adbf05d97b0fe333001bcabaeb3db917f385e033dbdc0d0dc1a5718f490759 | Deployed index and original/native-review modules exactly match **PR #1440**, **not PR #1443** |
| Production Edge charts2-capture | **ACTIVE v7**, 6-file artifact SHA 5a828613492954e26402432becce59c8bbb33c6179f89cdf3752399933e5250e | Index and shared originals/review/scoring match **main** |
| Registry Edge | artist-registry-intake Preview **v57** vs Production **v55** | Preview index matches #1440 and #1443; Production matches main |
| Persistent MIZIZI runtime | No deployed mizizi-research-runner Edge Function or chart/mizizi cron matching names on either project | Latest qualification used Mac one-shot JIT. Do not claim continuous autonomous queue operation |
| Public editions | Both have retained Kenya top100 programme at chart_size 100, old default_methodology_version weighted_streaming_v1, plus untouched toprnb | Neither Preview nor Production currently has a Chart V2 edition. No actual new frozen 100 or real publisher accepted |

**Scope of verification:** inspected GitHub exact-head trees, all key PR changed-file lists and selected source code, deployed Edge source closures, SQL migration/function/table catalogs, current counts and Storage metadata. **Not independently proven**: full 155-file semantic code equivalence; live deployed frontend bundle SHA; actual signed-in browser/workflow integration; current provider credentials; external Google transport; clean full 312-migration disposable replay. Those are hard per-pass tests, not assumed successes.

## B. Open draft ancestry — avoid duplicate merges

| PR | Head and scope | Code disposition |
| --- | --- | --- |
| [#1440](https://github.com/bjuta/wakilisha/pull/1440) | bc08e5fe8e0f31113fff90c2f1e858c1be57d516, 56 changed paths, 6 migrations | Manual Charts Studio/Registry path; **deployed Preview charts2-capture index matches this head** |
| [#1442](https://github.com/bjuta/wakilisha/pull/1442) | 614711c7a9acad7378ebdcefc0eb1c7a55c00923, 148 paths, 34 migrations | Cumulative chart-candidate/MIZIZI worker and desk work |
| [#1443](https://github.com/bjuta/wakilisha/pull/1443) | 74d389a3101c066c4da0daf41a11ce04149212eb, 155 paths, 37 migrations | Cumulative superset by changed filenames of every path in #1440 and #1442, plus YouTube integration; **DRAFT / DO NOT MERGE**; latest focused Mac YouTube test 15/15, hosted acceptance skipped |
| #1413 / #1414 / #1415 | stacked older Charts Studio/Registry PRs | Changed-file coverage in #1440: 5/5, 9/9, 18/25. Seven missing #1415 paths are old v1 migrations/proofs/workflow superseded in later v2 path inventory; test **semantics**, not just filename overlap |
| #1243 | old adaptive research worker | Runtime source in #1443 changed for most modules; MusicBrainz work reader and Wikidata reader are byte-identical to #1243. No blind merge of old adaptive branch |
| #1244 and #1248–#1251 | older MIZIZI UI, question/source attestation drafts | Do not treat them as merged/deployed. #1244 DurableCasesPanel is materially different from main; no inspected UI calls the current factual-note RPCs. The old question authority SQL was not applied to this Preview |
| [#1444](https://github.com/bjuta/wakilisha/pull/1444) | five-pass plan and this audit, docs only | Review/merge separately; **not** evidence any run or gate passed |

**Important source divergence:** Preview charts2-capture v12 has direct studio_registry_discovery logic with bounded Registry scan, alias and credit projections. #1443 instead refactors discovery and adds studio_mizizi_prepare / studio_mizizi_admit modes; **these modes are NOT in deployed Preview v12**. Three-way integration must retain actual v12 behavior while adding the needed scoped API. Replacing v12 with #1443 wholesale risks breaking an already functioning reviewer interface. Current source modules with exact deployed equality: Preview index, original-candidate, native-review match #1440; scoring matches #1440/#1443; parsers and YouTube native row are unchanged across main and both deployments.

## C. Preview's 37 additional applied migrations

**6 Charts/Registry:** 20261123084530 track intake v2; 20261123084533 artist intake v2; 20261123084536 Shazam no-ID v2; 20261124154755 official YouTube export; 20261124174234 Track intake recovery; 20261126073912 artist grant origin.

**4 case/lease:** 20261126105032 candidate admission; 20261126112827 runtime reconciliation; 20261126114714 governed dispatch; 20261126121052 scoped worker lease.

**12 early desk resource/source layers:** 20261126125122 search budget; 20261126135009 resource authority; 20261126140131 source custody; 20261126141615 derivative custody; 20261126145254 journal; 20261126150821 access; 20261126152352 model; 20261126154005 operational convergence; 20261126192641 discovery; 20261126193834 continuation; 20261126195947 local browser; 20261126202655 shared custody.

**15 later desk/reopen/notes tools:** 20261126204423 shared admission; 20261127052839 engine convergence; 20261127060705 async batch; 20261127073652 metered sync; 20261127131513 open-web discovery; 20261127145003 unavailable outcomes; 20261127152546 same-case recall; 20261127162737 reopening; 20261127171129 factual-note custody; 20261128064953 autonomous notebook; 20261128081335 operation-scoped interpretation; 20261128100418 terminal retry; 20261128162841 YouTube all-method deny; 20261128172346 YouTube quota; 20261128172350 YouTube receipts.

Applied history is immutable. Any claim/authorization repair must be a **new forward-only migration** after isolated PostgreSQL replay; do not reset Preview history or treat these 37 as Production-approved merely because they ran in Preview.

## D. Actual chart data and shortlist math

**Five actual 24 Nov 2026 Preview receipts = 600 ranked observations:** Apple 100, Audiomack 100, Mdundo 100, YouTube 100, Shazam 200. Preview charts2-evidence-private-v1 Storage has 7 objects (~5.13 MB), private bucket. Production has five independent earlier genuine receipts and its own private original evidence, not the active Preview input. Neither makes a fresh future-week capture by assertion.

**Source method today:** Preview Apple/Audiomack/Mdundo/Shazam GET = collector_admitted, but all expired **25 Nov**. Preview YouTube = **held**. Production five source-method authorizations expired **20 Nov**. Historical receipt provenance is retained; any **new** capture needs honest method qualification/expiry review. Do not fabricate week/date, renew silently or substitute trending videos.

Preview private-freeze preflight = **eligible_count 2; unresolved_count 592; conflict_count 0; freeze_ready false; freezes 0**. Chart cases = **497** covering unresolved 592 positions: 434 singleton groups, 36 two-source, 22 three-source, 5 four-source. The two already qualified canonical recordings account for 8 source contributions. Case groups are *research hypotheses*, not canonical track IDs.

A read-only **partial** provisional score of the 497 groups/592 unresolved positions gives **100 primary + 25 reserve slots**, 49 multisource hypotheses in the top 100, zero duplicate-source credit, 0 invalid credit. **NOT G1**: this excludes 8 positions tied to the 2 already qualified Tracks. Recompute a single **600-position** manifest incorporating those Track identities and avoiding paid re-research; only then persist 100 ordered primary hypotheses + max25 conditional replacements. Keep the exact private integer scoring shares 30/25/20/15/10 and no extra score for source echoes.

Research budget ceiling: up to 125 distinct candidate identities admitted per frozen chart cycle, not 125 automatically researched, not every case/observation. A new aggregate provider/model budget approval is required; existing 3-case grant cannot be reused.

### Two additional confirmed binding gaps, before adding infrastructure

1. **No operator button is wired:** PR #1443 `supabase/functions/charts2-capture/index.ts` has `studio_mizizi_prepare` and `studio_mizizi_admit`, but a literal source inspection of its `src/pages/admin/charts/studio/page.tsx` finds neither mode call, nor a `Clean chart candidates` action. The deployed v12 Edge lacks the modes as well. This is not an end-to-end operator feature. Pass 1 must integrate both sides and preserve v12's earlier `studio_registry_discovery` semantics.
2. **No current cross-case ordered shortlist authority:** actual `mizizi_private.chart_candidate_subjects_v1` has case/membership/observation hashes, and `chart_candidate_positions_v1` has source coordinates. `mizizi_private.case_snapshots` freezes only an individual case and expected revision, while `case_resource_bindings` binds a case to one resource. None holds a frozen ordered 100+25 **batch** with a distinct-candidate hard cap. Pass 1 may add one minimal private manifest contract to the **existing** queue/admission system; it must not create another jobs engine or duplicate Registry.

## E. Worker, real jobs, evidence and notes

Main MIZIZI runtime folder has **12 files**; #1443 has **37** including:
- reusable case journal/lease: research-worker-cycle-v1.ts, adaptive-investigation-v1.ts, adaptive-research-worker-handler-v1.ts, leased-research-pass-store-v1.ts;
- existing research/tool components: desk-anthropic-tool-loop-v1.ts, desk-research-dispatcher-v1.ts, desk-research-gateway-v1.ts, desk-native-reader-v1.ts, desk-resource-budget-v1.ts, desk-youtube-data-api-v1.mjs;
- note/readback: desk-factual-note-readback-v1.ts; autonomous note SQL already applied;
- independent evaluator: research-field-adjudication-v1.ts.

**Live Preview:** 497 cases (490 open/triage, 7 in_progress/research). Eight jobs: **5 dead_letter (each attempt1), 2 succeeded (each attempt1), 1 queued (attempt0)**. Two immutable research passes have **zero findings, zero source receipts, zero tool receipts**; one pause, one continue. Thus **a succeeded job is not a verified evidence-backed investigation**. No attempt has yet produced a genuine admitted factual note/tool citation. Preserve failed/queued Likizo jobs, old quota charges and expired event, and never replay them as a substitute for this new batch.

**Claim deadlock verified:** public.mizizi_claim_exact_chart_research_job_v1 invokes mizizi_private.read_leased_chart_research_context_v1, which rechecks live historical temporary-steward membership after sign-out/revocation, even if an immutable earlier approval is genuine; failed context rolls back the claim. Needs one versioned durable approval + current independently revocable execution-lease fix, not credential resurrection. **Question length mismatch:** run-preview-chart-calibration-v1.ts validates 8..1000 but SQL operator reopening caps 500; old 517-char question failed. Validate once preadmission against actual SQL schema.

**Notes already exist in Preview, but not as accepted product:** mizizi_private.desk_factual_notes_v1 and desk_factual_note_reviews_v1 **0 rows**; SQL admin_mizizi_submit_factual_note_v1, admin_mizizi_review_factual_note_v1, admin_mizizi_read_factual_note_v1, agent persist_desk_agent_notes_v1, mizizi_read_desk_factual_notes_v1 and code desk-factual-note-readback-v1.ts exist. The agent writer requires actual bound source/tool receipts and leased research pass. Inspected main MIZIZI DurableCasesPanel/miziziDurableCases service and #1443 Charts Studio **do not call those note RPCs**. Integrate genuine inspect/review Notes UI in **existing** MIZIZI/Charts Studio, not another Notes database.

**Learning exists only as code foundation:** #1443 research-field-adjudication-v1.ts evaluates six recording fields against *independently supplied human review and evidence*; its scoreFrozenRecordingCohortV1 demands exactly **1,000** case entries/outcomes. Create chart-cohort **<=125** evaluation adapter while keeping any separate enterprise 1,000 benchmark; record real human adjudication externally and don't infer a model learned or self-approve improvements from one chart.

## F. Actual public publisher gap

Retain public.wk_chart_programs_v2, wk_chart_editions_v2, wk_chart_entries_v2, wk_chart_source_coverage_v2, wk_chart_methodologies_v2, chart_get_edition_integrity_report and chart_assert_publishable_edition; existing public reader src/services/chartsPublic/v2Adapter.ts and /charts pages. No new chart family. Both environments have top100 with default methodology **weighted_streaming_v1** (still old) and toprnb untouched.

**#1443's charts2-publication-bridge-v1.mjs is NOT a publisher:** it is an **offline private projection** explicitly returning can_stage:false/can_publish:false and listing outstanding actor-bound release approval, top100-scoped origin-neutral integrity, prospective methodology promotion, Chart V2 transactional publisher and founder edition confirmation. Use it as a contract/projection foundation; implement a genuine guarded Preview stage/approve/publish path with retained Chart V2 schema, not a second public chart stack. Founder decision: artist origin informational for new top100; do not relax toprnb/historical guards. No synthetic first-edition movement.

## G. Code disposition: keep / repair / defer / remove only after proof

| Asset | Verdict and exact reason |
| --- | --- |
| charts2-capture v12 source originals, private scoring, source parsers, Studio Registry discovery | **KEEP + RECONCILE** with #1443: actual deployed v12 works on Preview; new candidate preparation/admit not yet deployed. Test both behaviors on actual sources. |
| recordingReviewSuggestions.ts, chart_candidate_subjects_v1, chart_candidate_positions_v1 | **KEEP + ADD 600-INPUT SELECTION**, using 497 existing case groups and 2 already resolved tracks; no duplicate candidate engine. |
| platform_private.charts2_compute_private_freeze_v1, charts2_freeze_private_candidate_v1 | **KEEP** immutable SQL/JS scoring and existing reviewed private freeze. |
| platform_private.jobs, MIZIZI case journal/observations/research_passes/outbox | **KEEP** shared queue and immutable case memory; do not create parallel job tables. |
| read_leased_chart_research_context_v1, desk_reopening_event_current_v1, claim_exact..._v1 | **FORWARD REPAIR**, current lease and revocation survive, historical steward current membership requirement goes away only for genuinely signed prior decisions. |
| desk dispatcher, source/custody, Anthropic model loop, budget/receipts and YouTube adapter | **INTEGRATE TESTED CALL PATH** around managed worker, remove unneeded redundant checks only with denial/regression evidence. |
| desk_factual_notes_v1, review/readback functions and note UI | **KEEP + WIRE** in existing MIZIZI/Studio. Currently 0 notes and no inspected UI calls. |
| research-field-adjudication-v1.ts | **KEEP + CHART-COHORT ADAPTER** <=125, independent review, no self-learning. |
| charts2-publication-bridge-v1.mjs | **FINISH** current offline projection into governed stage/publish. |
| run-preview-chart-calibration-v1.ts and external one-off Mac ZIP workflows | **REPLACE OPERATIONAL PATH ONLY AFTER G2 PROOF**, preserve regression tests. It is not a persistent queue. |
| old #1413–15, #1243/#1248–51 overlapping draft branches | **SEMANTIC SUPERSESSION REVIEW**. File coverage alone is not merge safety. Close only once exact behavior/test parity established; do not cherry-pick stale migrations. |
| desk-async-batch, Docker browser host, MusicBrainz cohort/archiver, dormant zero-row method-policy tables | **DEFER OR TRIM AFTER CALL-GRAPH TESTS**. Zero rows do not prove unneeded future capability; exclude from selected-candidate runtime if unused. |
| Empty Preview wk-chart-raw-evidence-v1 bucket (0 objects, absent Production) | **POTENTIAL SAFE CLEANUP** after proving no Storage, Edge, SQL, migration or historical references. Do NOT delete on inventory alone. |
| Every applied migration, original receipt, job, case event, quota reservation and review | **IMMUTABLE RETAIN**. No direct database deletion or replay. |

**Removal proof:** show no live old caller, approved replacement, denial/custody/finance regression, migration/Storage referential audit and rollback. Only then delete the corresponding **source**; do not delete irreversible historical data.

## H. Existing test hooks and unverified acceptance

Extend test/registry/charts2-private-scoring-v1.test.ts, test/registry/mizizi-chart-calibration-flow.test.ts, test/registry/mizizi-research-worker-cycle.test.ts; scripts/acceptance/mizizi-slice1-worker-disposable-ci.sql, charts2-real-jwt-registry-ci.mjs and mizizi-slice1-real-jwt-operator-ci.mjs; test/ui-browser/mizizi-desk-research-browser.spec.ts and Charts Studio/browser public tests. Do not multiply scenario-specific suites. Existing #1443 hosted CI was skipped; 15 focused Mac tests verified the YouTube status sanitization only. There is **no comprehensive acceptance** yet for one real research/Notes/learning/actual published edition.

**Audit-to-plan conclusion:** real infrastructure is substantial; currently missing *one coherent deployed runtime route*, a 600-input selected shortlist, independently evidenced worker outputs and Notes UI, <=125 chart learning evaluation, a genuine 100-Track freeze and an actual governed publisher. Implement exactly these missing seams in the five numbered passes. No sixth pass and no invented new architecture.
