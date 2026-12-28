# MIZIZI Recording research and Registry execution plan

**Status** · Planned, 27 December 2026. This document defines acceptance criteria. It records no implementation or deployment approvals.

Deliver the [Recording research product contract](mizizi-recording-research-product-contract.md) in **three PRs, four implementation commits and one coordinated release**. The 20 numbered work items below belong inside those commits. Include forward migrations, generated types, tests and replay proofs with the behaviour they cover. Fold this planning snapshot into the first implementation commit before submitting PR 1.

| PR | Branch | Commits | Boundary |
| --- | --- | --- | --- |
| 1 | `feat/mizizi-recording-knowledge-resolution-v1` | 1 | Resolve internal knowledge without provider calls or canonical writes |
| 2 | `feat/mizizi-autonomous-recording-research-v1` | 1 | Research outstanding questions and propose evidence-backed changes |
| 3 | `feat/mizizi-autonomous-registry-execution-v1` | 2 | Authorize and verify operations, then integrate the worker and Admin |

Stack each branch on its predecessor. Test the full pass locally, submit only its changes, merge in order and validate the integrated main revision. Use the Supabase CLI to generate migration filenames. Keep passed checks when their inputs and dependencies remain unchanged. Do not release incomplete passes separately.

## Replay and evidence

Use the frozen 22 December 2026 edition for the 100-Recording replay. Also exercise a single Recording and an explicitly selected group. Keep grants, evidence receipts, case identifiers, provider payloads, media references and the private fixture manifest outside the public repository. Use synthetic equivalents in public tests. Compare worker matches against an independently reconciled catalogue list, including negative controls. Do not infer misses from an empty link column or assume a job succeeded at enrichment because it completed.

The frozen baseline has 16 historical ISRC decisions, ten linked to earlier determination events and six passing the currentness check. The six remaining enrichment outcomes need investigation under the matching policy. All 16 have retained Apple preview references. A reference alone establishes neither present availability nor playback permission. Use the [source policy](mizizi-recording-source-policy-v1.md) and [metadata policy](mizizi-recording-metadata-policy-v1.md) as the starting point. Version and test policy changes explicitly.

Paths for worker modules are relative to `scripts/registry/agents/mizizi/runtime/`. SQL routines belong to `mizizi_private` unless qualified.

## Pass 1 · Resolve identity and account for existing facts

**Commit 1**

`feat(mizizi): resolve recording identity and reconcile Registry knowledge across determinations`

**1.1 — Freeze the test population.** Read grant targets, the edition ranking fingerprint and the exact determination event and revision per recording. Join grant jobs to cases, command receipts and evidence links. Keep the chart position from the frozen ranking separate from iteration order. Capture only necessary structured fields and fingerprints in an isolated test database. No API calls. Preserve two recording IDs with the same title. Verify exactly 100 distinct targets and that the live determination still matches before using a result for action.

**1.2 — Fix what counts as current.** In `admit_recording_research_grant_knowledge_v1`, separate historical matches on case and policy from verified current decisions. Use `recording_isrc_decision_current_v1` on the exact grant subject, including workspace, case revision, determination, policy, evidence fingerprints and rejections. For each decision record the failing condition. Apply equivalent currentness checks to duration and downstream facts. Preserve history. A prior decision can suggest a candidate, never authorize a new write on another determination.

**1.3 — Add candidate discovery to the trusted reader.** Extend `recording_research_job_subject_v1` alongside `recording_research_registry_snapshot_v1`. Keep the current binding as its own field. Resolve candidates from the authorized subject server-side. Do not accept arbitrary catalogue IDs from the worker. Query by exact provider ID with storefront, normalized ISRC, established artist IDs and aliases, title variants, version labels and active release memberships. Include inactive and pending hits for duplicate prevention only. Check query plans with the full batch before adding indexes. Avoid a catalogue scan per Track.

**1.4 — Assemble the evidence for each candidate.** Read `registry_tracks`, `registry_track_provider_links`, `registry_track_artists`, artist and alias records, `registry_release_tracks` and their release and media records. Return per-relationship status, provider object ID, territory, credit role, version, source ID, observation time, validity and state fingerprint. Keep private media references inside authorized readers. A missing role is unknown. Preserve both the chart display name and normalized artist IDs. Match registered names before splitting a collaboration string.

**1.5 — Resolve the candidate set.** Keep every reason for and against a match. An active, uncontradicted existing binding takes precedence. For an unlinked recording, propose a unique active target only when a current verified ISRC or matched provider identity agrees with artist and version evidence and no stronger identifier contradicts it. Hold conflicting hard IDs, multiple plausible versions and cross-recording collisions. A title or approximate duration can find candidates but cannot authorize a link. If the link disagrees with stronger evidence, freeze dependent actions and open a correction case.

**1.6 — Return one result per question.** Modify `run-recording-research-engine-v1.ts` to consume the full Registry context. Replace the binary link test in `recording-research-coverage-v1.ts` and `admit_recording_grant_enrichment_v1`. Report lookup status separately from link status. Report field outcomes as established from Registry, supported, missing, contested, stale or outside scope. Keep Registry evidence references distinct from provider observations to avoid counting the same fact twice. A field supplied by a provisional candidate remains conditional until identity is established.

**Regression cases** · Include Mboka and Siaka for linked-track reuse, alias resolution and separate credit investigation. Test Chai ya saa kumi across single and EP memberships. Include I'll Be Okay, Somebody's Daughter, Run Like Water, Nitafanyaje, LAST DANCE and Hate in the independent candidate search. Use both Kaumbete subjects, Finale and Beta for collision, version and disputed-evidence tests. Use Nairobi and Nakupenda for unrelated-artist controls. Preserve the expected outcomes in the private fixture manifest.

### PR 1 acceptance

- [ ] P1.01 — 100/100 distinct chart Recordings reconciled against the exact edition.
- [ ] P1.02 — 900/900 outcomes accounted for across identity, ISRC, Registry, release, duration, artwork, credits, preview and destination.
- [ ] P1.03 — 100% of independently established Registry matches found across the whole edition.
- [ ] P1.04 — Zero incorrect confirmed matches, including unrelated artists with identical titles.
- [ ] P1.05 — 16/16 historical ISRC decisions assessed with their dependencies.
- [ ] P1.06 — 10/10 earlier determination cases identified and marked for reassessment.
- [ ] P1.07 — 6/6 current ISRC decisions recognized.
- [ ] P1.08 — All alias and collaboration fixtures pass, including a missing collaborator role on an already linked Track.
- [ ] P1.09 — Zero silent consolidations across multiple ISRCs, duplicate chart subjects or distinct release memberships.
- [ ] P1.10 — Zero external requests during reconciliation.
- [ ] P1.11 — Zero canonical mutations and unchanged frozen ranking fingerprint.
- [ ] P1.12 — All existing Recording research regressions and the full fixture suite pass.

## Pass 2 · Decide what to research and when to stop

**Commit 2**

`feat(mizizi): orchestrate adaptive research, provider intake and evidence-backed recording determinations`

**2.1 — Make the planner drive execution.** Extend or version `planRecordingResearchV1` in `recording-research-mandate-v1.ts`. Its present contract covers six questions and Apple/Spotify. Include ISRC, Registry and duration, plus explicit Registry, retained evidence, discography, MusicBrainz and web capabilities. Use server-verified authority and facts. Build the job plan after Pass 1, before the provider loop. Every call must name a missing question and the evidence it could add. Keep the existing grant scope, request journal, lease and limits across retries.

```text
read exact subject and check grant
reconcile Registry + retained evidence
repeat
    close established questions and isolate contested dependencies
    select cheapest authorized action capable of changing an open decision
    stop if complete, out of budget, stale, or no useful action remains
    check lease and reserve the request before network I/O
    inspect the source, persist findings, record absence or retry reason
    on new recording or release IDs repeat Registry reconciliation
    reassess only decisions affected by the new information
    do not repeat an unchanged query with unchanged evidence
return one decision and reason per requested field
```

**2.2 — Correct the reuse test.** In `hasReusableProviderEvidenceV1` distinguish a request already attempted from a question already answered. A conflict can prevent the same futile fetch while leaving a question unresolved. A false availability flag can answer whether one provider offered a preview at that time. It cannot establish a usable preview. A release check flag does not establish a UPC. A generic artist display string does not establish composer, producer or featured artist roles. Cache by provider object, version, territory, field and freshness. Reassess authority whenever the determination or applicable policy changes.

**2.3 — Repair the 16-case path before live research.** For the ten older determinations, evaluate current receipts under the current grant's actual source rules. Confirm the chart Apple appearance, IDs, version, evidence independence, legitimacy reviews and conflicting claims. Issue a fresh decision only if authorized and all checks pass. Preserve the old decision and the relationship between them. For the six passing the currentness test, trace each remaining condition in the diagnostic sequence below. Keep eligibility separate from worker execution. No manual transfer of assertions between determinations.

**2.4 — Connect Apple intake and discography.** In `recording-research-sources-v1.ts`, pass verified identifiers to Apple. First reuse a valid matching song receipt. Next inspect a matched Apple song ID. If only the ISRC is known, verify the supported catalogue lookup in isolation and implement the missing resolver if needed. Require that returned ISRC, artist, version and territory agree. Fall back to title and artist for discovery only. Resolve zero, one and multiple hits explicitly. Never choose the first result by default.

Reuse the provider inspection and normalization logic in `supabase/functions/provider-intake-api/index.ts` and the existing Apple pilot, extracting a shared read-only adapter if needed. Keep the Admin caller identity separate. Use `recording-discography-reuse-v1.ts` to resolve album ID and membership before acquiring missing release data. Verify contracts for song ID, album ID, artist IDs, UPC, label, copyright, release date and precision, track/disc position, duration, credits, artwork, destination and preview. Preserve unsupported fields as unknown. Add retention and validation rules before storing any new field type.

**2.5 — Apply this decision table.** These are proposed conditions for the new path. Existing controls remain in force until a versioned replacement passes replay.

| Claim | Evidence required | When evidence disagrees |
|---|---|---|
| Recording ISRC | Current chart anchor, eligible source classes, one valid code, no blocking contradictions | Hold all dependent writes and recheck the exact recording |
| Track link | Unique active identity with independent artist/version checks, no competing strong ID | Retain competing IDs and specify the missing discriminator |
| Duration | Two independent eligible origins, same recording, spread at most 2,000 ms, canonical value compatible | Keep an agreeing Registry duration. Hold differences outside tolerance |
| Release | Verified album mapping or supported release identifier, compatible edition and membership | Split distinct releases. Hold incompatible claims about the same release |
| Artist credit | Resolved person, role and recording or release scope, backed by eligible role evidence | Keep valid existing credits. Hold only the unsupported role unless identity is in doubt |
| Artwork, destination, preview | Evidence from the provider on the resolved object, correct territory and approved reference format | Keep provider-specific results. Check use rights and current availability separately |
| Context and credits from the web | Inspect the original page and preserve the exact claim, source and upstream origin | Syndicated copies count once. Search snippets remain leads |

**2.6 — Correct the decision contract.** Trace `recording_isrc_assessment_v2` into `admit_recording_isrc_knowledge_v2` and the TypeScript handler. SQL permits a qualifying direct or reviewed single receipt with the required chart anchor. The handler currently rejects an admitted result with fewer than two evidence IDs. Add a fixture for each permitted disposition, expose the verified disposition and expected evidence conditions, and enforce the same versioned rule end to end. A single ordinary lead still fails. Test this mismatch separately. Its impact on the baseline grant remains unproven.

**2.7 — Make a refusal to act observable.** Replace ambiguous null outcomes with structured reasons at the point each check fails. Include source eligibility, accepted and rejected origins, missing identity anchor, stale determination, missing capability, no additional facts, unresolved values and verifier failure. Keep model-assisted interpretation optional for difficult names, credits and web passages. It may propose bounded hypotheses citing source IDs. It cannot approve a match, set its own authority or count as a source. Test it against the deterministic baseline before enabling it.

**Diagnostic sequence for the six current decisions** · Verify subject and policy binding in `recording_enrichment_subject_v1`. Trace provider URL, source class, independent origins, exact identity checks, valid media and release conflicts in `recording_enrichment_assessment_v1`. Inspect empty facts and scoped authority in `issue_recording_enrichment_grant_v1`. Compare the per-job result, execution and verifier receipts with the assessment used by the grant summary. Distinguish a decision never issued from one excluded by aggregation. Preserve the first failing check and the affected fields.

**Decision record** · Capture subject, version, objective, status, proposed value, supporting and contradictory evidence, policy version, dependencies, reason, proposed Registry action, review requirement and recheck date. Reuse historical corrections and unsuccessful lookups only while the underlying conditions remain valid.

**Efficiency target** · Reduce avoidable requests by at least 50% without reducing evidence coverage. Classify avoidable requests against the same starting snapshot and budget in both runs. Compare logical requests using recorded fixtures with live networking disabled. The historical 728 provider requests include 672 web requests, of which 544 were on jobs yielding no web evidence. A fruitless lookup can still be necessary. Report actual provider traffic and billable searches separately.

### PR 2 acceptance

- [ ] P2.01 — 16/16 historical ISRC traces end in an explicit determination or reason.
- [ ] P2.02 — 16/16 evaluated for Apple intake eligibility.
- [ ] P2.03 — 16/16 retained preview references accounted for separately from permission and playability.
- [ ] P2.04 — 10/10 earlier cases reassessed using current evidence and authorized policy.
- [ ] P2.05 — 6/6 current cases traced through eligibility, execution and reporting with blockers explained.
- [ ] P2.06 — Every newly established ISRC triggers Registry reassessment.
- [ ] P2.07 — Every newly established ISRC triggers applicable Apple inspection or verified evidence reuse.
- [ ] P2.08 — Zero unnecessary calls for already established objectives.
- [ ] P2.09 — Zero accepted claims without attributable evidence.
- [ ] P2.10 — Zero unexplained deferrals.
- [ ] P2.11 — Zero model-generated claims accepted without independent validation.
- [ ] P2.12 — Identical input snapshots, policies and retained observations yield identical deterministic decisions.
- [ ] P2.13 — Zero unauthorized canonical mutations. Exercise proposed changes in comparison-only mode.
- [ ] P2.14 — All Pass 1 checks remain green.

## Pass 3 · Execute verified changes and prove the result

**Commit 3**

`feat(mizizi): authorize governed Registry mutations, verification and dependency-aware correction`

**3.1 — Make three independent decisions explicit.** The research grant permits scoped private knowledge admission. A canonical change needs its own authorized operation. Public display and playback require their own applicable decisions. Keep `recording_scoped_capability_v1` bounded to its three existing knowledge capabilities. Do not reuse a staff JWT or turn off human approval globally. Inventory the available command, operation version, actor, executor, grant, verifier, correction and public reader for each intended change. A missing operation returns a named hold and becomes an implementation item.

**3.2 — Start with existing Tracks.** Add a typed plan containing the exact subject and target IDs, determination event and revision, evidence IDs and fingerprints, field, prior and proposed values, policy, expected state fingerprint, dependencies and permitted operation. Omit identical values. Reject an unverified overwrite. Authorize only the specified rows and action, with a short expiry and a machine principal. Re-read state under lock before committing. Use the established Charts determination writer or a narrowly authorized version to append a verified link. Never update the old event or frozen rankings in place. If linking changes the determination, reread the subject and regenerate affected decisions under valid authority before continuing.

**3.3 — Enable operations in increasing order of consequence.** Each row needs a successful isolated write, denial test, independent readback, replay and reversal before it can be enabled. These are existing operation families to inspect and extend, not claims of current machine permission.

| Order | Action | Implementation boundary |
|---|---|---|
| A | Reuse valid linked facts | Serve established fields through authorized readers. No redundant mutation |
| B | Link unique active Track | Verify Charts command, revision, competing appearances and canonical target. Preserve rank and history |
| C | Fill missing verified fields | Adapt reviewed Track and Release profiles, ISRC projection and provider link operations with narrowly scoped machine versions |
| D | Add proven credit or membership | Resolve exact artist, role, ordering and release. Add only the proven relationship. Never replace an entire set to add one item |
| E | Bind media and destinations | Validate reference, ownership of mapping, freshness, applicable rights and territory. Verify actual consumption separately |
| F | Create a missing entity | Repeat duplicate checks including pending drafts. Create a draft through a machine-authorized version of the existing identity command. Add dependencies, verify, then separately activate if eligible |
| G | Correct prior changes | Stop dependent writes, verify current state and supersede in reverse dependency order. Preserve intervening edits and evidence history |

**3.4 — Preserve separate transactions.** Keep identity, credits, provider links, metadata, activation and display independently durable. Persist a receipt after each successful operation. A later failed credit leaves a verified draft resumable and unpublished. Use a stable effect key derived from target, operation, desired value and prior state. Persist evidence and grant identity alongside it. New grants must not duplicate the same change. On uncertain completion, read the previous receipt and canonical result before retrying. Enforce uniqueness across concurrent jobs.

**3.5 — Verify and correct.** Read back the Registry row and relationships from the canonical reader. Check the Admin result, public Charts projection, artwork component and applicable player independently. Record missing reference, permission denied, stale reference and operational failure separately. A preview URL alone never passes the player test. For a correction, compare today's state with the exact machine-written state. If another editor changed it, preserve the newer edit and raise the conflict. Test revocation of evidence after dependent writes, including withdrawn media permissions.

**Commit 4**

`feat(mizizi): execute and verify autonomous recording enrichment with end-to-end Admin reporting`

Implement worker orchestration for the operations in 3.1–3.5 and the following reporting and release work.

**3.6 — Replace misleading success counts.** Update `run-recording-grant-dispatch-v1.ts` to consume each enrichment result and report pending, deferred and verified outcomes. Update `src/pages/admin/review/mizizi/RecordingResearchGrantsPanel.tsx` and the corresponding reader. Display historical, current, reused, newly admitted, linked, changed, verified, held and failed separately. Give each target a drill-down with current field, proposed field, evidence, reason, action, verification and correction history. Use a single primary status per field and separate event totals. Count unique Tracks changed separately from fields changed. A closed worker job must never imply a Registry update.

**3.7 — Prove and release.** Extend `scripts/acceptance/verify-mizizi-recording-research-grants-v1.sql`, `scripts/acceptance/verify-mizizi-recording-automatic-enrichment-v1.sql`, the Recording Vitest suite and `.github/workflows/mizizi-recording-enrichment.yml`. Use disposable PostgreSQL with the actual worker role. Assert positive results as well as denied writes. Run the 100-subject replay twice. Compare canonical state, duplicates, private receipts, ranking fingerprint, requests, review load and changes between runs. Test revoked grant, changed policy, concurrent human edit, second worker, partial completion and failed verifier.

**Proof by commit** · Commit 3 covers P3.01–P3.12 for authority, verification and reversal. Commit 4 covers P3.13–P3.26 through the worker and Admin integration.

### PR 3 acceptance

- [ ] P3.01 — Positive execution and canonical readback pass for every enabled capability.
- [ ] P3.02 — Out-of-scope actions and cross-target access denied.
- [ ] P3.03 — Expired or revoked grants denied, including revocations during queued and running work.
- [ ] P3.04 — Stale determinations and changed targets rejected, then reassessed under valid authority.
- [ ] P3.05 — Duplicate commands produce no duplicate effects.
- [ ] P3.06 — Concurrent workers create no duplicate entities.
- [ ] P3.07 — Verifier failure is contained and recorded, with dependent actions blocked.
- [ ] P3.08 — Interrupted workflows resume from the last verified operation.
- [ ] P3.09 — Source withdrawal identifies all dependent decisions and initiates governed correction.
- [ ] P3.10 — Reversal preserves intervening human changes.
- [ ] P3.11 — Existing human administration workflows pass regression tests.
- [ ] P3.12 — Unauthorized direct writes denied.
- [ ] P3.13 — Complete the isolated 100-Recording execution through the real Admin-to-worker path.
- [ ] P3.14 — 100% of independently expected eligible actions execute. Include positive fixtures for each operation so zero writes cannot produce a false pass.
- [ ] P3.15 — 100% of executed mutations independently verified.
- [ ] P3.16 — Zero successful mutations without receipts.
- [ ] P3.17 — Zero duplicate Tracks.
- [ ] P3.18 — Zero duplicate Releases.
- [ ] P3.19 — Zero duplicate credits.
- [ ] P3.20 — Zero unauthorized metadata overwrites.
- [ ] P3.21 — Zero historical ranking changes.
- [ ] P3.22 — Zero display or playback without its own authority.
- [ ] P3.23 — Admin totals reconcile exactly with decision and mutation receipts.
- [ ] P3.24 — Second identical execution produces zero redundant mutations or avoidable acquisitions.
- [ ] P3.25 — Every case routed to human review has a specific unresolved question and reason.
- [ ] P3.26 — All Pass 1 and Pass 2 checks remain green.

## One coordinated production release

Verify merged main, the running worker build, policy digest, deployment prerequisites and rollback target. Promote compatible SQL and readers with regenerated types and replay proofs. Deploy only changed Edge Functions. Deploy the Lightsail worker in comparison-only mode and the Admin frontend through the normal Production Finish update. Confirm that operational settings and policies match the reviewed release.

Start with one authorized existing-Track enrichment. Verify the canonical result and applicable consuming surfaces, then expand by proven operation. Enable entity creation only after its own checks pass. Reuse existing evidence under valid authority. Do not issue a paid research grant for development testing.

Stop the affected operation and its dependents on a wrong link, unauthorized change, lost credit, duplicate, failed verification or ranking drift. Preserve the journal. Restore the previous accepted runtime if needed. Reverse only verified effects whose current state still matches. Verify canonical and downstream state again and retain the release receipts.
