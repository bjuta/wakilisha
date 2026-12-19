# Governed Machine Autonomy: MIZIZI implementation plan

Date: 2026-12-19
Status: Planned; production acceptance not sealed.

## Objective and doctrine

Human approval is not a universal prerequisite. Machines may research, assess, decide, execute, verify and correct within delegated, revocable authority. Every consequential decision must be attributable, evidence-backed, policy-bound, auditable and subject to governed correction. Human operators retain ultimate control. Measure knowledge quality, execution safety and administrative workload eliminated.

Deliver autonomous Recording enrichment as the first complete implementation of a reusable, reversible machine-decision lifecycle. Do not undertake a platform-wide retrofit.

## Verified baseline

Read-only production inspection established:
- Review contracts recognize user:, system: and policy: principals; exact reviewed execution grants currently require human approval.
- Fifteen historical MIZIZI capability grants: eleven expired, four revoked, zero currently valid.
- 1,050 successful verified operations linked to delegated system capability grants: 737 Release slug canonicalizations, 161 Chart Track slug synchronizations, 88 Release single identity alignments and 64 Track slug canonicalizations. All 1,050 have linked canonical write events with before and after values.
- Artist origin admission is enabled without human approval but requires verification; no historical execution of that operation was found.
- Evidence and review event immutability guards exist. Canonical write events lack a dedicated immutability trigger; UPDATE/DELETE/TRUNCATE grants require hardening, including TRUNCATE for anon. Effective external exploitability was not tested.
- Review supersession/reopening and evidence eligibility checks exist. Dependency-aware reversal and automated canonical correction remain unproven.
- Brave discovery acceptance passed: 25 successful requests, 250 results, five Recordings, $0.125 gross. Source retrieval, evidence verification and canonical admission remain untested.
- Gen15 remains held. Migration 20261219122406_mizizi_recording_admin_dispatch_v1.sql and dispatch deployment remain pending; preserve exact edition binding, existing JIT and job lifecycle.

## Implementation phases

### 1. Governance foundation
Targeted preflight: trace system-grant issuance, execution and verifier chain, current admission holds, audit permissions and exact Recording mutation contracts. Reuse existing principals, capability grants, operation catalogue/versioning, evidence, review, execution grants and mutation ledger. Harden canonical write-event permissions and immutability. Bind evidence, policy version, decision, target state, execution and writes. Establish narrowly scoped, revocable machine authority and independent verification; do not simply disable human approval flags. Reuse workspace holds and operation controls.
Gate: machine authorization succeeds within policy; out-of-scope, revoked or stale authority and audit tampering fail.

### 2. Governed reversal
Use existing historical operations as a read-only reference corpus. Identify original decision and writes, resolve dependencies and intervening changes, construct an operation-aware compensating plan, authorize it through existing infrastructure, execute and verify. Preserve original history and link correction receipts. Never blindly restore snapshots or delete history.
Gate: disposable tests demonstrate execution, supersession, reversal and verification, including intervening dependent mutations and safe refusal when reversal cannot be governed.

### 3. Research intelligence (existing four work packages)
1. Registry-first: read canonical identity, artists, Releases, contributions and evidence; research meaningful gaps only; close already satisfied cases.
2. Open-web discovery: integrate Brave using MIZIZI_BRAVE_SEARCH_API_KEY; secure cross-domain original-source retrieval; snippets are discovery leads, not evidence.
3. Configurable source governance: approved/restricted/unclassified sources, govern trust rather than discovery, retain permission and policy fingerprints.
4. Evidence assessment: deduplicate by lineage, corroborate independently, distinguish versions and roles, reconcile conflicts, authorize supported conclusions and defer insufficient evidence without generating routine review tasks.
Gate: representative confirmed Recordings enriched without individual human approval; unsupported admissions blocked.

### 4. Automated reassessment and correction
Connect source revocation, contradictory evidence, policy changes, identity changes and evidence expiry to affected decisions, reassessment and verified correction. Reuse existing job lifecycle and eligibility mechanisms. Avoid a new scheduler/service unless demonstrated necessary.
Gate: challenge an accepted fact, reassess and correct automatically within authority, preserving history.

### 5. Administrative oversight
Extend existing Charts Studio to start edition-bound research, report completed work, inspect evidence/authority/history, challenge or reverse decisions, suspend/revoke authority and consolidate material exceptions. No new Headquarters application or routine approval queue.
Gate: admin can inspect and intervene without processing individual assertions.

### 6. Full Top 100 acceptance
Use the published 14 December 2026 edition, exact 100 confirmed Recordings. Measure actual knowledge enrichment and active admin effort against a documented baseline. Deferral alone does not count as meaningful resolution.
Proposed targets (pending approval and measurement):
- At least 90% of Recordings require no human intervention.
- At least 80% reduction in active admin research time.
- Zero unauthorized mutations, unsupported automatic admissions or duplicate actionable review tasks.
- 100% consequential decisions with complete audit trails and canonical mutations with verified correction pathways.
- Consolidate material unresolved exceptions by issue.
Gate: demonstrate these outcomes, not just successful jobs or search volume.

### 7. Production finish
Follow existing WAKILISHA deployment workflow: patch and validate locally; disposable database acceptance including negative authorization and reversal tests; protected CI and merge accepted candidate; apply required production migrations separately, deploy affected Edge Functions, build and activate exact accepted frontend generation, verify live Charts Studio lifecycle and seal production acceptance with evidence. Keep Gen15 held until relevant gates pass.

## Scope controls
No parallel evidence/audit ledger or authorization framework, indiscriminate removal of human approval, platform-wide retrofit, additional routine human review queues or premature completion claims. Reuse existing infrastructure; introduce new contracts only when necessary. Human authority remains supreme. Risk and reversibility determine safeguards, not actor type alone.

## Checkpoint and next action
Begin Phase 1 targeted preflight, identify exact files, SQL contracts, permissions and fixtures, then implement. No further broad architecture audit. Precise migration requirements remain unestablished. No production mutations or runtime implementation changes were made by recording this plan. Dependency-aware reversal, audit hardening and automated correction are blocking acceptance requirements. Numerical targets and sequencing are proposed engineering decisions, not measured outcomes.
