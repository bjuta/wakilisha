# Charts 2.0 — Five passes from actual Preview to a released Kenya Top 100

**Founder direction:** 29 November 2026. **Status:** delivery contract; all five exit gates pending. **Target:** existing Kenya `top100`, using the real Charts 2.0 Preview entries and original five source receipts. **Not** five calendar sprints, public-history backfill, WK100 revival, or a separate research product.

**Final deliverable:** one real 100-position WAKILISHA Kenya Top 100 edition, fully derived from authenticated source evidence and verified canonical recordings, published through the retained publisher and independently visible in the real public chart reader. A working code path, simulated fixture, private freeze or staged draft is **not** the final deliverable. Explicit founder public-launch approval is a separate release boundary; this plan alone does not grant it.

**Precedence:** this is the founder-directed *five-pass execution amendment* to Phase 3 of [the existing three-phase Charts 2.0 plan](charts-2-0-three-phase-execution-plan.md), not a restart of accepted Phases 1 and 2. The existing methodology, original-source custody, Registry, MIZIZI, Chart V2 publishing controls and historic migrations remain authoritative. No changes to `toprnb` or the five-source weights. Parent implementation tracker: **issue #1391**; record each gate's acceptance there, without five new issues.

## 0. The actual Preview baseline (read-only, 29 Nov 2026)

Preview project `ehkmjrjjhzyjkxdfsqdc` has **five genuine verified 24-Nov-2026 capture receipts** and **600 observed source positions**:

| Source | Genuine ranked observations | Fixed score share |
| --- | ---: | ---: |
| YouTube Kenya Weekly Top Songs | 100 | 30 |
| Mdundo Kenya Top Songs | 100 | 25 |
| Apple Music Kenya Top 100 | 100 | 20 |
| Audiomack Kenya Weekly 100 | 100 | 15 |
| Shazam Kenya Top 200 | 200 | 10 |
| **Total** | **600** | **100** |

The live private-freeze preflight currently shows **2 eligible canonical tracks, 592 unresolved positions, 0 conflicts and freeze_ready=false**. Preview currently has **497 preliminary MIZIZI chart candidate cases covering those 592 unresolved positions**, **0 private freezes and 0 Chart V2 editions**. The capture dates are provenance, **not proof that those receipts meet a future publication cutoff**. Preserve truthful provider periods/as-of dates. These numbers are a starting snapshot, not exit-gate evidence.

The existing private scoring version is `consumption_led_cultural_presence_v1` / `charts2-private-ordinal-v1`; the real input authority is `platform_private.charts2_capture_receipts_v1`, the current Charts 2.0 private snapshot/freezer, and the existing Registry provider-link authority. Source payloads, titles, individual rank rosters, private exact original hashes, and credential references stay private—not in this public repository. **The 497 admitted cases are not 497 permissions to perform paid research.**

## Binding resource rule: score the 600, research a maximum 100 + 25

1. **Cheap first, expensive second.** Use all genuine source observations for local deterministic preliminary scoring and candidate grouping. **Do not** deep-research every source entry, all 497 cases, or all unresolved observations.
2. Form **recording hypotheses** from existing chart candidate groups and already-qualified Registry tracks. Every native `(source, receipt, rank)` coordinate belongs to exactly one hypothesis. Title/artist similarity is a clue, **not** proof two versions are the same recording.
3. Calculate *provisional research scheduling score*, using the unchanged integer formula `units = weight × (200 / native_depth) × (native_depth - rank + 1)`. Use the original five fixed weights; one source appearance can contribute at most once to a confirmed recording. Never invent stream totals, synthetic IDs or missing ranks.
4. Order hypotheses by provisional score descending, then by stable hypothesis identifier ascending. Bind **one immutable private shortlist manifest** to the exact five receipt IDs and hashes, scoring version, grouping revision, score breakdown, case/Track IDs and input digest. **Positions 1–100 are the primary shortlist. Positions 101–125 are the ordered reserve** (at most 25). The preliminary schedule is not an approved canonical chart rank.
5. Only **primary shortlisted candidates that still need investigation** may enter the paid-research queue. Already genuinely qualified tracks are reused without another paid investigation. A reserve candidate is admitted **only to replace** an excluded, duplicate, or persistently unqualifiable selected hypothesis, in ascending reserve order, with an auditable reason.
6. **Hard accounting:** maximum **125 distinct candidate identities admitted for deep research across the entire chart cycle**; maximum **25 replacement promotions**; never a 126th. Retry of one selected candidate consumes attempt/request/budget allowance for that same candidate, not a new shortlist slot. Duplicate appearance across sources is *one* canonical recording after Registry-approved identity. If the 25 replacements cannot yield 100 unique qualified recordings, stop and request a distinct scope decision—not a stealth expansion.
7. Each individual external provider/model call must have pre-consumed allowance and bounded per-candidate cost, provider quota, attempt limit and **batch total budget**. The previous three-case finance authority does **not** cover 125 candidates. Approve an explicit aggregate budget **before paid batch work**. Do not refund or erase prior Likizo charges or use expired reopening events.
8. After identity verification, the **final** score is recomputed from the same immutable receipts and verified canonical Track UUIDs. Dedupe may alter final ranking. It never changes the original source rank, evidence, or preliminary selection manifest.

**Only three strong boundaries:** one batch admission (sources, shortlisted scope, budget), one revocable worker execution lease (quota, case, source, time), one evidence/Registry/publisher acceptance boundary. No per-tool operator sign-in, branch-label gate, one-shot Mac launcher, or re-authorization of a historical approval merely because its steward signed out. Explicit execution-grant revocation, hard quota, expired authority and separately authorized publication still hold.

## Existing MIZIZI investments are mandatory deliverables, not a sixth pass

The previously agreed [Headquarters product architecture](mizizi-headquarters-product-architecture-v1-20261010.md), [continuously learning change register](mizizi-headquarters-code-change-register-v1-20261010.md), [MIZIZI reconciliation](mizizi-product-phase1-reconciliation-20261024.md), and [Slice 2 learning issue #1239](https://github.com/bjuta/wakilisha/issues/1239) are preserved. This chart-specific five-pass execution must exercise the applicable infrastructure; it does not claim to complete unrelated enterprise tenancy, licensing, creator contribution or public Research Editor scope.

| Commitment | Integration pass | Required real behavior |
| --- | --- | --- |
| **Private Research Notes element** | Pass 2 creates/reuses notes path; Pass 3 uses it across investigated shortlist | Each actually researched case has a durable source-linked notes packet: question/hypotheses, observation versus inference, original source/receipt/date, independence/echo group, contradictions, alternatives rejected, unknowns, permitted-use restriction, worker/reviewer and version. Reopen/checkpoint cannot erase or overwrite old notes. Reviewer can inspect them in existing MIZIZI/Charts Studio views. |
| **World memory and cases** | Passes 2–3 | Reuse existing MIZIZI case journal, research passes, source/claim/evidence links, typed Registry identities and uncertainty, so authorized later investigations can reuse verified prior evidence without duplicate provider spending. No separate general-purpose knowledge database. |
| **Independently evaluated learning MIZIZI** | Pass 3 records feedback; Pass 4 evaluates it | Before review, freeze the model's question, evidence revision, versioned policy/model, proposed identity/verdict and confidence. Attach independent human adjudication afterwards, including correct/partly supported/wrong/unknown, errors, severity, disputed claims and correction history. Model output cannot judge itself or write Registry facts. |
| **Measurable refinement** | Pass 4 reports; Pass 5 retains for next edition | Run reproducible *shadow* learning evaluation on the actual reviewed shortlist: source-independence errors, incorrect merges, missed duplicates, reviewer correction rate, uncertainty calibration, cost and source/provider drift. Record a versioned suggested research-method improvement and prospective holdout plan. Do not silently change model, source permissions, scoring weights, Registry authority or publish rules. A first batch cannot prove prospective accuracy improvement. |
| **Notes and learning continuity** | Pass 5 | Keep private research packets and reviewer-feedback evidence available for the next authorized weekly cycle; expose only separately approved safe chart fields publicly. Chart publication is not permission to publish research notes. |

**Scope and non-sprawl:** The 600 chart observations are cheap scoring input, **not** 600 Research Notes or 600 learning jobs. Only genuinely investigated members of the 100+25 shortlist need research packets and frozen-prediction/feedback pairs. Reuse `mizizi_private.research_passes`, existing MIZIZI case events/source records, existing Registry evidence/decision authority and existing workbench UI before proposing extra schema or a second Research Editor. Research Notes are an actual user-visible, inspectable private element, not just console logs or a hidden result blob.

## PASS 1 — Lock the actual five receipts and select 100 + 25

**Scope:** read and extend the current Charts 2.0 private scorer / freeze preflight and existing candidate-coordinate grouping. No live provider/model call, no new research jobs, no replacement Registry authority, no legacy WK100 engine.

**Execute in this exact order:**
1. Read each of the five current Preview source receipts, verify original hashes, native depths and contiguous ranked positions. Label provider periods honestly. If these inputs are unsuitable for the chosen release period, **HOLD publication** until valid genuine receipts are collected; then restart this pass on the new evidence snapshot, not an invented week.
2. Enumerate the current eligible Registry identities plus the remaining MIZIZI chart hypotheses. Verify every ranked coordinate's ownership and duplicate-source rule.
3. Compute fixed integer scheduling scores and produce a strictly ordered private **100 primary + up to 25 reserve** manifest. Bind input digest, methodology, IDs and ledger to the actual receipts; never expose the private manifest in Git.
4. Show the selected set, attrition reasons, quota ceiling and potential aggregate spend in **existing Admin Charts Studio**. No parallel admin tool.

**EXIT G1:** five original receipts rechecked; **600 real positions** accounted for on the chosen input; **100 unique ordered primary hypotheses**, at most 25 reserve hypotheses; deterministic replay yields identical shortlist digest and ordering; no source position counted twice; zero nonshortlisted deep-research calls. Record current evidence count and manifest digest privately. **No 100 = HOLD.**

## PASS 2 — Fix autonomous claims; demonstrate one real shortlisted case

**Scope:** one forward-compatible fix to scoped MIZIZI claim/context/lease behavior, plus exact worker callers and bounded retry categories; no policy-revision carousel. Inspect `mizizi_private.read_leased_chart_research_context_v1`, `mizizi_private.desk_reopening_event_current_v1`, `public.mizizi_claim_exact_chart_research_job_v1`, `scripts/registry/agents/mizizi/runtime/research-worker-cycle-v1.ts` and `chart-calibration-flow-v1.ts`. Applied SQL migrations remain immutable.

**Execute in this exact order:**
1. Make a valid historical approval durable **as evidence**, not dependent on an actor's later temporary steward membership. Enforce execution authority using the **current narrow, expiring, explicitly revocable worker grant**, current source/custody and budget.
2. Validate question text length **8–500** and matching approved hash, candidate scope and budget *before* creating an event or job. Remove irrelevant Git branch-name checks while retaining commit/file integrity.
3. Align YouTube status classes, 429/5xx/timeouts and safe unknown-error outcomes to finite retry/backoff; never retry 403, corrupted evidence, invalid grant or exhausted quota. Keep all quota reservations and request receipts idempotent.
4. Use existing worker/case journal to run **one candidate actually belonging to G1**, not the expired Likizo event. No Mac launcher for ordinary execution.

**EXIT G2:** actual shortlisted investigation writes and rereads one durable, provenance-linked private Research Notes packet across a controlled restart; disposable PostgreSQL/worker proof: valid approve → temporary steward revoked → **current independently granted worker** claims and finishes exactly once; revoked worker grant/expired event/stale source/bad hash/overspend/duplicate lease all deny. Injected 429 recovers within bounded allowance; no duplicated cost receipt. Then one genuinely authorized Preview shortlisted candidate writes **one durable evidence/provenance and cost outcome without manual restart**. Failing safely is not evidence of completed research; **no actual successful bounded case = HOLD.**

## PASS 3 — Complete the shortlist, not the 600 observations

**Scope:** bounded background worker, one batch research queue, existing Registry evidence review and exact shortlist promotion. No second MIZIZI registry or mandatory research on the other 497 admitted cases.

**Execute in this exact order:**
1. Admit only G1 primary candidates needing evidence, with an explicit 125-identity hard upper limit and approved batch spend/requests. Start at low concurrency; scale only if duplicate-lease and source quota tests pass.
2. Process jobs autonomously: quote/reserve/consume, source access, model analysis if qualified, immutable provenance, checkpoint, safe disposition. Retry only authorized transient errors without restarting the whole case.
3. For each outcome, attach the exact source/provider/recording-version evidence to the existing Registry broker. Accepted canonical identity must use its current governed method; no title-only automated matches, fabricated ISRCs or speculative artist identities. Reviewer sees only evidence cases that genuinely require judgement, not every tool call.
4. On confirmed duplicate/exclusion/unresolvable selected hypothesis, promote the next **pre-ranked** reserve. Never silently expand beyond rank 125. Recompute canonical multi-source scores from original receipts once identity is established.

**EXIT G3:** every actually investigated shortlisted candidate has inspectable source-linked Research Notes, with contradiction/unknown records and independently attributed feedback where adjudicated; **100 distinct actually qualified canonical Track UUIDs** with provenance and eligibility; no duplicate recording counted twice; research admissions **≤125** and reserve promotions **≤25**; **0 deep-research jobs outside the bound shortlist**; provider costs reconcile with reserved/consumed receipts; restart/timeout produces no duplicate provider charge, lease or finding. The other nonselected source positions may remain unresolved. Fewer than 100 after 25 reserves = **HOLD**, not artificial track creation.

## PASS 4 — Freeze 100 real tracks and prove the actual edition staging bridge

**Scope:** existing private freeze, Registry and Charts Studio, plus minimal staging bridge to retained Chart V2 tables. Do not retune weights or rewrite the public publisher.

**Execute in this exact order:**
1. Re-read all five original receipts; recompute SQL + JS exact canonical integer scores; verify selected 100 identities and cases, source attribution, deterministic tie ordering, identity conflicts and truthful periods.
2. Run `charts2_private_freeze_preflight_v1()` against **the actual reviewed data**, not synthetic fixtures. Freeze via the existing actor-bound `charts2_freeze_private_candidate_v1` only when ready.
3. Rehearse a **nonpublic Preview** 100-entry edition bridge with the exact immutable freeze digest, methodology, source coverage and existing integrity guard. Verify real Admin Charts Studio screen behavior and no arbitrary editing of ranks.

**EXIT G4:** authentic-reviewed-cohort *shadow learning* report compares frozen model predictions and independent human adjudication, with source-independence, false-merge, uncertainty, corrections and cost metrics; no model self-evaluation or automatic policy promotion; `freeze_ready=true`; one immutable **real** 100-rank private freeze, exactly 100 distinct Registry tracks, 0 selected identity conflicts, reproducible SQL/JS scores, source/native-date accuracy, and successful **Preview-only** staging/integrity checks using actual entries. Private snapshots or a green unit-test fixture alone cannot pass. No published edition yet.

## PASS 5 — Release the actual Top 100

**Scope:** the retained `top100` programme, `wk_chart_editions_v2`, `wk_chart_entries_v2`, `wk_chart_source_coverage_v2`, `chart_assert_publishable_edition`, the existing public chart reader and necessary prospective methodology-scoped country-of-origin fix. `toprnb` remains untouched. Country of artist origin is informational under the founder's 19-Nov decision; it cannot block an otherwise eligible recording, while recording identity integrity remains mandatory.

**Execute in this exact order:**
1. Preview-stage the exact G4 frozen 100 and run the existing publisher's full integrity checks. Verify intended EAT edition/date and actual source-period disclosures. No invented previous-week movement or aggregate listening totals.
2. Prove authenticated Admin approval/stage, duplicate publication denial, real desktop/mobile chart route, public-read shape and withdrawal/rollback on the actual selected entries.
3. Obtain **separate explicit founder approval of the inaugural public edition and exact release artifact**. Without it, **G5=HOLD** regardless of code readiness.
4. Promote tested forward migrations/runtime/frontend only through the existing release workflow, publish once using the controlled publisher, then independently read back the live edition and ranks **1…100**. Verify artist/title, canonical Track IDs, methodology, source coverage, publisher identity/date, no duplicate edition and actual browser behavior.
5. Rehearse the next scheduled Preview evidence-to-shortlist refresh without re-researching all 600 positions or automatically publishing a new week.

**EXIT G5:** private Research Notes and independently reviewed learning outcomes remain retrievable for the next cycle with no public leakage or unapproved self-modification; **one founder-approved published live `top100` edition**, exactly 100 consecutive ordered positions, 100 unique genuinely qualified canonical recordings, G4 freeze/source lineage, correct methodology and evidence dates, publisher integrity PASS, exact public desktop/mobile readback, no `toprnb` mutation or invented history. A merged PR, private freeze or staging result is **not** G5.

## Mandatory execution loop, no sixth pass

For **each** pass: **READ exact live Preview input → PIN source/branch and scope → CHANGE only listed components → TEST locally + disposable PostgreSQL → VERIFY actual Preview outcome → RECORD one gate evidence receipt in issue #1391 → PASS or HOLD**.

The evidence receipt must name: pass and source commit, exact five-source input identity (private reference only), allowed changed paths, local tests, database/Storage/browser verification, shortlist/Registry/expense counts where applicable, blockers, rollback and PASS/HOLD. A failed gate is repaired **inside that same pass**, not by adding stages, per-candidate Mac launchers, a new approval ladder or a sixth milestone. One active implementation change set at a time; no untested PR, skipped CI claimed PASS, synthetic 100 represented as live, unauthorized Production mutation, or unauthorized publication.

**Current status:** G1=NOT RUN · G2=NOT RUN · G3=NOT RUN · G4=NOT RUN · G5=NOT RUN. The genuine five receipts and existing Preview Studio are real starting assets; they are **not** proof the chart is publishable.
