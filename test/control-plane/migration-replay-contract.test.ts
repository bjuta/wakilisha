import {
  readFileSync,
} from "node:fs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  describe,
  expect,
  it,
} from "vitest";
import {
  analyzeMigrationText,
  validateReplayProof,
  validateRetiredMigrationReceipt,
  newestReplayEvidenceMode,
} from "../../scripts/control-plane/verify-migration-replay-contract.mjs";
import {
  validateHistoricalCleanReplayProof,
} from "../../scripts/control-plane/verify-historical-migration-clean-replay.mjs";
import {
  validateRnb18StagedFields,
  RNB18_STAGED_MODE,
  RNB18_STAGE1,
  RNB18_BASE,
} from "../../scripts/control-plane/verify-rnb18-staged-retirement.mjs";
import {
  validatePendingSchemaState,
  validateRepositorySchemaSnapshot,
} from "../../scripts/control-plane/verify-repository-schema-snapshot.mjs";
import {
  isDisposableCiReplayProof,
  validateDisposableCiReplayProof,
  TERMS_CI_REPLAY_PROOF_MODE,
  TERMS_CI_MARKERS,
  SEO_CI_REPLAY_PROOF_MODE,
  SEO_CI_MARKERS,
  REGISTRY_CI_REPLAY_PROOF_MODE,
  REGISTRY_CI_MARKERS,
  SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE,
  SEO_PUBLIC_ROWS_CI_MARKERS,
  SEO_STATEMENT_CI_REPLAY_PROOF_MODE,
  SEO_STATEMENT_CI_MARKERS,
  validateSeoPublicRowsPair,
  RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE,
  RECORDING_RESEARCH_CI_MARKERS,
  RECORDING_ENGINE_CI_REPLAY_PROOF_MODE,
  RECORDING_ENGINE_CI_MARKERS,
  validateRecordingEnginePair,
  RECORDING_ADMIN_CI_REPLAY_PROOF_MODE,
  RECORDING_ADMIN_CI_MARKERS,
  RECORDING_KNOWLEDGE_RESOLUTION_MODE,
  RECORDING_KNOWLEDGE_RESOLUTION_CI_MARKERS,
  RECORDING_PASS3_SCHEMA_MODE,
  RECORDING_PASS3_SCHEMA_CI_MARKERS,
  RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE,
  RECORDING_REGISTRY_EXECUTION_CI_MARKERS,
  MDUndo_RESEARCHER_UPLOAD_MODE,
  MDUndo_RESEARCHER_UPLOAD_MARKERS,
} from "../../scripts/control-plane/verify-disposable-ci-replay-proof.mjs";
import {
  isOfflineOperatorReplayProof,
  validateOfflineOperatorReplayProof,
  OFFLINE_REQUIRED_MARKERS,
  validateReporting1471OfflinePair,
  validateArtist1479OfflinePair,
  validateFirstPaintFrozenObjects,
  validateDiscographyFrozenObjects,
  artist1479UnexpectedDrift,
} from "../../scripts/control-plane/verify-offline-operator-replay-proof.mjs";

describe(
  "migration replay contract",
  () => {
    it("pins Pass 3 schema replay to the exact 324 to 325 migration delta", () => {
      const migrationFile = "supabase/migrations/20261228204756_mizizi_recording_pass3_registry_execution_v1.sql";
      const migrationSha256 = crypto.createHash("sha256").update(readFileSync(migrationFile)).digest("hex");
      const candidateTypes = "4".repeat(64);
      const proof = {
        proof_mode: RECORDING_PASS3_SCHEMA_MODE,
        migration_file: migrationFile,
        migration_version: "20261228204756",
        migration_sha256: migrationSha256,
        base_main_sha: "b".repeat(40),
        replay_candidate_head_sha: "c".repeat(40),
        replay_environment: "supabase-local-unlinked",
        hosted_preview_used: false,
        production_mutation: false,
        workflow_name: "MIZIZI Recording Enrichment Replay",
        workflow_run_id: 123456789,
        workflow_run_url: "https://github.com/bjuta/wakilisha/actions/runs/123456789",
        workflow_conclusion: "success",
        workflow_event: "pull_request",
        workflow_artifact_id: 987654321,
        workflow_artifact_digest: "sha256:" + "d".repeat(64),
        baseline_migration_count: 324,
        schema_migration_count: 325,
        schema_migration_head: "20261228204756",
        schema_types_sha256: candidateTypes,
        generated_baseline_types_sha256: "3".repeat(64),
        generated_candidate_types_sha256: candidateTypes,
        verifier_file: "scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql",
        verifier_git_blob_sha: "e".repeat(40),
        workflow_git_blob_sha: "f".repeat(40),
        proof_scope: "schema_authority_and_admin_contract_only",
        supabase_cli_version: "2.121.0",
        baseline_replay: "pass",
        candidate_apply: "pass",
        verifier: "pass",
        cleanup: "pass",
        ci_markers: RECORDING_PASS3_SCHEMA_CI_MARKERS,
        verified_at: "2026-12-28T23:00:00.000Z",
      };
      const args = {
        proof,
        migrationFile,
        migrationSha256,
        baseMainSha: proof.base_main_sha,
      };

      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, baseline_migration_count: 323 },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, schema_migration_count: 326 },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, migration_sha256: "0".repeat(64) },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, generated_candidate_types_sha256: proof.generated_baseline_types_sha256 },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, ci_markers: RECORDING_PASS3_SCHEMA_CI_MARKERS.slice(1) },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        migrationFile: "supabase/migrations/20261227213037_mizizi_recording_adaptive_research_v1.sql",
      })).not.toEqual([]);
    });
    it("pins MIZIZI Registry execution to the exact 326-to-327 unlinked replay artifact", () => {
      const migrationFile = "supabase/migrations/20261231091733_mizizi_recording_registry_execution_youtube_policy_v1.sql";
      const migrationSha256 = crypto.createHash("sha256").update(readFileSync(migrationFile)).digest("hex");
      const types = "3dc716c395c5ef0e089d159e9f4e2171f2a2f1d6703cdf6652fbfc8a2fa62a83";
      const proof = {
        proof_mode: RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE,
        migration_file: migrationFile,
        migration_version: "20261231091733",
        migration_sha256: "4b3712e1ae15a83283b6e13216fb09d2177348efd2ed2266aa1a013325378dfa",
        base_main_sha: "b27ec9460a42403fbec2bf21e7469813a215d186",
        replay_candidate_head_sha: "886df853943b8cb735fb9ce577bd7e75e7b9c65e",
        replay_environment: "supabase-local-unlinked",
        hosted_preview_used: false,
        production_mutation: false,
        workflow_name: "MIZIZI Recording Registry Execution Replay",
        workflow_run_id: 52967099991,
        workflow_run_url: "https://github.com/bjuta/wakilisha/actions/runs/52967099991",
        workflow_conclusion: "success",
        workflow_event: "pull_request",
        workflow_artifact_id: 18330950959,
        workflow_artifact_digest: "sha256:ac09a6e1f7329d8496a65574ab57ca282b795cadc078a8ead86d4b7943206db2",
        baseline_migration_count: 326,
        schema_migration_count: 327,
        schema_migration_head: "20261231091733",
        schema_types_sha256: types,
        generated_baseline_types_sha256: types,
        generated_candidate_types_sha256: types,
        verifier_file: "scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql",
        verifier_git_blob_sha: "21cc4efe2b308016cfe36b03e4858d61e188fad3",
        workflow_git_blob_sha: "e6a2cc3be55602a184542f67a4f5e6b3b2062245",
        proof_scope: "full_ledger_registry_execution_and_youtube_lead_contracts",
        supabase_cli_version: "2.121.0",
        baseline_replay: "pass",
        candidate_apply: "pass",
        verifier: "pass",
        cleanup: "pass",
        ci_markers: RECORDING_REGISTRY_EXECUTION_CI_MARKERS,
        verified_at: "2026-12-31T12:48:03Z",
      };
      const args = { proof, migrationFile, migrationSha256: proof.migration_sha256, baseMainSha: proof.base_main_sha };
      expect(migrationSha256).toBe(proof.migration_sha256);
      expect(isDisposableCiReplayProof(proof)).toBe(true);
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      for (const drift of [
        { baseline_migration_count: 325 },
        { schema_migration_count: 328 },
        { replay_candidate_head_sha: "1".repeat(40) },
        { workflow_artifact_digest: "sha256:" + "0".repeat(64) },
        { workflow_git_blob_sha: "0".repeat(40) },
        { generated_candidate_types_sha256: "1".repeat(64) },
        { ci_markers: RECORDING_REGISTRY_EXECUTION_CI_MARKERS.slice(1) },
      ]) {
        expect(validateDisposableCiReplayProof({ ...args, proof: { ...proof, ...drift } })).not.toEqual([]);
      }
      expect(validateDisposableCiReplayProof({
        ...args,
        migrationFile: "supabase/migrations/20261229211303_charts2_mdundo_researcher_origin_upload_v1.sql",
      })).not.toEqual([]);
    });
    it("pins Mdundo researcher-origin upload to the exact 325-to-326 replay", () => {
      const migrationFile = "supabase/migrations/20261229211303_charts2_mdundo_researcher_origin_upload_v1.sql";
      const migrationSha256 = crypto.createHash("sha256").update(readFileSync(migrationFile)).digest("hex");
      const baselineTypes = "7752a3d556183add994238e670c33f9e4e76ac3449e28afc5ce257c1af815329";
      const candidateTypes = "4".repeat(64);
      const proof = {
        proof_mode: MDUndo_RESEARCHER_UPLOAD_MODE,
        migration_file: migrationFile,
        migration_version: "20261229211303",
        migration_sha256: migrationSha256,
        base_main_sha: "b".repeat(40),
        replay_candidate_head_sha: "c".repeat(40),
        replay_environment: "supabase-local-unlinked",
        hosted_preview_used: false,
        production_mutation: false,
        workflow_name: "Charts Mdundo Page Intake Proof",
        workflow_run_id: 123456789,
        workflow_run_url: "https://github.com/bjuta/wakilisha/actions/runs/123456789",
        workflow_conclusion: "success",
        workflow_event: "pull_request",
        workflow_artifact_id: 987654321,
        workflow_artifact_digest: "sha256:" + "d".repeat(64),
        baseline_migration_count: 325,
        schema_migration_count: 326,
        schema_migration_head: "20261229211303",
        generated_baseline_types_sha256: baselineTypes,
        generated_candidate_types_sha256: candidateTypes,
        schema_types_sha256: candidateTypes,
        verifier_file: "scripts/acceptance/verify-charts2-mdundo-page-upload-v1.sql",
        verifier_git_blob_sha: "e".repeat(40),
        workflow_git_blob_sha: "f".repeat(40),
        supabase_cli_version: "2.121.0",
        baseline_replay: "pass",
        candidate_apply: "pass",
        verifier: "pass",
        cleanup: "pass",
        ci_markers: MDUndo_RESEARCHER_UPLOAD_MARKERS,
        verified_at: "2026-12-30T00:00:00.000Z",
      };
      const args = { proof, migrationFile, migrationSha256, baseMainSha: proof.base_main_sha };
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args, proof: { ...proof, baseline_migration_count: 324 },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args, proof: { ...proof, generated_candidate_types_sha256: baselineTypes },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args, proof: { ...proof, ci_markers: MDUndo_RESEARCHER_UPLOAD_MARKERS.slice(1) },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args, migrationFile: "supabase/migrations/20261222103419_charts2_mdundo_page_upload_v1.sql",
      })).not.toEqual([]);
    });
    it("keeps the current Pass 3 Registry behavior marker in the full-ledger replay contract", () => {
      const workflow = readFileSync(
        ".github/workflows/mizizi-recording-registry-execution.yml",
        "utf8",
      );
      const verifier = readFileSync(
        "scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql",
        "utf8",
      );
      const marker = "MIZIZI_PASS3_DISABLED_OPERATIONS_REMAIN_HELD=PASS";
      expect(verifier).toContain(marker);
      expect(workflow).toContain(marker);
      expect(RECORDING_REGISTRY_EXECUTION_CI_MARKERS).toContain(marker);
    });
    it("writes Pass 3 evidence only from the final full-ledger Registry replay after Docker cleanup", () => {
      const workflow = readFileSync(
        ".github/workflows/mizizi-recording-registry-execution.yml",
        "utf8",
      );
      const historical = readFileSync(
        ".github/workflows/mizizi-recording-enrichment.yml",
        "utf8",
      );
      const cleanup = workflow.indexOf("supabase stop --no-backup");
      const proofWrite = workflow.indexOf('"$PROOF_DIR/replay-proof.txt"');
      expect(workflow).toContain("migration_sha256=$MIGRATION_SHA");
      expect(workflow).toContain("WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS");
      expect(cleanup).toBeGreaterThan(-1);
      expect(proofWrite).toBeGreaterThan(cleanup);
      expect(historical).not.toContain("V=scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql");
      expect(historical).not.toContain("pass3-replay.txt");
    });
    it("runs the Pass 3 worker reconciliation test and strict type check in focused CI", () => {
      const workflow = readFileSync(".github/workflows/mizizi-recording-focused.yml", "utf8");
      expect(workflow).toContain("test/registry/mizizi-recording-registry-execution-worker.test.ts");
      expect(workflow).toContain("scripts/registry/agents/mizizi/runtime/run-recording-grant-dispatch-v1.ts");
    });
    it("binds Pass 2 adaptive Recording to the exact paired CI replay and artifact", () => {
      const migrationFile = "supabase/migrations/20261227213037_mizizi_recording_adaptive_research_v1.sql";
      const proof = JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261227213037_mizizi_recording_adaptive_research_v1.sql.json",
        "utf8",
      ));
      const args = {
        proof,
        migrationFile,
        migrationSha256: proof.migration_sha256,
        baseMainSha: proof.base_main_sha,
      };
      expect(isDisposableCiReplayProof(proof)).toBe(true);
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, workflow_artifact_digest: "sha256:" + "0".repeat(64) },
      })).not.toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,
        proof: { ...proof, schema_migration_count: 323 },
      })).not.toEqual([]);
    });
    it("binds Discography local provider/browser acceptance to the exact source and receipt", () => {
      const proof=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261217090239_registry_discography_catalogue_batch_authority_v1.sql.json","utf8"));
      const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      for(const key of Object.keys(proof)){
        const drift={...proof}; delete drift[key];
        expect(validateOfflineOperatorReplayProof({...args,proof:drift}),key).not.toEqual([]);
      }
      for(const drift of [{provider_egress:false},{github_ci_claimed:true},{workflow_run_id:1},
        {production_mutation:true},{hosted_browser_execution:true},{hosted_preview_used:true},
        {hosted_schema_generator_format_parity:"PASS"},{first_catalogue_count:46},
        {operator_reported_markers:[]},{schema_types_sha256:"0".repeat(64)},
        {candidate_file_sha256:{}},{retained_evidence_sha256:{}}])
        expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,baseMainSha:"0".repeat(40)})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,migrationSha256:"0".repeat(64)})).not.toEqual([]);
      expect(validateDiscographyFrozenObjects({mergeBase:proof.base_main_sha,candidate:proof.replay_candidate_head_sha})).toEqual([]);
      expect(validateDiscographyFrozenObjects({mergeBase:proof.base_main_sha,candidate:proof.base_main_sha})).not.toEqual([]);
    });
    it("binds the first-paint replay to exact operator evidence, not hosted equality", () => {
      const proof=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261216142117_wk_public_release_catalogue_first_v1.sql.json","utf8"));
      const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      for(const key of Object.keys(proof)){const drift={...proof};delete drift[key];expect(validateOfflineOperatorReplayProof({...args,proof:drift}),key).not.toEqual([]);}
      for(const drift of [{hosted_schema_generator_format_parity:"PASS"},{github_ci_claimed:true},{workflow_run_id:1},{production_mutation:true},{schema_migration_count:304},{release_patch_sha256:"0".repeat(64)},{schema_types_sha256:"0".repeat(64)}]) expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,migrationSha256:"0".repeat(64)})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,baseMainSha:"0".repeat(40)})).not.toEqual([]);
    });
    it("binds frozen first-paint Git objects independently of patch serialization", () => {
      const proof=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261216142117_wk_public_release_catalogue_first_v1.sql.json","utf8"));
      const mergeBase=proof.base_main_sha, candidate=proof.replay_candidate_head_sha;
      const patch=(abbrev)=>spawnSync("git",["-c","core.abbrev="+abbrev,"diff","--binary",mergeBase,candidate],{maxBuffer:32*1024*1024});
      const short=patch(7), full=patch(40);
      expect(short.status).toBe(0);
      expect(full.status).toBe(0);
      expect(short.stdout.equals(full.stdout)).toBe(false);
      expect(validateFirstPaintFrozenObjects({mergeBase,candidate})).toEqual([]);
      expect(validateFirstPaintFrozenObjects({mergeBase:candidate,candidate})).not.toEqual([]);
      expect(validateFirstPaintFrozenObjects({mergeBase,candidate:mergeBase})).not.toEqual([]);
      expect(validateFirstPaintFrozenObjects({mergeBase,candidate:"0".repeat(40)})).not.toEqual([]);
    });
    it("binds Gen12 to the exact full-schema operator receipt and rejects forged or drifted evidence", () => {
      const proof=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261216115653_wk_public_release_catalogue_v1.sql.json","utf8"));
      const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,migrationSha256:"0".repeat(64)})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,baseMainSha:"0".repeat(40)})).not.toEqual([]);
      for(const key of Object.keys(proof)) {
        const drift={...proof}; delete drift[key];
        expect(validateOfflineOperatorReplayProof({...args,proof:drift}),key).not.toEqual([]);
      }
      for(const drift of [{workflow_run_id:49792539831},{github_ci_claimed:true},{hosted_preview_used:true},
        {hosted_schema_generator_format_parity:"PASS"},{schema_types_sha256:"0".repeat(64)},
        {schema_migration_count:303},{cleanup:"pending"},{operator_reported_markers:[]},
        {replay_candidate_head_sha:"0".repeat(40)},{proof_profile:"other"}])
        expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
    });
    it("binds the Artist #1479 pair to exact local evidence without hosted or partial claims", () => {
      const paths=["docs/engineering/replay-proofs/20261215060817_artist_identity_verification_authority_v1.sql.json", "docs/engineering/replay-proofs/20261215065613_artist_identity_verification_slug_batch_v1.sql.json"];
      const pair=paths.map(p=>JSON.parse(readFileSync(p,"utf8")));
      const changed=pair.map(p=>({status:"A",path:p.migration_file}));
      const proofs=new Map(pair.map(p=>[p.migration_file,p]));
      expect(validateArtist1479OfflinePair(changed,proofs)).toEqual([]);
      const cache="ops/media-processor/__pycache__/worker.cpython-312.pyc";
      const source="ops/media-processor/worker.py";
      const other="ops/media-processor/__pycache__/other.cpython-312.pyc";
      expect(artist1479UnexpectedDrift([cache],true)).toEqual([]);
      expect(artist1479UnexpectedDrift([cache],false)).toEqual([cache]);
      expect(artist1479UnexpectedDrift([source,other,changed[0].path],true)).toEqual([source,other,changed[0].path]);
      expect(artist1479UnexpectedDrift([cache+".sql"],true)).toEqual([cache+".sql"]);
      for(const proof of pair){
        const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
        expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,migrationSha256:"0".repeat(64)})).not.toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,baseMainSha:"0".repeat(40)})).not.toEqual([]);
        for(const drift of [{workflow_run_id:123},{hosted_preview_used:true},{hosted_schema_generator_format_parity:"PASS"},
          {authenticated_full_application_route_claimed:true},{release_candidate_head_sha:"0".repeat(40)},
          {applied_migration_count:301},{operator_reported_markers:[]},{retained_evidence_sha256:{}}])
          expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
      }
      expect(validateArtist1479OfflinePair(changed.slice(1),proofs)).not.toEqual([]);
      expect(validateArtist1479OfflinePair([...changed].reverse(),proofs)).not.toEqual([]);
      expect(validateArtist1479OfflinePair(changed,new Map([[changed[1].path,pair[1]]]))).not.toEqual([]);
    });
    it("binds both reporting migrations to the exact offline replay without accepting a partial pair or hosted claims", () => {
      const paths=["docs/engineering/replay-proofs/20261214173714_admin_reporting_period_aggregation_v1.sql.json","docs/engineering/replay-proofs/20261214183830_admin_reporting_refresh_authority_v1.sql.json"];
      const pair=paths.map(p=>JSON.parse(readFileSync(p,"utf8")));
      const changed=pair.map(p=>({status:"A",path:p.migration_file}));
      const proofs=new Map(pair.map(p=>[p.migration_file,p]));
      expect(validateReporting1471OfflinePair(changed,proofs)).toEqual([]);
      for(const proof of pair){
        const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
        expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,migrationSha256:"0".repeat(64)})).not.toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,workflow_run_id:123}})).not.toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,hosted_schema_generator_format_parity:"PASS"}})).not.toEqual([]);
        expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,operator_reported_markers:proof.operator_reported_markers.slice(0,-1)}})).not.toEqual([]);
      }
      expect(validateReporting1471OfflinePair(changed.slice(1),proofs)).not.toEqual([]);
      expect(validateReporting1471OfflinePair([...changed].reverse(),proofs)).not.toEqual([]);
      expect(validateReporting1471OfflinePair(changed,new Map([[changed[1].path,pair[1]]]))).not.toEqual([]);
      expect(validateReporting1471OfflinePair(changed,new Map([[changed[0].path,{...pair[0],replay_candidate_head_sha:"0".repeat(40)}],[changed[1].path,pair[1]]]))).not.toEqual([]);
    });
    it("requires a real unlinked CI replay and independent Auth/Storage/cleanup markers", () => {
      const proof=JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261104084956_wk100_spotify_offered_export_method_admission.sql.json",
        "utf8"
      ));
      expect(isDisposableCiReplayProof(proof)).toBe(true);
      const args={proof,migrationFile:proof.migration_file,
        migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      expect(validateDisposableCiReplayProof({
        ...args,proof:{...proof,workflow_conclusion:"failure"},
      })).toContain("disposable CI requires successful pull-request workflow evidence");
      expect(validateDisposableCiReplayProof({
        ...args,proof:{...proof,ci_markers:proof.ci_markers.slice(0,-1)},
      })).toContain("disposable CI missing ordered independent replay/auth/storage/cleanup markers");
      expect(validateDisposableCiReplayProof({
        ...args,proof:{...proof,hosted_preview_used:true},
      })).toContain("disposable CI must be unlinked, not hosted or Production");
      expect(validateDisposableCiReplayProof({
        ...args,migrationSha256:"0".repeat(64),
      })).toContain("disposable CI migration digest mismatch");
    });
    it("seals Pass 1 to its exact disposable replay and focused Recording tests", () => {
      const proof=JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261227181456_mizizi_recording_knowledge_resolution_v1.sql.json",
        "utf8",
      ));
      const args={proof,migrationFile:proof.migration_file,
        migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(isDisposableCiReplayProof(proof)).toBe(true);
      expect(proof.proof_mode).toBe(RECORDING_KNOWLEDGE_RESOLUTION_MODE);
      expect(proof.ci_markers).toEqual(RECORDING_KNOWLEDGE_RESOLUTION_CI_MARKERS);
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      for(const drift of [
        {migration_file:"supabase/migrations/20261222124949_mizizi_recording_automatic_enrichment_v1.sql"},
        {migration_sha256:"0".repeat(64)},
        {base_main_sha:"0".repeat(40)},
        {replay_candidate_head_sha:"0".repeat(40)},
        {workflow_run_id:1},
        {baseline_migration_count:321},
        {schema_migration_count:322},
        {schema_migration_head:"20261222124949"},
        {schema_types_sha256:"0".repeat(64)},
        {workflow_git_blob_sha:"0".repeat(40)},
        {verifier_git_blob_sha:"0".repeat(40)},
        {focused_workflow_run_id:1},
        {focused_replay_candidate_head_sha:"0".repeat(40)},
        {focused_workflow_git_blob_sha:"0".repeat(40)},
        {focused_test_count:123},
        {focused_test_git_blob_sha:"0".repeat(40)},
        {ci_markers:proof.ci_markers.slice(0,-1)},
        {focused_workflow_conclusion:"failure"},
      ])
        expect(validateDisposableCiReplayProof({...args,proof:{...proof,...drift}}),JSON.stringify(drift)).not.toEqual([]);
      expect(validateDisposableCiReplayProof({...args,
        migrationFile:"supabase/migrations/20261222124949_mizizi_recording_automatic_enrichment_v1.sql"}))
        .toContain("Recording knowledge resolution requires its exact migration replay proof");
    });
    it("requires migration-specific Terms Auth and SEO schema/SQL evidence without changing historical proof modes", () => {
      // Synthetic unit-test data only, never a replay receipt.
      const charts=JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261208193848_charts_public_disclosure_containment_v1.sql.json","utf8"));
      const migrationFile="supabase/migrations/20261208204026_terms_versioned_acceptance_v1.sql";
      const proof={...charts,proof_mode:TERMS_CI_REPLAY_PROOF_MODE,
        migration_file:migrationFile,schema_migration_head:"20261208204026",
        ci_markers:[...TERMS_CI_MARKERS]};
      const args={proof,migrationFile,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateDisposableCiReplayProof(args)).toEqual([]);
      expect(validateDisposableCiReplayProof({...args,proof:{...proof,ci_markers:charts.ci_markers}})).toContain(
        "disposable CI missing ordered independent replay/auth/storage/cleanup markers");
      expect(validateDisposableCiReplayProof({...args,proof:{...proof,proof_mode:charts.proof_mode}})).toContain(
        "Terms foundation requires its own SQL and Auth CI markers");
      expect(validateDisposableCiReplayProof({...args,migrationFile:charts.migration_file})).toContain(
        "Terms CI evidence is limited to its exact foundation migration");
      expect(validateDisposableCiReplayProof({proof:charts,migrationFile:charts.migration_file,
        migrationSha256:charts.migration_sha256,baseMainSha:charts.base_main_sha})).toEqual([]);
      const seoMigration="supabase/migrations/20261210141458_seo_governed_publication_evidence.sql";
      const seo={...charts,proof_mode:SEO_CI_REPLAY_PROOF_MODE,migration_file:seoMigration,
        schema_migration_head:"20261210141458",schema_migration_count:291,
        ci_markers:[...SEO_CI_MARKERS],
        verifier_file:"scripts/control-plane/verify-seo-governed-publication-evidence.sql",
        operator_behavior_receipt_url:"https://github.com/bjuta/wakilisha/pull/1379#issuecomment-7598383331",
        generated_baseline_types_sha256:"1".repeat(64),generated_candidate_types_sha256:"2".repeat(64)};
      const seoArgs={proof:seo,migrationFile:seoMigration,migrationSha256:seo.migration_sha256,baseMainSha:seo.base_main_sha};
      expect(validateDisposableCiReplayProof(seoArgs)).toEqual([]);
      expect(validateDisposableCiReplayProof({...seoArgs,proof:{...seo,ci_markers:charts.ci_markers}})).toContain(
        "disposable CI missing ordered independent replay/auth/storage/cleanup markers");
      expect(validateDisposableCiReplayProof({...seoArgs,proof:{...seo,proof_mode:charts.proof_mode}})).toContain(
        "SEO publication evidence requires its own SQL and schema delta CI markers");
      expect(validateDisposableCiReplayProof({...seoArgs,migrationFile:charts.migration_file})).toContain(
        "SEO CI evidence is limited to its exact migration");
      expect(validateDisposableCiReplayProof({...seoArgs,proof:{...seo,generated_candidate_types_sha256:seo.generated_baseline_types_sha256}})).toContain(
        "SEO CI schema delta or separately identified operator behavior receipt missing");
      expect(validateDisposableCiReplayProof({...seoArgs,proof:{...seo,operator_behavior_receipt_url:""}})).toContain(
        "SEO CI schema delta or separately identified operator behavior receipt missing");
      // Synthetic proof data only, not an accepted receipt.
      const registryMigration="supabase/migrations/20261211142702_reviewed_distinct_recording_slug_planner.sql";
      const registry={...charts,proof_mode:REGISTRY_CI_REPLAY_PROOF_MODE,
        migration_file:registryMigration,migration_sha256:"f0f5702f1b351a4499ce45a30c7a93f36ec184dcb5daa319afb34da5800e6f13",
        schema_migration_head:"20261211142702",schema_migration_count:292,
        ci_markers:[...REGISTRY_CI_MARKERS],verifier_file:"scripts/control-plane/verify-public-music-identity-track-review-decision-authority-v1.sql",
        verifier_sha256:"8ae7570501ff716c566996a2baf9ef814234fe1a5e7b77ac2ec9642064ef253c",behavior_fixture_file:"scripts/acceptance/reviewed-distinct-recording-disposable.sql",behavior_fixture_sha256:"41f66e643f887d43e9075ef04d09c4c108264d04506e521593707b34c974a5c6",
        generated_baseline_types_sha256:"3".repeat(64),generated_candidate_types_sha256:"3".repeat(64)};
      const registryArgs={proof:registry,migrationFile:registryMigration,migrationSha256:registry.migration_sha256,baseMainSha:registry.base_main_sha};
      expect(validateDisposableCiReplayProof(registryArgs)).toEqual([]);
      expect(validateDisposableCiReplayProof({...registryArgs,proof:{...registry,proof_mode:charts.proof_mode}})).toContain("Reviewed distinct Registry migration requires its own lifecycle CI markers");
      expect(validateDisposableCiReplayProof({...registryArgs,proof:{...registry,ci_markers:charts.ci_markers}})).toContain("disposable CI missing ordered independent replay/auth/storage/cleanup markers");
      for(const drift of [{verifier_sha256:"0".repeat(64)},{behavior_fixture_sha256:"0".repeat(64)},{generated_candidate_types_sha256:"4".repeat(64)}])
        expect(validateDisposableCiReplayProof({...registryArgs,proof:{...registry,...drift}})).toContain("Registry CI exact verifier, fixture or unchanged schema evidence missing");
      // Synthetic unit-test data: the actual receipt is recorded only after CI succeeds.
      const recordingMigration="supabase/migrations/20261217214923_mizizi_recording_research_evidence_v1.sql";
      const recording={...charts,proof_mode:RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE,
        migration_file:recordingMigration,schema_migration_head:"20261217214923",
        baseline_migration_count:306,schema_migration_count:307,
        workflow_name:"MIZIZI Recording Research Focused Checks",
        ci_markers:[...RECORDING_RESEARCH_CI_MARKERS],
        verifier_file:"scripts/acceptance/mizizi-recording-evidence-disposable-ci.sql",
        verifier_git_blob_sha:"a".repeat(40),workflow_git_blob_sha:"b".repeat(40),
        generated_baseline_types_sha256:"c".repeat(64),generated_candidate_types_sha256:"c".repeat(64)};
      const recordingArgs={proof:recording,migrationFile:recordingMigration,migrationSha256:recording.migration_sha256,baseMainSha:recording.base_main_sha};
      expect(validateDisposableCiReplayProof(recordingArgs)).toEqual([]);
      for(const drift of [{proof_mode:charts.proof_mode},{baseline_migration_count:305},
          {schema_migration_count:306},{ci_markers:charts.ci_markers},{verifier_git_blob_sha:"invalid"},
          {generated_candidate_types_sha256:"d".repeat(64)},{workflow_name:charts.workflow_name}])
        expect(validateDisposableCiReplayProof({...recordingArgs,proof:{...recording,...drift}})).not.toEqual([]);
    });
    it("binds both Recording engine migrations to the same exact 307 to 309 replay", () => {
      const prior=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261217214923_mizizi_recording_research_evidence_v1.sql.json","utf8"));
      const files=[
        ["20261218095332_mizizi_recording_research_engine_v1.sql","0d3ae708fee92815e4c2ca7071be2462da890013deb8d5b3c705b80df094293a"],
        ["20261218132208_mizizi_recording_policy_job_admission_v1.sql","f6484823649eadb13e400ae7c7168cdbc98e5ee07481d5f13c74fe344488967d"],
      ];
      // Synthetic test data, never a CI receipt.
      const candidate="fc47df9fd0d04bb98fc9e0149f7270de019cd79085ae9d738be7620b11c78ab5";
      const pair=files.map(([file,digest])=>({...prior,
        proof_mode:RECORDING_ENGINE_CI_REPLAY_PROOF_MODE,
        migration_file:"supabase/migrations/"+file,migration_sha256:digest,migration_version:file.slice(0,14),
        baseline_migration_count:307,schema_migration_count:309,schema_migration_head:"20261218132208",
        generated_candidate_types_sha256:candidate,schema_types_sha256:candidate,
        ci_markers:[...RECORDING_ENGINE_CI_MARKERS],
      }));
      const entries=pair.map(proof=>({path:proof.migration_file,status:"A"}));
      const map=new Map(pair.map(proof=>[proof.migration_file,proof]));
      expect(validateRecordingEnginePair(entries,map)).toEqual([]);
      expect(validateRecordingEnginePair(entries.slice(0,1),map)).not.toEqual([]);
      expect(validateRecordingEnginePair([{...entries[0],status:"M"},entries[1]],map)).not.toEqual([]);
      expect(validateRecordingEnginePair([...entries,{path:"supabase/migrations/20261218140000_other.sql",status:"A"}],map)).not.toEqual([]);
      expect(validateRecordingEnginePair(entries,new Map([[entries[0].path,pair[0]],[entries[1].path,{...pair[1],workflow_run_id:99}]]))).not.toEqual([]);
      for (const proof of pair) {
        const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
        expect(validateDisposableCiReplayProof(args)).toEqual([]);
        for (const drift of [{schema_migration_head:"20261218095332"},{schema_migration_count:308},
          {proof_mode:RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE},{schema_types_sha256:prior.schema_types_sha256},
          {generated_baseline_types_sha256:candidate},{ci_markers:prior.ci_markers},
          {migration_version:"20261217214923"},{migration_sha256:"0".repeat(64)},{workflow_git_blob_sha:"invalid"}])
          expect(validateDisposableCiReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
      }
      // Admin uses the same focused workflow, but a distinct 309 -> 310 proof.
      const adminMigration="supabase/migrations/20261219122406_mizizi_recording_admin_dispatch_v1.sql";
      const adminTypes="cabe03a53b5d85d0ba43285d1c1b326b821d976ed2497a1db970c5367c3a90e6";
      const admin={...pair[1],proof_mode:RECORDING_ADMIN_CI_REPLAY_PROOF_MODE,
        migration_file:adminMigration,migration_version:"20261219122406",
        migration_sha256:"2e2845899e699fcd70ccc483523d3da3a751d8175cc1d13f433b750699b62edc",
        baseline_migration_count:309,schema_migration_count:310,schema_migration_head:"20261219122406",
        generated_baseline_types_sha256:candidate,generated_candidate_types_sha256:adminTypes,
        schema_types_sha256:adminTypes,ci_markers:[...RECORDING_ADMIN_CI_MARKERS]};
      const adminArgs={proof:admin,migrationFile:adminMigration,migrationSha256:admin.migration_sha256,baseMainSha:admin.base_main_sha};
      expect(isDisposableCiReplayProof(admin)).toBe(true);
      expect(validateDisposableCiReplayProof(adminArgs)).toEqual([]);
      for(const drift of [{proof_mode:RECORDING_ENGINE_CI_REPLAY_PROOF_MODE},
        {workflow_event:"workflow_dispatch"},{baseline_migration_count:307},{schema_migration_count:309},
        {schema_types_sha256:candidate},{generated_baseline_types_sha256:adminTypes},
        {migration_version:"20261218132208"},{workflow_git_blob_sha:"invalid"},
        {ci_markers:admin.ci_markers.map(marker=>marker.replace("NO_PUBLISHED_FIXTURE","PASS"))},
        {ci_markers:admin.ci_markers.map(marker=>marker.replace("ADMIN_GENERATED_TYPES_MATCH","ADMIN_TYPES_CAPTURE_ONLY"))}])
        expect(validateDisposableCiReplayProof({...adminArgs,proof:{...admin,...drift}})).not.toEqual([]);
      expect(validateDisposableCiReplayProof({...adminArgs,migrationFile:pair[0].migration_file})).not.toEqual([]);
    });
    it("requires exact paired SEO replay evidence without claiming an intermediate CI ledger", () => {
      const files=["docs/engineering/replay-proofs/20261212060230_seo_governed_public_rows_v1.sql.json","docs/engineering/replay-proofs/20261212064201_seo_chart_read_transport_v1.sql.json"];
      const pair=files.map(file=>JSON.parse(readFileSync(file,"utf8")));
      const entries=pair.map(proof=>({path:proof.migration_file,status:"A"}));
      const map=new Map(pair.map(proof=>[proof.migration_file,proof]));
      expect(validateSeoPublicRowsPair(entries,map)).toEqual([]);
      const thirdPath="supabase/migrations/20261213052147_seo_managed_statement_snapshot_v1.sql";
      const third={...pair[1],proof_mode:SEO_STATEMENT_CI_REPLAY_PROOF_MODE,migration_file:thirdPath,migration_version:"20261213052147",migration_sha256:"dec76f15f04df3acebe4aeb01c090c7273707f0696f143ff3a3bbfeea99db851",schema_migration_count:295,schema_migration_head:"20261213052147",baseline_migration_count:294,ci_markers:SEO_STATEMENT_CI_MARKERS,generated_schema_delta:{added:0,removed:0,changed:0},generated_baseline_types_sha256:"1".repeat(64),generated_candidate_types_sha256:"1".repeat(64),local_roles_git_blob_sha:"1".repeat(40),statement_fixture_git_blob_sha:"2".repeat(40),statement_driver_git_blob_sha:"3".repeat(40)};
      const thirdEntry={path:thirdPath,status:"A"};
      const withThird=new Map([...map,[thirdPath,third]]);
      expect(validateSeoPublicRowsPair([...entries,thirdEntry],withThird)).toEqual([]);
      expect(validateSeoPublicRowsPair([...entries,thirdEntry],map)).not.toEqual([]);
      const thirdArgs={proof:third,migrationFile:thirdPath,migrationSha256:third.migration_sha256,baseMainSha:third.base_main_sha};
      expect(validateDisposableCiReplayProof(thirdArgs)).toEqual([]);
      for(const drift of [{schema_migration_count:294},{generated_candidate_types_sha256:"2".repeat(64)},{ci_markers:SEO_PUBLIC_ROWS_CI_MARKERS},{statement_driver_git_blob_sha:"invalid"}])
        expect(validateDisposableCiReplayProof({...thirdArgs,proof:{...third,...drift}})).not.toEqual([]);
      expect(validateSeoPublicRowsPair(entries.slice(0,1),map)).not.toEqual([]);
      expect(validateSeoPublicRowsPair(entries,new Map([[entries[0].path,pair[0]]]))).not.toEqual([]);
      expect(validateSeoPublicRowsPair(entries,new Map([[entries[0].path,pair[0]],
        [entries[1].path,{...pair[1],workflow_run_id:1}]]))).not.toEqual([]);
      for (const proof of pair) {
        const args={proof,migrationFile:proof.migration_file,
          migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
        expect(proof.proof_mode).toBe(SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE);
        expect(validateDisposableCiReplayProof(args)).toEqual([]);
        for(const drift of [{schema_migration_count:293},{schema_migration_head:"20261212060230"},
            {workflow_run_id:1},{schema_artifact_digest:"sha256:"+"0".repeat(64)},
            {verifier_git_blob_sha:"0".repeat(40)},{ci_markers:proof.ci_markers.slice(1)},
            {proof_mode:SEO_CI_REPLAY_PROOF_MODE},{migration_sha256:"0".repeat(64)}])
          expect(validateDisposableCiReplayProof({...args,proof:{...proof,...drift}})).not.toEqual([]);
      }
    });
    it("seals the exact owner-reported local replay without impersonating GitHub Actions", () => {
      const proof=JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261105131250_wk100_collect_now_authorized_v1.sql.json",
        "utf8"
      ));
      expect(isOfflineOperatorReplayProof(proof)).toBe(true);
      expect(OFFLINE_REQUIRED_MARKERS).toHaveLength(17);
      const args={proof,migrationFile:proof.migration_file,
        migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      expect(validateOfflineOperatorReplayProof({
        ...args,proof:{...proof,operator_reported_markers:proof.operator_reported_markers.slice(1)},
      })).toContain("offline required operator markers missing or reordered");
      expect(validateOfflineOperatorReplayProof({
        ...args,proof:{...proof,github_ci_claimed:true,workflow_run_id:1234},
      })).toContain("offline proof must never claim GitHub CI");
      expect(validateOfflineOperatorReplayProof({
        ...args,proof:{...proof,hosted_preview_used:true},
      })).toContain("offline isolation or no-egress assertion invalid");
      expect(validateOfflineOperatorReplayProof({
        ...args,proof:{...proof,runner_sha256:"not-a-sha"},
      })).toContain("offline runner artifact identity mismatch");
      expect(validateOfflineOperatorReplayProof({
        ...args,migrationSha256:"0".repeat(64),
      })).toContain("offline migration digest mismatch");
    });
    it("binds the exact #1377 operator proof without relaxing historical offline evidence", () => {
      const proof=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261213105546_registry_seo_route_continuity_repair_v1.sql.json","utf8"));
      const args={proof,migrationFile:proof.migration_file,migrationSha256:proof.migration_sha256,baseMainSha:proof.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      for(const tamper of [
        {proof_profile:"other"},{migration_sha256:"0".repeat(64)}, {github_ci_claimed:true},
        {authenticated_transport:"genuine-hosted-jwt"},{operator_reported_markers:proof.operator_reported_markers.slice(1)},
        {schema_migration_count:295},{verified_operation_count:8},{route_count:5},{acceptance_files_sha256:{}},
      ])expect(validateOfflineOperatorReplayProof({...args,proof:{...proof,...tamper}})).not.toEqual([]);
      expect(validateOfflineOperatorReplayProof({...args,migrationFile:"supabase/migrations/20261213105547_other.sql"})).not.toEqual([]);
    });
    it("selects newest CI replay authority while preserving prior offline evidence", () => {
      const author=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261213200415_seo_snapshot_article_author_paths_v1.sql.json","utf8"));
      const args={proof:author,migrationFile:author.migration_file,migrationSha256:author.migration_sha256,baseMainSha:author.base_main_sha};
      expect(validateOfflineOperatorReplayProof(args)).toEqual([]);
      for(const drift of [{proof_profile:"other"},{replay_candidate_head_sha:"0".repeat(40)},{runner_sha256:"0".repeat(64)},{schema_migration_count:296},{github_ci_claimed:true},{workflow_run_id:1},{generated_public_editorial_schema_unchanged:false},{operator_reported_markers:author.operator_reported_markers.slice(1)}])
        expect(validateOfflineOperatorReplayProof({...args,proof:{...author,...drift}})).not.toEqual([]);
      const charts=JSON.parse(readFileSync("docs/engineering/replay-proofs/20261214091404_charts2_qualified_source_depth_v1.sql.json","utf8"));
      const chartsArgs={proof:charts,migrationFile:charts.migration_file,migrationSha256:charts.migration_sha256,baseMainSha:charts.base_main_sha};
      expect(validateOfflineOperatorReplayProof(chartsArgs)).toEqual([]);
      for(const drift of [
        {proof_profile:"other"},{replay_candidate_head_sha:"0".repeat(40)},
        {migration_sha256:"0".repeat(64)},{schema_migration_count:297},
        {github_ci_claimed:true},{workflow_run_id:1},{hosted_preview_used:true},
        {hosted_browser_execution:true},{generated_candidate_types_sha256:"0".repeat(64)},
        {acceptance_file_git_blobs:{}},{local_acceptance_seal_sha256:"0".repeat(64)},
        {operator_reported_markers:charts.operator_reported_markers.slice(1)},
      ]) expect(validateOfflineOperatorReplayProof({...chartsArgs,proof:{...charts,...drift}})).not.toEqual([]);
      const entries=[{path:"245.sql"},{path:"246.sql"}];
      const offline={proof_mode:"offline_operator_clean_replay_v1"};
      const ci={proof_mode:"disposable_ci_clean_replay_v1"};
      expect(newestReplayEvidenceMode(entries,new Map([
        ["245.sql",offline],["246.sql",ci],
      ]))).toBe("disposable_ci");
      expect(newestReplayEvidenceMode(entries,new Map([
        ["245.sql",ci],["246.sql",offline],
      ]))).toBe("offline_operator");
      expect(newestReplayEvidenceMode(entries,new Map([
        ["245.sql",offline],["246.sql",{}],
      ]))).toBeNull();
    });
    it("validates a historical offline seal without assuming current baseline is 245", () => {
      const current=JSON.parse(readFileSync(
        "docs/engineering/live-schema-baseline.json","utf8"
      ));
      const proof=JSON.parse(readFileSync(
        "docs/engineering/replay-proofs/20261105131250_wk100_collect_now_authorized_v1.sql.json","utf8"
      ));
      const baseline={...current,
        migrationCount:proof.schema_migration_count,
        latestMigration:proof.migration_file.split("/").at(-1),
        schemaSeal:{
          mode:"offline_operator",sourceProjectRef:"unlinked-local-operator",
          migrationHead:proof.schema_migration_head,
          baseMainSha:proof.base_main_sha,
          replayCandidateHeadSha:proof.replay_candidate_head_sha,
          operatorReceiptUrl:proof.operator_receipt_url,
        },
      };
      const args={baseline,actualTypesSha256:baseline.typesSha256,
        expectedProjectRef:"pgzizndxdyhqmtyywjmt",
        migrationCount:proof.schema_migration_count,
        latestMigration:baseline.latestMigration};
      expect(validateRepositorySchemaSnapshot(args)).toEqual([]);
      expect(validateRepositorySchemaSnapshot({
        ...args,baseline:{...baseline,schemaSeal:{...baseline.schemaSeal,workflowRunId:1234}},
      })).toContain("offline operator seal requires local source, tested commit and owner evidence without CI claim");
      expect(validateRepositorySchemaSnapshot({
        ...args,baseline:{...baseline,schemaSeal:{...baseline.schemaSeal,operatorReceiptUrl:""}},
      })).toContain("offline operator seal requires local source, tested commit and owner evidence without CI claim");
      expect(validatePendingSchemaState({pendingCount:1,sealMode:"offline_operator"})).toEqual([]);
      expect(validatePendingSchemaState({pendingCount:1,sealMode:"disposable_ci"})).toEqual([]);
    });
    it(
      "allows ordinary replay-safe schema authority",
      () => {
        expect(
          analyzeMigrationText(`
            begin;
            create table if not exists audio.shows (
              id uuid primary key,
              title text not null
            );
            commit;
          `),
        ).toEqual([]);
      },
    );

    it(
      "would have blocked the August 19 Article replay trap",
      () => {
        expect(
          analyzeMigrationText(`
            raise exception
              'STOP: pgcrypto is required for the locked Article manifest digest';
            raise exception
              'STOP: reviewed Beautah Person Follow boundary changed';
          `),
        ).toEqual(
          expect.arrayContaining([
            "reviewed production boundary",
            "manifest digest lock",
          ]),
        );
      },
    );

    it(
      "does not misclassify ordinary reviewed runtime boundary prose as production reconciliation",
      () => {
        expect(
          analyzeMigrationText(`
            raise exception
              'Duplicate finalization found a current-pointer surface outside the reviewed Community-thread boundary.';
          `),
        ).toEqual([]);

        expect(
          analyzeMigrationText(`
            raise exception
              'STOP: reviewed Production boundary is exactly 8 Release identities';
          `),
        ).toContain(
          "reviewed production boundary",
        );
      },
    );

    it(
      "does not classify reviewed source-method documentation as a production replay lock",
      () => {
        expect(
          analyzeMigrationText(`
            comment on table platform_private.wk100_source_method_decisions_v1 is
              'Immutable independently reviewed source-method decisions. A decision is not a collector manifest.';
          `),
        ).toEqual([]);

        expect(
          analyzeMigrationText(`
            raise exception 'STOP: reviewed Production manifest revision mismatched';
          `),
        ).toContain(
          "reviewed production boundary",
        );
      },
    );

    it(
      "would have blocked the August 19 Organization backfill trap",
      () => {
        expect(
          analyzeMigrationText(`
            do $lock_and_backfill_staff_articles$
            begin
              -- production-only institutional Article attribution reconciliation
              null;
            end;
            $lock_and_backfill_staff_articles$;
          `),
        ).toEqual(
          expect.arrayContaining([
            "production-only reconciliation",
            "lock-and-backfill block",
          ]),
        );
      },
    );

    it(
      "does not grant clean baseline replay from a linked migration ledger alone",
      () => {
        const recorder = readFileSync(
          "scripts/control-plane/record-migration-replay-proof.mjs",
          "utf8",
        );
        expect(recorder).toMatch(
          /baseline_replay:\s*"pending"/,
        );
        expect(recorder).not.toMatch(
          /baseline_replay:\s*"pass"/,
        );
      },
    );

    it(
      "rejects a preview replay proof whose candidate bytes or base changed",
      () => {
        const proof = {
          migration_file:
            "supabase/migrations/20260820105540_audio.sql",
          migration_sha256:
            "a".repeat(64),
          base_main_sha:
            "b".repeat(40),
          preview_project_ref:
            "abcdefghijklmnopqrst",
          preview_branch_id:
            "11111111-1111-1111-1111-111111111111",
          preview_migration_head:
            "20260820105540",
          baseline_replay:
            "pass",
          candidate_apply:
            "pass",
          verifier:
            "pass",
          verifier_file:
            "package.json",
          schema_types_sha256:
            "e".repeat(64),
          schema_migration_count:
            31,
          schema_migration_head:
            "20260820105540",
          verified_at:
            "2026-08-20T11:00:00.000Z",
        };

        expect(
          validateReplayProof({
            proof,
            migrationFile:
              proof.migration_file,
            migrationSha256:
              "c".repeat(64),
            baseMainSha:
              "d".repeat(40),
          }),
        ).toEqual(
          expect.arrayContaining([
            "migration_sha256 does not match the candidate bytes",
            `base_main_sha must equal merge base ${"d".repeat(40)}`,
          ]),
        );
      },
    );

    it(
      "rejects preview replay proofs that omit the candidate schema snapshot",
      () => {
        const proof = {
          migration_file:
            "supabase/migrations/20260820105540_audio.sql",
          migration_sha256:
            "a".repeat(64),
          base_main_sha:
            "b".repeat(40),
          preview_project_ref:
            "abcdefghijklmnopqrst",
          preview_branch_id:
            "11111111-1111-1111-1111-111111111111",
          preview_migration_head:
            "20260820105540",
          baseline_replay:
            "pass",
          candidate_apply:
            "pass",
          verifier:
            "pass",
          verifier_file:
            "package.json",
          verified_at:
            "2026-08-20T11:00:00.000Z",
        };

        expect(
          validateReplayProof({
            proof,
            migrationFile:
              proof.migration_file,
            migrationSha256:
              proof.migration_sha256,
            baseMainSha:
              proof.base_main_sha,
          }),
        ).toEqual(
          expect.arrayContaining([
            "schema_types_sha256 must be a SHA-256 digest",
            "schema_migration_count must be a positive integer",
            "schema_migration_head must be a 14-digit migration version",
          ]),
        );
      },
    );

    it(
      "accepts a schema-neutral historical clean-replay receipt without pretending it was a Preview apply",
      () => {
        const proof = {
          proof_mode:
            "historical_clean_replay",
          migration_file:
            "supabase/migrations/20260905090000_acl.sql",
          migration_git_blob_sha:
            "a".repeat(40),
          base_main_sha:
            "b".repeat(40),
          candidate_migration_version:
            "20260905090000",
          baseline_replay:
            "pass",
          candidate_apply:
            "pass",
          verifier:
            "pass",
          verifier_file:
            "package.json",
          schema_types_sha256:
            "c".repeat(64),
          schema_migration_count:
            123,
          schema_migration_head:
            "20260914193300",
          replay_candidate_head_sha:
            "d".repeat(40),
          replay_environment:
            "supabase-local",
          supabase_cli_version:
            "2.107.0",
          replay_marker:
            "WK_NATIVE_PREVIEW_ACL_CLEAN_REPLAY_PASS",
          predecessor_migration_count:
            89,
          predecessor_blob_manifest_sha256:
            "e".repeat(64),
          verified_at:
            "2026-09-15T07:49:32.000Z",
        };

        expect(
          validateHistoricalCleanReplayProof({
            proof,
            migrationFile:
              proof.migration_file,
            baseMainSha:
              proof.base_main_sha,
          }),
        ).toEqual([]);
      },
    );

    it(
      "keeps historical clean replay receipts tightly bound to local replay evidence",
      () => {
        const proof = {
          proof_mode:
            "historical_clean_replay",
          migration_file:
            "supabase/migrations/20260905090000_acl.sql",
          migration_git_blob_sha:
            "a".repeat(40),
          base_main_sha:
            "b".repeat(40),
          candidate_migration_version:
            "20260905090000",
          baseline_replay:
            "pass",
          candidate_apply:
            "pass",
          verifier:
            "pass",
          verifier_file:
            "package.json",
          schema_types_sha256:
            "c".repeat(64),
          schema_migration_count:
            123,
          schema_migration_head:
            "20260914193300",
          replay_candidate_head_sha:
            "d".repeat(40),
          replay_environment:
            "preview",
          supabase_cli_version:
            "not-a-version",
          replay_marker:
            "pass",
          predecessor_migration_count:
            0,
          predecessor_blob_manifest_sha256:
            "bad",
          verified_at:
            "2026-09-15T07:49:32.000Z",
        };

        expect(
          validateHistoricalCleanReplayProof({
            proof,
            migrationFile:
              proof.migration_file,
            baseMainSha:
              proof.base_main_sha,
          }),
        ).toEqual(
          expect.arrayContaining([
            "replay_environment must be supabase-local",
            "supabase_cli_version must be semantic",
            "replay_marker must be canonical",
            "predecessor_migration_count must be a positive integer",
            "predecessor_blob_manifest_sha256 must be a SHA-256 digest",
          ]),
        );
      },
    );

    it(
      "would have blocked the Phase 6A M1 missing generated-types snapshot before merge",
      () => {
        const baseline = {
          projectRef:
            "pgzizndxdyhqmtyywjmt",
          schema:
            "public,editorial",
          generatedAt:
            "2026-08-20T12:00:00Z",
          typesSha256:
            "a".repeat(64),
          authoritativeMigrationDirectory:
            "supabase/migrations",
          migrationCount:
            30,
          latestMigration:
            "20260820105540_phase_6a_m1_audio_identity_working_versions.sql",
          schemaSeal: {
            mode:
              "preview",
            sourceProjectRef:
              "abcdefghijklmnopqrst",
            migrationHead:
              "20260820105540",
            baseMainSha:
              "b".repeat(40),
            previewBranchId:
              "11111111-1111-1111-1111-111111111111",
          },
        };

        expect(
          validateRepositorySchemaSnapshot({
            baseline,
            actualTypesSha256:
              "c".repeat(64),
            expectedProjectRef:
              "pgzizndxdyhqmtyywjmt",
            migrationCount:
              30,
            latestMigration:
              baseline.latestMigration,
          }),
        ).toContain(
          "typesSha256 does not match src/types/database.types.ts",
        );
      },
    );

    it(
      "requires preview-sealed repository types while production has pending migrations",
      () => {
        expect(
          validatePendingSchemaState({
            pendingCount:
              1,
            sealMode:
              "production",
          }),
        ).toContain(
          "pending repository migrations require a preview-sealed schema snapshot",
        );

        expect(
          validatePendingSchemaState({
            pendingCount:
              1,
            sealMode:
              "preview",
          }),
        ).toEqual([]);
      },
    );

    it(
      "keeps heavyweight CI off draft PR runners and requires ready-to-review validation",
      () => {
        const critical = readFileSync(
          ".github/workflows/critical-control-plane.yml",
          "utf8",
        );
        const mizizi = readFileSync(
          ".github/workflows/mizizi-slice1-disposable-postgres.yml",
          "utf8",
        );

        for (const workflow of [critical, mizizi]) {
          expect(workflow).toContain(
            "types: [opened, reopened, synchronize, converted_to_draft, ready_for_review]",
          );
          expect(workflow).toContain(
            "github.event.pull_request.draft == false",
          );
        }

        const nonDraftOrMain =
          "if: ${{ github.event_name != 'pull_request' || github.event.pull_request.draft == false }}";
        expect(critical.split(nonDraftOrMain)).toHaveLength(3);
        expect(critical).toContain(
          "if: ${{ always() && (github.event_name != 'pull_request' || github.event.pull_request.draft == false) }}",
        );
        expect(critical).toContain("  push:\n    branches:\n      - main");
        expect(critical).toContain(
          'test "$CORE_RESULT" = "success"',
        );
        expect(critical).toContain(
          'test "$BROWSER_RESULT" = "success"',
        );
        expect(mizizi).toContain(
          "if: ${{ github.event.pull_request.draft == false }}",
        );
        expect(mizizi.split(
          "if: ${{ github.event.pull_request.draft == false }}",
        )).toHaveLength(3);
        expect(mizizi).toContain(
          "  disposable-operator-jwt:\n    name: disposable-operator-jwt\n    if: ${{ github.event.pull_request.draft == false }}",
        );
      },
    );

    it(
      "keeps Production migration promotion single-dispatch, serialized, and exact-main bound",
      () => {
        const workflow =
          readFileSync(
            ".github/workflows/repository-migration-production-promotion.yml",
            "utf8",
          );

        expect(
          workflow,
        ).toContain(
          "workflow_dispatch:",
        );
        expect(
          workflow,
        ).not.toContain(
          "pull_request:",
        );
        expect(
          workflow,
        ).not.toMatch(
          /^\s*push:\s*$/m,
        );
        expect(
          workflow,
        ).toContain(
          "group: repository-migration-production-promotion",
        );
        expect(
          workflow,
        ).toContain(
          "cancel-in-progress: false",
        );
        expect(
          workflow,
        ).toContain(
          "expected_main_sha:",
        );
        expect(
          workflow,
        ).toContain(
          "expected_pending:",
        );
        expect(
          workflow,
        ).toContain(
          "if: github.ref == 'refs/heads/main'",
        );
        expect(
          workflow,
        ).toContain(
          'test "$(git rev-parse HEAD)" = "$EXPECTED_MAIN_SHA"',
        );
        expect(
          workflow,
        ).toContain(
          'test "$GITHUB_SHA" = "$EXPECTED_MAIN_SHA"',
        );
        expect(
          workflow,
        ).toContain(
          "REPOSITORY_MIGRATION_EXACT_PENDING_SET=PASS",
        );
        expect(
          workflow,
        ).toContain(
          "bash scripts/control-plane/promote-repository-migrations.sh",
        );
        expect(
          workflow,
        ).toContain(
          "REPOSITORY_MIGRATION_PRODUCTION_PROMOTION=PASS",
        );
        expect(
          workflow,
        ).not.toContain(
          "apply_migration",
        );
      },
    );

    it(
      "rejects a retired active-migration receipt whose bytes differ from the deleted migration",
      () => {
        expect(
          validateRetiredMigrationReceipt({
            originalText:
              "begin;\nselect 1;\ncommit;\n",
            retiredText:
              "begin;\nselect 2;\ncommit;\n",
            retiredPath:
              "docs/engineering/replay-baseline/retired-active-migrations/example.sql",
          }),
        ).toEqual([
          "docs/engineering/replay-baseline/retired-active-migrations/example.sql: retired receipt bytes do not match deleted active migration",
        ]);

        expect(
          validateRetiredMigrationReceipt({
            originalText:
              "begin;\nselect 1;\ncommit;\n",
            retiredText:
              "begin;\nselect 1;\ncommit;\n",
            retiredPath:
              "docs/engineering/replay-baseline/retired-active-migrations/example.sql",
          }),
        ).toEqual([]);
      },
    );

    it("restricts RNB18 staged replay to its exact 237-to-236 version identity", () => {
      const proof = {
        proof_mode:RNB18_STAGED_MODE,
        migration_file:"supabase/migrations/"+RNB18_STAGE1,
        migration_sha256:"705c19ddd540705942900ce0ca47da1a6b65fb548a30e553a7eac05dd73bdb9c",
        base_main_sha:RNB18_BASE,
        stage1_migration_count:237,
        stage1_migration_head:"20261101210335",
        original_historical_migration_file:"supabase/migrations/20261030062819_retire_18_kenya_rnb_editions.sql",
        original_historical_git_blob_sha:"b3c2b412ea8bb594d22f61858fb40c5c4a6553f5",
        paired_replay_commit_sha:"905455ba985b25814a6ad45b9b92229510a2abe4",
        paired_replay_proof_blob_sha:"95a897fa628cf5ca702fcbcc03ddf4bceb9f04c3",
        paired_replay_migration_count:236,
        paired_replay_migration_head:"20261101210335",
        paired_preview_project_ref:"uummbxewahdozsjkubez",
        paired_preview_branch_id:"c00bfe1e-fcc8-4a10-86b3-c2af1d249776",
        schema_types_sha256:"eed74587624364062f6d4cee1d2b0a16d530aa86865d2493476994061e8a9cf6",
        verifier_file:"scripts/control-plane/verify-rnb18-stage1-replay-authority.sql",
        stage1_clean_replay:"not_claimed",
        paired_stage2_hosted_replay:"pass",
        verified_at:"2026-11-01T22:21:19.798Z"
      };
      const args={proof,migrationFile:proof.migration_file,
        migrationSha256:proof.migration_sha256,baseMainSha:RNB18_BASE};
      expect(validateRnb18StagedFields(args)).toEqual([]);
      expect(validateRnb18StagedFields({...args,proof:{...proof,baseline_replay:"pass"}}))
        .toContain("Stage 1 must not claim a 237-file clean replay");
      expect(validateRnb18StagedFields({...args,proof:{...proof,paired_replay_migration_count:237}}))
        .toContain("paired_replay_migration_count must equal the sealed RNB18 stage authority");
      expect(validateRnb18StagedFields({...args,proof:{...proof,original_historical_git_blob_sha:"0".repeat(40)}}))
        .toContain("original_historical_git_blob_sha must equal the sealed RNB18 stage authority");
    });
    it("rejects changed RNB18 staged schema seal or unrelated migration use", () => {
      const base = {
        projectRef:"pgzizndxdyhqmtyywjmt",schema:"public,editorial",
        generatedAt:"2026-11-01T22:21:19Z",
        typesSha256:"eed74587624364062f6d4cee1d2b0a16d530aa86865d2493476994061e8a9cf6",
        authoritativeMigrationDirectory:"supabase/migrations",
        migrationCount:237,latestMigration:RNB18_STAGE1,
        schemaSeal:{
          mode:RNB18_STAGED_MODE,sourceProjectRef:"uummbxewahdozsjkubez",
          migrationHead:"20261101210335",baseMainSha:RNB18_BASE,
          previewBranchId:"c00bfe1e-fcc8-4a10-86b3-c2af1d249776",
          pairedReplayCommitSha:"905455ba985b25814a6ad45b9b92229510a2abe4",
          pairedReplayMigrationCount:236,retiredHistoricalVersion:"20261030062819"
        }
      };
      const args={baseline:base,actualTypesSha256:base.typesSha256,
        expectedProjectRef:base.projectRef,migrationCount:237,latestMigration:RNB18_STAGE1};
      expect(validateRepositorySchemaSnapshot(args)).toEqual([]);
      const error="RNB18 two-stage seal must disclose the exact 236-file paired Preview for the 237-file stage";
      expect(validateRepositorySchemaSnapshot({...args,latestMigration:"20261101210336_unrelated.sql"})).toContain(error);
      expect(validateRepositorySchemaSnapshot({...args,baseline:{...base,schemaSeal:{...base.schemaSeal,pairedReplayMigrationCount:237}}})).toContain(error);
      expect(validatePendingSchemaState({pendingCount:1,sealMode:RNB18_STAGED_MODE})).toEqual([]);
    });

  },
);
