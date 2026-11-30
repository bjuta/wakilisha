# Charts 2.0 G2 — real Preview zero-model research acceptance

**Acceptance date:** 30 November 2026. **Disposition:** G2 **calibration execution accepted**; recording-identity research **unresolved/paused**; release **HOLD**. This document records the actual product result, not a manual ChatGPT research brief, synthetic fixture, provider match, or permission to publish.

## Scope and immutable state

- Environment: existing G2 **Preview** Supabase project `ehkmjrjjhzyjkxdfsqdc`; Production Registry project `pgzizndxdyhqmtyywjmt` was read-only throughout G2.
- Workspace `70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea`; case `69e18345-e69b-43f8-a195-6121c013b1c4`, revision **2**, `in_progress/research`. Case state is deliberately unchanged.
- Frozen input SHA-256: `176c64929132e6335890a3b3a1b839a00a952440693c73eadc80fd934976489d`. Frozen membership `b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4`, observations `96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66`.
- Exact first-party factual Note: `24185703-1edc-401a-b076-a109b0730bc5`, SHA `68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710`. The founder's review remains `owner_attested`, **not independent**, `model_processing_allowed=false`, `verified=false`.
- Exact research job: `4f7294a2-e2ef-499a-b435-2ceeb4d235bd`, `mizizi.case_research_v1`, successfully admitted **2026-11-30 15:41:48.681802 UTC** and completed **15:42:03.620252 UTC**, one worker attempt and no remaining worker lock.
- The existing product's immutable `mizizi_private.research_passes` row **id 3**, `ordinal=1`, recorded **2026-11-30 15:42:01.320386 UTC**, matches the exact job ID. Fingerprint `17ee0e5f51a984682e3143903b0070c2b8cea94625c131548bd34d4c60765b10` equals both the recomputed SHA-256 of its original `body_text` and the job result's `investigation.lastFingerprint`.
- Pass method: `mizizi.owner_attested_zero_model.v1`. `costUnits=0`, zero source receipts, zero verified findings, zero proposed leads. Recorded decision `pause`, null next question, and revisit trigger **new independently authorized provider/source identity evidence under a separate research grant**. Job result `insufficient_evidence` / investigation disposition `paused`, sourceReferenceCount 0.
- The owner-authorized zero-model grant `67f5596e-1c01-4480-8ff0-b428dcdf72e2` was exact-job and 7-minute-bounded; it expired. The JIT executor was reset to a cleared password and an expired login time, with no active lease.

## Accepted product behavior

The actual G2 program traversed **existing exact-job admission → steward-signed owner grant → lease claim → four original Storage byte validations → frozen Registry discovery → owner-Note metadata readback and recheck → immutable pass append → durable SHA/ordinal readback → job completion → JIT credential cleanup**.

It did not send original Note text or chart evidence to an LLM, call paid providers, create an external source receipt, merge recording identities, change canonical Registry data, score/freeze a 100-track candidate, or publish any chart. The result is **a true accepted zero-model research-worker transport/calibration** with an honest unresolved outcome; it is **not** an independently established cross-provider ISRC match, autonomous web-research qualification, or a resolved case.

**Do not rerun** the owner-attestation, G2 admission, or zero-model activation scripts: this immutable job and pass already exist and are successful.

## Release boundary (not yet cleared)

The current hosted Preview still contains 314 recorded migrations, head `20261129160808`, **plus temporary hot repairs** for the owner-attestation readback and zero-model grant/journal functions. Do not treat that Preview as a clean 316-migration deployment. Neither Production nor the public chart surface has been changed.

The repository owns two ordered forward migrations on **unmerged** G2 PR #1449:
- `20261130130341_mizizi_g2_owner_attested_review.sql`: genuine typed owner-attestation readback, model-processing disabled; prior clean 315-chain replay proof exists.
- `20261130155124_charts2_g2_zero_model_execution.sql`: CLI 2.107.0 minted, corresponding to the already-exercised Preview zero-model grant and immutable journal guard. The clean 316-chain replay and genuine operator/JWT acceptance are now **PASS** in established CI run [46455867434](https://github.com/bjuta/wakilisha/actions/runs/46455867434), with [sealed migration proof](replay-proofs/20261130155124_charts2_g2_zero_model_execution.sql.json) and 316-migration schema baseline. This is valid *unlinked disposable replay* and does not stamp or repair the hosted 314-migration Preview. Final protected branch-head CI and release review remain distinct gates.

**Engineering completion is not Production promotion.** Parent PR #1442 and implementation PR #1449 remain on merge/deployment HOLD pending normal clean-replay, review, release, and Production acceptance authority. The existing G2 calibration case may remain `in_progress/research` while its one job is terminally `succeeded` with a paused evidence disposition; those are distinct state machines.

## Scope boundary: work after G2

Autonomous web/browser discovery, independently authorized source examination and model interpretation, true cross-platform identity attribution, 1,000-recording quality/economics qualification, 100-track private freeze, and chart publication belong to later MIZIZI/Charts 2.0 work packages. They are **not** hidden success conditions of this G2 zero-model calibration and should not be disguised as completed. Preserve the unresolved Shazam observation and any unverified Audiomack/YouTube/Apple recording-link claims.

## Read-only acceptance verifier (against the exact hosted Preview)

```sql
select
 (select count(*) from platform_private.jobs j where j.resource_id='69e18345-e69b-43f8-a195-6121c013b1c4'::uuid and j.status='succeeded')=1 as exact_job_succeeded,
 (select count(*) from mizizi_private.research_passes p where p.case_id='69e18345-e69b-43f8-a195-6121c013b1c4'::uuid and p.job_id='4f7294a2-e2ef-499a-b435-2ceeb4d235bd'::uuid and p.ordinal=1
  and p.fingerprint=encode(extensions.digest(p.body_text,'sha256'),'hex')
  and p.body_text::jsonb->>'modelVersion'='mizizi.owner_attested_zero_model.v1'
  and p.body_text::jsonb->'costUnits'='0'::jsonb
  and p.body_text::jsonb->'sourceReceipts'='[]'::jsonb
  and p.body_text::jsonb->'findings'='[]'::jsonb
  and p.body_text::jsonb->'decision'->>'action'='pause')=1 as immutable_no_model_pass_valid,
 (select count(*) from mizizi_private.chart_zero_model_worker_grants_v1 g where g.job_id='4f7294a2-e2ef-499a-b435-2ceeb4d235bd'::uuid and g.valid_until<clock_timestamp())=1 as worker_grant_expired,
 (select rolpassword is null and rolvaliduntil<clock_timestamp() from pg_authid where rolname='mizizi_executor') as jit_credential_cleared,
 (select count(*) from supabase_migrations.schema_migrations)=314 as preview_hot_repair_not_clean_migration;
```

This verifier is read-only, intended for private administrator execution against this **exact G2 Preview** only. No CI fixture should pretend that a disposable database contains the actual live job.
