import { spawnSync } from "node:child_process";
import path from "node:path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Operator-pasted terminal evidence is NEVER represented as GitHub Actions CI.
export const OFFLINE_OPERATOR_PROOF_MODE="offline_operator_clean_replay_v1";
export const OFFLINE_OPERATOR_SCHEMA_SEAL_MODE="offline_operator";
export const OFFLINE_OPERATOR_SOURCE="unlinked-local-operator";
export const OFFLINE_REQUIRED_MARKERS=Object.freeze([
  "WK100_SOURCE_CONTROLLED_245TH_MIGRATION_AND_SHA=PASS",
  "WK100_EXACT_PR_HEAD_AND_ISOLATED_TOOLS=PASS",
  "WK100_DISPOSABLE_EXACT_ACTIVE_MIGRATION_LEDGER=PASS",
  "WK100_TWO_INDEPENDENT_POSTGRES_BACKENDS=PASS",
  "WK100_TRUE_OVERLAP_AND_ROW_LOCK_WITNESSED=PASS",
  "WK100_ONE_LEASE_SECOND_SQLSTATE_55P03=PASS",
  "WK100_COLLECT_NOW_ACTIVE_245TH_MIGRATION_EXACT_SHA_SQL_AND_ACL=PASS",
  "WK100_GENUINE_LOCAL_GOTRUE_SIGNED_IN_USER=PASS",
  "WK100_COLLECT_NOW_ANON_SIGNED_UNPRIVILEGED_AND_SERVICE_DENIED=PASS",
  "WK100_COLLECT_NOW_GENUINE_JWT_REQUEST_REPLAY_SERVICE_READ_AND_DENIAL=PASS",
  "WK100_COLLECT_NOW_SECOND_REAL_JWT_DENIED_AND_CROSS_ACTOR_REPLAY=PASS",
  "WK100_COLLECT_NOW_REVOKED_JWT_AND_PAUSED_METHOD_FAIL_CLOSED=PASS",
  "WK100_LOCAL_PRIVATE_SERVICE_BYTE_READBACK_SHA256=PASS",
  "WK100_GENUINE_AUTHENTICATED_USER_PRIVATE_DOWNLOAD_AND_LIST_DENIED=PASS",
  "WK100_ANONYMOUS_PRIVATE_DOWNLOAD_DENIED=PASS",
  "WK100_DISPOSABLE_TWO_REAL_GOTRUE_USERS_COLLECT_NOW_STORAGE=PASS",
  "WK100_ISOLATED_PROJECT_CLEANUP=PASS",
]);
const HEX40=/^[0-9a-f]{40}$/;
const HEX64=/^[0-9a-f]{64}$/;
const OWNER_RECEIPT=/^https:\/\/github\.com\/bjuta\/wakilisha\/pull\/[1-9][0-9]*#issuecomment-[1-9][0-9]+$/;

// Exact operator acceptance profile for the #1377 continuity adapter.
// The source was tested in an isolated worktree before its commit was materialized.
// Synthetic database role/claim tests are not a hosted browser/JWT acceptance.
export const ROUTE_REPAIR_OFFLINE_PROFILE="seo_route_continuity_repair_v1";
const ROUTE_REPAIR_MIGRATION="supabase/migrations/20261213105546_registry_seo_route_continuity_repair_v1.sql";
const ROUTE_REPAIR_SHA="eb8ea46959cfff54693c8c825024f6a8807edda36e0236bac981b617a54ac817";
const ROUTE_REPAIR_BASE="3db6a8acc160ea814172ebbc8ee20c9687aeeae1";
const ROUTE_REPAIR_URL="https://github.com/bjuta/wakilisha/pull/1465#issuecomment-7671108847";
const ROUTE_REPAIR_RUNNER_SHA="93aec8d2db885fdbc050eeea2bf646b44e2f1ebdddea7e71cc3f2b17a465e5a3";
const ROUTE_REPAIR_MARKERS=Object.freeze(["DISPOSABLE_LEDGER=290", "DISPOSABLE_LEDGER=295", "DISPOSABLE_LEDGER=296", "FIXTURE_AND_ACL=PASS", "UNAUTHORIZED=PASS", "EXPLICIT_APPROVAL=PASS", "STALE_PREIMAGE=PASS", "ATOMIC_ROLLBACK=PASS", "ATOMIC_COMMIT=PASS", "IDEMPOTENT_REPLAY=PASS", "NINE_GOVERNED_OPERATIONS=PASS", "ACTUAL_TYPESCRIPT_ROUTE_PROJECTION=PASS_6_OF_6", "SIX_CASE_RUNTIME_REHEARSAL=PASS", "EXACT_GENERATED_SCHEMA_DELTA=PASS", "DISPOSABLE_CLEANUP=PASS", "WK_ROUTE_REPAIR_DOCKER=PASS"]);
const ROUTE_REPAIR_FILES=Object.freeze({"scripts/acceptance/seo-route-continuity-repair/fixture.sql": "6d84c99903f27353faffa42d210a4b3480a1a1bdea3121f6c6e98ea0693f3d38", "scripts/acceptance/seo-route-continuity-repair/test.sql": "b8f45aede023f24e778d3f1d2baaf7b7fa729d09d19b8fc00dc757bf56fc8df5", "scripts/acceptance/seo-route-continuity-repair/verify-routes.mjs": "d217c808eab3d839afa07d949a463c40c54f8bfcffa87b0d65af847eaa2a86d1", "scripts/acceptance/seo-route-continuity-repair/fixture.json": "ecfb792042cc1e085eda82b7df529eb0831ec0b5aa73b86678b4af7e41aa6d63", "scripts/acceptance/seo-route-continuity-repair/spec.json": "25a5a98c2bd1dd62c098603fb71ebd272997a3db26dc852b0bb5c62c7e8e4d6e", "scripts/acceptance/seo-route-continuity-repair/schema-audit.cjs": "40d5f626413cde27e4109abce6009b20aab5f26df508762ddb3f4225369bc3c4"});
function validateRouteRepairOfflineProof({proof,migrationFile,migrationSha256,baseMainSha}){
  const errors=[];
  if(!isOfflineOperatorReplayProof(proof)||proof?.proof_profile!==ROUTE_REPAIR_OFFLINE_PROFILE||
     migrationFile!==ROUTE_REPAIR_MIGRATION||proof?.migration_file!==migrationFile||
     migrationSha256!==ROUTE_REPAIR_SHA||proof?.migration_sha256!==migrationSha256||
     baseMainSha!==ROUTE_REPAIR_BASE||proof?.base_main_sha!==baseMainSha)
    errors.push("route repair offline exact candidate mismatch");
  if(!HEX40.test(proof?.replay_candidate_head_sha??"")||
     proof?.candidate_commit_materialized_after_rehearsal!==true||
     proof?.replay_environment!=="supabase-local-unlinked"||proof?.hosted_preview_used!==false||
     proof?.production_mutation!==false||proof?.provider_egress!==false||
     proof?.authenticated_transport!=="synthetic-local-sql-role-and-claims"||proof?.hosted_browser_execution!==false)
    errors.push("route repair offline isolation and transport mismatch");
  if(proof?.operator_receipt_url!==ROUTE_REPAIR_URL||proof?.evidence_kind!=="operator_pasted_terminal_output"||
     !Number.isFinite(Date.parse(proof?.verified_at??""))||proof?.runner_file!=="wk-route-repair-structural-resume.py"||
     proof?.runner_sha256!==ROUTE_REPAIR_RUNNER_SHA||proof?.local_stack_id!=="wkrr-sb70w63n"||
     proof?.supabase_cli_version!=="2.121.0")errors.push("route repair operator evidence identity mismatch");
  if(proof?.github_ci_claimed!==false||proof?.workflow_run_id!=null||proof?.workflow_conclusion!=null||proof?.workflow_event!=null)
    errors.push("route repair offline proof must not claim GitHub CI");
  if(!Array.isArray(proof?.operator_reported_markers)||proof.operator_reported_markers.length!==ROUTE_REPAIR_MARKERS.length||
     !ROUTE_REPAIR_MARKERS.every((m,i)=>proof.operator_reported_markers[i]===m))errors.push("route repair offline markers missing or reordered");
  if(proof?.baseline_replay!=="pass"||proof?.candidate_apply!=="pass"||proof?.verifier!=="pass"||proof?.cleanup!=="pass"||
     proof?.baseline_migration_count!==295||proof?.schema_migration_count!==296||proof?.schema_migration_head!=="20261213105546"||
     !HEX64.test(proof?.schema_types_sha256??"")||proof?.route_count!==6||proof?.verified_operation_count!==9||
     !HEX64.test(proof?.runtime_receipt_sha256??"")||!HEX64.test(proof?.route_capture_sha256??"")||
     !HEX64.test(proof?.runtime_result_sha256??"")||!HEX64.test(proof?.operator_log_sha256??""))
    errors.push("route repair offline runtime or schema evidence missing");
  const files=proof?.acceptance_files_sha256;
  if(!files||Object.keys(files).length!==Object.keys(ROUTE_REPAIR_FILES).length||
     !Object.entries(ROUTE_REPAIR_FILES).every(([f,h])=>files[f]===h))errors.push("route repair offline acceptance fixture identity mismatch");
  return errors;
}

// Exact #1377 author snapshot replay: retained operator-local SQL evidence,
// not a hosted Preview or a GitHub Actions author-specific test.
const AUTHOR_OFFLINE_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "seo_snapshot_article_author_paths_v1",
  "migration_file": "supabase/migrations/20261213200415_seo_snapshot_article_author_paths_v1.sql",
  "migration_sha256": "837c83ef8874398081a4d2ba284a0190aac779dc3d7e19d8a977d6e7a4e27696",
  "base_main_sha": "4432163c7b3f04d4813b51ceeb325147fd063fd2",
  "replay_candidate_head_sha": "3285aa85c9fc58dc1200b17fb14074589c98babf",
  "candidate_commit_materialized_after_rehearsal": true,
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "production_mutation": false,
  "production_source_acquisitions": 0,
  "scheduler_changes": 0,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1469#issuecomment-7688717744",
  "original_operator_receipt_url": "https://github.com/bjuta/wakilisha/issues/1377#issuecomment-7679583735",
  "verified_at": "2026-12-13T20:15:19Z",
  "runner_file": "replay.py",
  "runner_sha256": "6f7189ba95df658aa04fb5d17e1142b070e56cb90d30054d8e91a0fc5949667f",
  "runner_archive_sha256": "95f0b475bdfb02cdf371920f4af5e06e019abaa805d1002dea9cd8492fb10d84",
  "local_stack_id": "wkseo_author_2eca041a07dd",
  "supabase_cli_version": "2.121.0",
  "authenticated_transport": "synthetic-local-sql-role-and-claims",
  "hosted_browser_execution": false,
  "github_ci_claimed": false,
  "operator_reported_markers": [
    "EXACT_CANDIDATE_AND_LOCAL_CLI=PASS",
    "ISOLATED_EMPTY_DB_START=PASS",
    "LOCAL_CRON_FENCE=PASS",
    "HISTORICAL_LOCAL_REPLAY=PASS",
    "EXACT_LOCAL_LEDGER=290/290",
    "ACCEPTED_BASELINE_REPLAY=PASS",
    "EXACT_LOCAL_LEDGER=296/296",
    "AUTHOR_MIGRATION_REPLAY=PASS",
    "EXACT_LOCAL_LEDGER=297/297",
    "SAME_GENERATOR_PUBLIC_EDITORIAL_SCHEMA_UNCHANGED=PASS",
    "GENERATION_2_RESOLVER_DEFINITION_UNCHANGED=PASS",
    "EXACT_AUTHOR_RESOLVER_ACL=PASS",
    "LOCAL_SEO_STATEMENT_ACL_AND_FENCES=PASS",
    "LOCAL_SEO_STATEMENT_PROJECTION_REPLAY=PASS",
    "LOCAL_SEO_STATEMENT_CONCURRENT_MEDIA_FENCE=PASS",
    "LOCAL_SEO_AUTHOR_PERSON_ORGANIZATION_AND_UNLINKED=PASS",
    "LOCAL_SEO_AUTHOR_SNAPSHOT_AND_TARGET_TAMPER=PASS",
    "LOCAL_SEO_V1_BUNDLE_PARITY=PASS",
    "LOCAL_SEO_STATEMENT_CLONE_CLEANUP=PASS",
    "LOCAL_STATEMENT_AND_AUTHOR_VERIFIER=PASS",
    "EXACT_LOCAL_LEDGER=297/297",
    "LOCAL_CLEANUP=PASS",
    "WK_DISPOSABLE_AUTHOR_SQL_REPLAY=PASS",
    "PRODUCTION_MUTATIONS=0",
    "PRODUCTION_SOURCE_ACQUISITIONS=0",
    "SCHEDULER_CHANGES=0",
    "PROTECTED_CI_ACCEPTANCE=NOT_CLAIMED"
  ],
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "baseline_migration_count": 296,
  "schema_migration_count": 297,
  "schema_migration_head": "20261213200415",
  "schema_types_sha256": "bb16661a6cb437936653e079db7f1a2a1a04de8c8669574188c95a8175d75dc1",
  "generated_public_editorial_schema_unchanged": true,
  "generation_2_resolver_unchanged": true,
  "verifier_file": "scripts/acceptance/verify-seo-managed-statement-ci.mjs",
  "committed_verifier_git_blob_sha": "6fe2ae56c017e675a704471f7ca319454ae15f79",
  "local_verifier_adaptation": true
};
function validateAuthorOfflineProof({proof,migrationFile,migrationSha256,baseMainSha}) {
  const expected=AUTHOR_OFFLINE_EXPECTED;
  const errors=[];
  if(migrationFile!==expected.migration_file || migrationSha256!==expected.migration_sha256 || baseMainSha!==expected.base_main_sha)
    errors.push("author offline exact migration/base mismatch");
  for(const [key,value] of Object.entries(expected)) {
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value)) errors.push("author offline retained evidence mismatch: "+key);
  }
  if(proof?.workflow_run_id!=null || proof?.workflow_conclusion!=null || proof?.workflow_event!=null || proof?.preview_project_ref!=null || proof?.preview_branch_id!=null)
    errors.push("author offline receipt must not claim hosted Preview or GitHub CI");
  return errors;
}

// Exact #1472 offline operator receipt: separate clean runtime and schema replays.
// This profile does not attest hosted ingress or a live reviewed publication.
const CHARTS1472_OFFLINE_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "charts2_qualified_source_depth_v1",
  "migration_file": "supabase/migrations/20261214091404_charts2_qualified_source_depth_v1.sql",
  "migration_sha256": "431af08e1d6a661d19d9fed46967e4862d1f96d6b82ea5dd8a27109a7912e4d5",
  "base_main_sha": "ce57f302817f5c06fb713c7872b31ee4ab96b52a",
  "replay_candidate_head_sha": "2c8da22529b149bd76f9e3f74d45f21db82abe9a",
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "hosted_browser_execution": false,
  "production_mutation": false,
  "github_ci_claimed": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1473#issuecomment-7696456212",
  "original_operator_receipt_url": "https://github.com/bjuta/wakilisha/issues/1472#issuecomment-7696305868",
  "local_runtime_receipt_url": "https://github.com/bjuta/wakilisha/issues/1472#issuecomment-7695447564",
  "docker_approval_url": "https://github.com/bjuta/wakilisha/issues/1472#issuecomment-7696415170",
  "verified_at": "2026-12-14T10:56:56.058578+00:00",
  "runner_file": "WAKILISHA-1472-schema-generator-resume.py",
  "runner_sha256": "a8d585dcd6104a77dcdf9528d8256a6edde595da5f64221975b0dcb5c4f00426",
  "original_replay_runner_sha256": "63303000c02a921826cf70d97b68aec9fa2762ebf3fe6c574322c1b270aa4488",
  "local_stack_id": "wk1472schema",
  "runtime_stack_id": "wk1472sql",
  "supabase_cli_version": "2.121.0",
  "authenticated_transport": "genuine-local-jwt-edge-storage-and-chromium",
  "public_projection_fixture": "synthetic-governed-projection",
  "local_acceptance_seal_sha256": "5ca26226da43c9d915f7be7cff3e06fec8d3c09bc8bcbebeb36a69e21ab42fdd",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "baseline_migration_count": 297,
  "schema_migration_count": 298,
  "schema_migration_head": "20261214091404",
  "schema_types_sha256": "bb16661a6cb437936653e079db7f1a2a1a04de8c8669574188c95a8175d75dc1",
  "generated_baseline_types_sha256": "109ad4c0fc56d89655894e3ff2a5de5656118622bf09eefbcc29071986e8b081",
  "generated_candidate_types_sha256": "109ad4c0fc56d89655894e3ff2a5de5656118622bf09eefbcc29071986e8b081",
  "generated_public_editorial_schema_unchanged": true,
  "verifier_file": "scripts/control-plane/verify-charts2-evidence-privacy-v1.sql",
  "acceptance_file_git_blobs": {
    "scripts/control-plane/verify-charts2-evidence-privacy-v1.sql": "f75d9978ce23fa4eb64abbf901dfd6b1db5ffef3",
    "scripts/control-plane/verify-chart-disclosure-containment-v1.sql": "9368d54afb007f921b075cbe916626a477bb2464",
    "scripts/control-plane/verify-seo-chart-populated-read.sql": "021408d1ef66124c432ac4c30b39dd741f210a12",
    "scripts/acceptance/seo-chart-populated-fixture.sql": "d1ec8c046e7f9d9fc898e1c0dda9e6cd0a154493",
    "scripts/acceptance/seo-managed-statement-fixture.sql": "2f73cef2871ab9fc1dad15162d7181b32616c5f6"
  },
  "operator_reported_markers": [
    "WK_1472_ALL_CHARTS_SQL_VERIFIERS=PASS",
    "WK_1472_ALL_SEO_DEPTHS=PASS",
    "WK_1472_AUTHENTICATED_EDGE_598=PASS",
    "WK_1472_UNREVIEWED_FREEZE_DENIAL=PASS",
    "WK_1472_SYNTHETIC_BROWSER_TERMS_RECEIPT=PASS",
    "WK_1472_REAL_STUDIO_BROWSER_98=PASS",
    "WK_1472_PUBLIC_EDGE_598=PASS",
    "WK_1472_REAL_PUBLIC_BROWSER_DESKTOP=PASS",
    "WK_1472_REAL_PUBLIC_BROWSER_MOBILE=PASS",
    "WK_1472_LOCAL_ACCEPTANCE_COMPLETE=PASS",
    "WK_1472_REPOSITORY_AUDITS=PASS",
    "WK_1472_SAME_GENERATOR_PUBLIC_EDITORIAL_SCHEMA_UNCHANGED=PASS",
    "WK_1472_SCHEMA_PROJECT_DISPOSED=PASS",
    "WK_1472_SCHEMA_ONLY_RECOVERY=PASS",
    "PRODUCTION_MUTATIONS=0"
  ]
};
function validateCharts1472OfflineProof({proof,migrationFile,migrationSha256,baseMainSha}) {
  const expected=CHARTS1472_OFFLINE_EXPECTED;
  const errors=[];
  if(migrationFile!==expected.migration_file || migrationSha256!==expected.migration_sha256 || baseMainSha!==expected.base_main_sha)
    errors.push("Charts #1472 exact migration/base mismatch");
  for(const [key,value] of Object.entries(expected)) {
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value)) errors.push("Charts #1472 retained evidence mismatch: "+key);
  }
  if(Object.keys(proof??{}).some(key=>!Object.hasOwn(expected,key)))
    errors.push("Charts #1472 unexpected evidence field");
  return errors;
}

function git(args,{allowFailure=false}={}){
  const r=spawnSync("git",args,{encoding:"utf8"});
  if((r.error||r.status!==0)&&!allowFailure)
    throw Error("OFFLINE_GIT_READ_FAILED_"+args[0]);
  return {status:r.status,stdout:r.stdout??""};
}

export function isOfflineOperatorReplayProof(proof){
  return proof?.proof_mode===OFFLINE_OPERATOR_PROOF_MODE;
}

// #1471: exact two-migration offline proof, independently checked against
// the frozen candidate. No claim of hosted generator formatting or CI.
const REPORTING1471_OFFLINE_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "admin_reporting_reliability_1471_v1",
  "base_main_sha": "35e869241b56c44913b8372c890dc4e859f7c198",
  "replay_candidate_head_sha": "0dc5a74efec1540bccddda709d36028ae63ed2d3",
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "hosted_browser_execution": false,
  "production_mutation": false,
  "github_ci_claimed": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1476#issuecomment-7713640182",
  "original_operator_receipt_url": "https://github.com/bjuta/wakilisha/issues/1471#issuecomment-7713630181",
  "runtime_receipt_url": "https://github.com/bjuta/wakilisha/issues/1471#issuecomment-7713514636",
  "verified_at": "2026-12-14T20:56:44Z",
  "runner_file": "WAKILISHA-1471-final-schema-only.sh",
  "runner_sha256": "7e15f7647a28e3790e7ad641265ab9a4b910d16eb4b08a5bbaa03536611a9fdf",
  "local_stack_id": "wk1471seal_ded466e5f206",
  "runtime_stack_id": "wk1471final_490a5743cd7f",
  "supabase_cli_version": "2.121.0",
  "schema_generator_version": "2.107.0",
  "node_major": 22,
  "authenticated_transport": "genuine-local-jwt-edge-and-chromium",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "wrapper_exit_status": 1,
  "wrapper_stop_phase": "RUNTIME_STACK_CLEANUP",
  "checkout_housekeeping": "pending_at_receipt",
  "baseline_migration_count": 299,
  "schema_migration_count": 301,
  "schema_migration_head": "20261214183830",
  "schema_types_sha256": "eae15ced83e68a69158a02999cd37db1b2182c70813fdc86435cecaa96485170",
  "generated_baseline_types_sha256": "247a1a9aa54cd8c038126d9ff69d8c66ca525924f30250e8e80e15bae3701f7f",
  "generated_candidate_types_sha256": "04184dfb86f1b59efcbb8554e7f04f65f8e2c3de654a289debb96622c96b9854",
  "hosted_schema_generator_format_parity": "UNVERIFIED_LOCAL_DELTA_ONLY",
  "paired_migration_sha256": {
    "supabase/migrations/20261214173714_admin_reporting_period_aggregation_v1.sql": "99a913e148a7fd7678d1d566c2c478cfa4b15053bcf187dbe6fcf73c3dbaf7b3",
    "supabase/migrations/20261214183830_admin_reporting_refresh_authority_v1.sql": "527c21e5e2fb61f05834bda6b2da5e4210a8e3b6af5d9f1a6bc61d82070405db"
  },
  "google_provider_receipt": "not_tested",
  "ga4_provider_receipt": "not_tested",
  "scheduler_activation": "held",
  "operator_reported_markers": [
    "EXACT_TESTED_SOURCE_COMMITTED=PASS",
    "RETAINED_RUNTIME_EVIDENCE=PASS",
    "EXACT_301_MIGRATION_BYTES=PASS",
    "FRESH_SCHEMA_CRON_DISABLED=PASS",
    "EXACT_FRESH_MIGRATION_LEDGER=299/299",
    "EXACT_FRESH_MIGRATION_LEDGER=301/301",
    "FRESH_REPORTING_FUNCTIONS_AND_ACL_MATCH_RUNTIME=PASS",
    "WK_1471_FINAL_GENERATED_SCHEMA_DELTA=PASS",
    "EXACT_COMMITTED_SCHEMA_DELTA=PASS",
    "FRESH_SCHEMA_STACK_CLEANUP=PASS",
    "RETAINED_RUNTIME_STACK_CLEANUP=PASS",
    "PRODUCTION_MUTATIONS=0"
  ]
};
const REPORTING1471_MIGRATIONS=Object.keys(REPORTING1471_OFFLINE_EXPECTED.paired_migration_sha256);
const REPORTING1471_EVIDENCE_FILES=new Set(["scripts/control-plane/verify-offline-operator-replay-proof.mjs","test/control-plane/migration-replay-contract.test.ts","docs/engineering/live-schema-baseline.json","docs/engineering/replay-proofs/20261214173714_admin_reporting_period_aggregation_v1.sql.json","docs/engineering/replay-proofs/20261214183830_admin_reporting_refresh_authority_v1.sql.json"]);
function validateReporting1471OfflineProof({proof,migrationFile,migrationSha256,baseMainSha}){
  const expected=REPORTING1471_OFFLINE_EXPECTED;
  const errors=[];
  if(!REPORTING1471_MIGRATIONS.includes(migrationFile)||proof?.migration_file!==migrationFile||
    migrationSha256!==expected.paired_migration_sha256[migrationFile]||
    proof?.migration_sha256!==migrationSha256||baseMainSha!==expected.base_main_sha)
    errors.push("reporting offline exact migration/base mismatch");
  for(const [key,value] of Object.entries(expected)){
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value))
      errors.push("reporting offline retained evidence mismatch: "+key);
  }
  if(proof?.workflow_run_id!=null||proof?.workflow_conclusion!=null||proof?.workflow_event!=null||
     proof?.preview_project_ref!=null||proof?.preview_branch_id!=null)
    errors.push("reporting offline receipt must not claim hosted Preview or GitHub CI");
  return errors;
}
export function validateReporting1471OfflinePair(changedActive,proofs){
  const expected=REPORTING1471_OFFLINE_EXPECTED;
  const errors=[];
  if(JSON.stringify(changedActive.map(e=>[e.status,e.path]))!==JSON.stringify(REPORTING1471_MIGRATIONS.map(p=>["A",p])))
    errors.push("reporting offline replay requires exactly the two added migrations in order");
  for(const file of REPORTING1471_MIGRATIONS){
    errors.push(...validateReporting1471OfflineProof({proof:proofs.get(file),migrationFile:file,
      migrationSha256:expected.paired_migration_sha256[file],baseMainSha:expected.base_main_sha}));
  }
  return errors;
}

// #1479: exact two-stage operator replay and separately accepted product tree.
// Neither the local schema delta nor synthetic route fixture claims hosted parity.
const ARTIST1479_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "artist_identity_verification_1479_v1",
  "base_main_sha": "b77afa7056b40942f271f96376f27f0dd10bdec3",
  "replay_candidate_head_sha": "8b7b033e79d7ddb137a708d1302bcc0f91a3e393",
  "release_candidate_head_sha": "586f1ac53b85f40a9093c47895259cdbce3ed684",
  "candidate_commit_materialized_after_rehearsal": true,
  "replay_environment": "supabase-local-unlinked",
  "local_stack_id": "wk1479authority_722c460ae64d",
  "supabase_cli_version": "2.121.0",
  "schema_generator_version": "2.107.0",
  "node_major": 22,
  "hosted_preview_used": false,
  "hosted_browser_execution": false,
  "github_ci_claimed": false,
  "production_mutation": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1480#issuecomment-7729445138",
  "verified_at": "2026-12-15T09:04:14Z",
  "verified_at_basis": "PR receipt recorded time",
  "original_retirement_receipt_url": "https://github.com/bjuta/wakilisha/issues/1479#issuecomment-7729136014",
  "original_release_receipt_url": "https://github.com/bjuta/wakilisha/issues/1479#issuecomment-7729376803",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "cleanup_method": "exact disposable stack retirement; not empty running fixture database",
  "baseline_migration_count": 301,
  "schema_migration_count": 303,
  "schema_migration_head": "20261215065613",
  "schema_types_sha256": "d23d54c85ead8e10bd6998b787f9d7f320096e333b6945df9de4ffe80668517d",
  "hosted_schema_generator_format_parity": "UNVERIFIED_LOCAL_DELTA_ONLY",
  "authenticated_transport": "genuine-local-gotrue-jwt-and-chromium-component-harness",
  "actual_application_route": "synthetic-public-artists-directory-desktop-mobile",
  "authenticated_full_application_route_claimed": false,
  "paired_migration_sha256": {
    "supabase/migrations/20261215060817_artist_identity_verification_authority_v1.sql": "a02756ba983e5419e0cce1ef9ef681c96eec0c2b38ee63a0a9ef7388b8833b91",
    "supabase/migrations/20261215065613_artist_identity_verification_slug_batch_v1.sql": "f410326e8095aace4d93e5e1296192f210a0c05a2032d43ffce8a24e2235984d"
  },
  "verifier_sha256": {
    "scripts/control-plane/verify-artist-identity-verification-authority.sql": "788bf3529b885f9d70d02480bc98a9cc461236abde90f0fb2dfd64172b3e31e0",
    "scripts/control-plane/verify-artist-identity-verification-slug-batch.sql": "119946411f74ac82d368f8428aa9a8cf8d7723fa1b6b7a52e8d052aaf56686b2"
  },
  "retained_evidence_sha256": {
    "baseline.ledger.txt": "0f86d05da0e25fd448c153eebd4f4dc69e1f22752e53460cbaecdabea1340c97",
    "candidate.ledger.txt": "36aadfb2135ada278749c38034e9fdfe01618ab7e2c6fe96f2bf3f73fa7a7a93",
    "slug_accepted.ledger.txt": "b3f14bd9c811810ff3a6b0ec30d3e7f75edadd74983c7da512e7c6b413d29ae3",
    "baseline.types.ts": "04184dfb86f1b59efcbb8554e7f04f65f8e2c3de654a289debb96622c96b9854",
    "candidate.types.ts": "540dfd43b0e960e0f210735af105a2be7fb502b1fdf34d59a045f4b6de94ece0",
    "slug.types.ts": "4fc8f6dc2ab5f776cce5212cf3729f2437570e653a945ef788a09ef157f194b3",
    "verifier.log": "a5556c1d3db0bbb6767bbd160eff83f97795723dafab71cd0a47cdf75721df18",
    "slug-verifier.log": "5ed1b2f1fcf5b5f6bf673021ba629242855fdd368086907ef804d8d4c450ab14",
    "lifecycle.log": "f053866da2aed72e8808240569960618687a9be915196bcc987687a018d2a3cc",
    "slug-lifecycle.log": "5a56739a1b06fc2423da600e2b39e664f17aca1525017debf6e6d8e3b769e5d8",
    "browser-transport-yqenzwnf/disposable-retirement-receipt.json": "a9085e56cd00c5aa01c59f31ec7245fd2bd54bdbd3ca77aef9c8a04d0f817f41",
    "browser-transport-yqenzwnf/release-acceptance-receipt.json": "35a6109f78aece4a29aa2e07e67c202345389bd1d16428b2db29ddb7ec577fc1"
  },
  "consolidated_test_sha256": "9185d7feab86cb05a7caccaf8fc2beaefc77416c4d72e82e15008538b7317dba",
  "operator_reported_markers": [
    "EXACT_TESTED_SOURCE_COMMITTED=PASS",
    "ARTIST_IDENTITY_BROWSER_TRANSPORT_ACCEPTANCE=PASS",
    "DISPOSABLE_FIXTURE_STACK_RETIRED=PASS",
    "PREEXISTING_DOCKER_RESOURCES_PRESERVED=PASS",
    "NO_BROWSER_OR_MIGRATION_REPLAY=PASS",
    "ACTUAL_ARTIST_DIRECTORY_SYNTHETIC_ROUTE=PASS",
    "CI_CONSOLIDATION_AND_RELEASE_ACCEPTANCE=PASS",
    "TEST_ONLY_CONSOLIDATION_COMMITTED=PASS",
    "REMOTE_ACCEPTED_CANDIDATE_PUBLISHED=PASS",
    "PROTECTED_CI=NOT_CLAIMED",
    "PRODUCTION_MUTATIONS=0"
  ]
};
const ARTIST1479_MIGRATIONS = Object.keys(ARTIST1479_EXPECTED.paired_migration_sha256);
const ARTIST1479_VERIFIERS = Object.keys(ARTIST1479_EXPECTED.verifier_sha256);
const ARTIST1479_EVIDENCE_FILES = new Set(["docs/engineering/live-schema-baseline.json", "docs/engineering/replay-proofs/20261215060817_artist_identity_verification_authority_v1.sql.json", "docs/engineering/replay-proofs/20261215065613_artist_identity_verification_slug_batch_v1.sql.json", "scripts/control-plane/verify-offline-operator-replay-proof.mjs", "test/control-plane/migration-replay-contract.test.ts"]);
function validateArtist1479OfflineProof({proof,migrationFile,migrationSha256,baseMainSha}) {
  const expected=ARTIST1479_EXPECTED;
  const index=ARTIST1479_MIGRATIONS.indexOf(migrationFile);
  if(index<0) return ["Artist #1479 offline migration not in exact pair"];
  const exact={...expected,migration_file:migrationFile,
    migration_sha256:expected.paired_migration_sha256[migrationFile],
    applied_migration_count:302+index,verifier_file:ARTIST1479_VERIFIERS[index]};
  const errors=[];
  if(migrationSha256!==exact.migration_sha256||baseMainSha!==expected.base_main_sha)
    errors.push("Artist #1479 migration digest or base mismatch");
  for(const [key,value] of Object.entries(exact))
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value))
      errors.push("Artist #1479 retained evidence mismatch: "+key);
  if(Object.keys(proof??{}).some(key=>!Object.hasOwn(exact,key)))
    errors.push("Artist #1479 unexpected evidence field");
  return errors;
}
export function validateArtist1479OfflinePair(changedActive,proofs) {
  const errors=[];
  if(JSON.stringify(changedActive.map(e=>[e.status,e.path]))!==JSON.stringify(ARTIST1479_MIGRATIONS.map(p=>["A",p])))
    errors.push("Artist #1479 requires exactly both added migrations in order");
  for(const file of ARTIST1479_MIGRATIONS)
    errors.push(...validateArtist1479OfflineProof({proof:proofs.get(file),migrationFile:file,
      migrationSha256:ARTIST1479_EXPECTED.paired_migration_sha256[file],baseMainSha:ARTIST1479_EXPECTED.base_main_sha}));
  return errors;
}
// The existing Critical Control Plane explicitly compiles worker.py between
// the two replay checks. Its untracked CPython bytecode is not source evidence.
// No tracked path (including bytecode) receives this exception.
export function artist1479UnexpectedDrift(paths,untracked=false) {
  return paths.filter(p=>!ARTIST1479_EVIDENCE_FILES.has(p)&&
    !(untracked&&/^ops\/media-processor\/__pycache__\/worker\.cpython-\d{2,3}\.pyc$/.test(p)));
}
function validateArtist1479RepositoryState(changedActive,proofs,mergeBase) {
  const errors=validateArtist1479OfflinePair(changedActive,proofs);
  if(errors.length) return errors;
  const expected=ARTIST1479_EXPECTED;
  const frozen=expected.replay_candidate_head_sha;
  const release=expected.release_candidate_head_sha;
  if(mergeBase!==expected.base_main_sha||git(["merge-base","--is-ancestor",release,"HEAD"],{allowFailure:true}).status!==0)
    errors.push("Artist #1479 release ancestry mismatch");
  const parent=git(["rev-parse",release+"^"],{allowFailure:true});
  const delta=git(["diff","--name-only",frozen,release,"--"],{allowFailure:true});
  const test="test/artists/claimed-artist-experience.test.ts";
  if(parent.status!==0||parent.stdout.trim()!==frozen||delta.status!==0||delta.stdout.trim()!==test)
    errors.push("Artist #1479 release is not exact test-only consolidation");
  const added=git(["diff","--name-status",mergeBase,frozen,"--","supabase/migrations"],{allowFailure:true});
  if(added.status!==0||added.stdout.trim()!==ARTIST1479_MIGRATIONS.map(p=>"A\t"+p).join("\n"))
    errors.push("Artist #1479 baseline migrations changed");
  for(const args of [["diff","--name-only",release,"--"],["diff","--name-only",release,"HEAD","--"],["ls-files","--others","--exclude-standard"]]) {
    const drift=git(args,{allowFailure:true});
    const unexpected=artist1479UnexpectedDrift(drift.stdout.split(/\r?\n/).filter(Boolean),args[0]==="ls-files");
    if(drift.status!==0||unexpected.length)
      errors.push("Artist #1479 source or migration bytes changed after acceptance: "+(drift.status!==0?"git "+args[0]+" failed":unexpected.join(", ")));
  }
  const pins={...expected.paired_migration_sha256,...expected.verifier_sha256,
    "src/types/database.types.ts":expected.schema_types_sha256,[test]:expected.consolidated_test_sha256};
  for(const [file,digest] of Object.entries(pins)) {
    const at=git(["rev-parse",release+":"+file],{allowFailure:true});
    const now=git(["hash-object",file],{allowFailure:true});
    if(at.status!==0||now.status!==0||at.stdout.trim()!==now.stdout.trim()||
       createHash("sha256").update(readFileSync(file)).digest("hex")!==digest)
      errors.push("Artist #1479 accepted bytes changed: "+file);
  }
  return errors;
}

// Validates the declared operator receipt against the migration; not an
// independent attestation that the operator actually executed the tests.
// Gen12: full 303 -> 304 unlinked replay; generated declaration materialized
// after the frozen replay source. No hosted JWT or hosted formatter claim.
const GEN12_OFFLINE_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "gen12_public_release_catalogue_v1",
  "migration_file": "supabase/migrations/20261216115653_wk_public_release_catalogue_v1.sql",
  "migration_sha256": "28bbeddea2c8aafb2a5e928cdf2ffe3c574ef866f1d151e5df9f5f4684b253de",
  "base_main_sha": "b2159ffff17a2762869e1ea322f21c9452645a04",
  "replay_candidate_head_sha": "50d1b8da4cb9bb2f6cf5d2ada43872ebb7e88294",
  "replay_candidate_tree_sha": "d33a6b2e3ed1f40b2adcc1264140a8d6db90263e",
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "production_mutation": false,
  "github_ci_claimed": false,
  "hosted_schema_generator_format_parity": "UNVERIFIED_LOCAL_DELTA_ONLY",
  "authenticated_transport": "synthetic-local-sql-role",
  "hosted_browser_execution": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1487#issuecomment-7770406675",
  "verified_at": "2026-12-16T12:18:53.653482+00:00",
  "runner_file": "WAKILISHA-gen12-schema-replay.py",
  "runner_sha256": "e3b94ce32fdd66ed63be1ec48f950534e3c5db3fad24807d4b76d302a026ec3e",
  "local_stack_id": "wkgen12schema_8d9117ded0",
  "supabase_cli_version": "2.121.0",
  "schema_generator_version": "2.107.0",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "baseline_migration_count": 303,
  "schema_migration_count": 304,
  "schema_migration_head": "20261216115653",
  "schema_types_sha256": "3ce8614c80a3ed0cc9d91fcc286ea7534d75b0562ca5e3965cd6be11cd0507de",
  "prior_schema_types_sha256": "d23d54c85ead8e10bd6998b787f9d7f320096e333b6945df9de4ffe80668517d",
  "generated_baseline_types_sha256": "4fc8f6dc2ab5f776cce5212cf3729f2437570e653a945ef788a09ef157f194b3",
  "generated_candidate_types_sha256": "1baeda1d804123c882edadff6d31b922d183cb962d96d26d4e91956981ad032e",
  "generated_schema_delta": {
    "added": [
      "public.Functions.wk_public_release_catalogue_v1"
    ],
    "removed": [],
    "changed": []
  },
  "migration_ledger_sha256": "5031716002b3a1db06525b1a9d9c6df003e553d42512fb33f00c4608f44be96d",
  "table_acl_sha256": "19d2352cb1ac1ba1d2aac9b7fd1502c93ad44e272f9929a9172f8c0233401db2",
  "schema_receipt_sha256": "8d3b6fd7be0a74d27fe3a3b98e0e1bf3f38d979de0e0218efc96330ca0b2344e",
  "operator_reported_markers": [
    "GEN12_SCHEMA_PREFLIGHT=PASS",
    "GEN12_LOCAL_CRON_FENCE=PASS",
    "GEN12_EXACT_LOCAL_LEDGER=303/303",
    "GEN12_BASELINE_REPLAY=PASS",
    "GEN12_EXACT_LOCAL_LEDGER=304/304",
    "GEN12_CANDIDATE_REPLAY=PASS",
    "GEN12_TABLE_RLS_UNCHANGED=PASS",
    "GEN12_FUNCTION_AUTHORITY=PASS",
    "GEN12_REAL_SCHEMA_ROLE_READS=PASS",
    "GEN12_EXACT_SCHEMA_DELTA=PASS",
    "GEN12_SCHEMA_DOCKER_CLEANUP=PASS",
    "GEN12_SCHEMA_REPLAY=PASS",
    "PRODUCTION_SQL_APPLIED=NONE",
    "PROMOTION_AUTHORITY=NONE"
  ]
};
const GEN12_EVIDENCE_FILES = new Set(["docs/engineering/live-schema-baseline.json", "docs/engineering/replay-proofs/20261216115653_wk_public_release_catalogue_v1.sql.json", "scripts/control-plane/verify-offline-operator-replay-proof.mjs", "src/types/database.types.ts", "test/control-plane/migration-replay-contract.test.ts"]);
function validateGen12OfflineProof({proof,migrationFile,migrationSha256,baseMainSha}) {
  const expected=GEN12_OFFLINE_EXPECTED;
  const errors=[];
  if(migrationFile!==expected.migration_file || migrationSha256!==expected.migration_sha256 || baseMainSha!==expected.base_main_sha)
    errors.push("Gen12 exact migration/base mismatch");
  for(const [key,value] of Object.entries(expected)){
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value)) errors.push("Gen12 retained evidence mismatch: "+key);
  }
  if(Object.keys(proof??{}).some(key=>!Object.hasOwn(expected,key))) errors.push("Gen12 unexpected evidence field");
  return errors;
}
function validateGen12RepositoryDelta({changedActive,mergeBase,actualTypesSha256}) {
  const expected=GEN12_OFFLINE_EXPECTED, errors=[];
  const candidate=expected.replay_candidate_head_sha;
  if(JSON.stringify(changedActive.map(e=>[e.status,e.path]))!==JSON.stringify([["A",expected.migration_file]]))
    errors.push("Gen12 must bind exactly one added active migration");
  const tree=git(["rev-parse",candidate+"^{tree}"],{allowFailure:true});
  if(tree.status!==0||tree.stdout.trim()!==expected.replay_candidate_tree_sha)errors.push("Gen12 frozen tree mismatch");
  const prior=spawnSync("git",["show",candidate+":src/types/database.types.ts"],{maxBuffer:32*1024*1024});
  if(prior.status!==0||createHash("sha256").update(prior.stdout??Buffer.alloc(0)).digest("hex")!==expected.prior_schema_types_sha256)
    errors.push("Gen12 frozen types mismatch");
  if(actualTypesSha256!==expected.schema_types_sha256||createHash("sha256").update(readFileSync("src/types/database.types.ts")).digest("hex")!==expected.schema_types_sha256)
    errors.push("Gen12 generated declaration bytes mismatch");
  const added=git(["diff","--name-status",mergeBase,candidate,"--","supabase/migrations"],{allowFailure:true});
  if(added.status!==0||added.stdout.trim()!=="A\t"+expected.migration_file)errors.push("Gen12 frozen migration delta mismatch");
  for(const args of [["diff","--name-only",candidate,"--"],["diff","--name-only",candidate,"HEAD","--"]]){
    const drift=git(args,{allowFailure:true});
    if(drift.status!==0||drift.stdout.split(/\r?\n/).filter(Boolean).some(p=>!GEN12_EVIDENCE_FILES.has(p)))
      errors.push("Gen12 accepted product or migration source changed");
  }
  return errors;
}

const FIRST_PAINT_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "first_paint_catalogue_v1",
  "migration_file": "supabase/migrations/20261216142117_wk_public_release_catalogue_first_v1.sql",
  "migration_sha256": "8f13478b23dd5dbd4af2ee5fd958f6619f549400078f24f3ac2e1db7747d4d59",
  "base_main_sha": "a626c8b81cf4007e2dae496790d65450f17c5515",
  "replay_candidate_head_sha": "f56fd62c398514446644dd44d3e4c958bda1d6f3",
  "replay_candidate_tree_sha": "6b2cd33bb96f64eb8bab7fe6f98a0b9c546f9fdd",
  "candidate_commit_materialized_after_rehearsal": true,
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "production_mutation": false,
  "github_ci_claimed": false,
  "hosted_schema_generator_format_parity": "PREDICTED_FROM_PREVIOUS_HOSTED_FORMAT_NOT_VERIFIED",
  "authenticated_transport": "synthetic-local-sql-role",
  "hosted_browser_execution": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1488#issuecomment-7774772619",
  "verified_at": "2026-12-16T14:23:33.955654+00:00",
  "runner_file": "WAKILISHA-first-paint-governed.py",
  "runner_sha256": "693cc196660806a63527b5c007f400a435e1487fe3a1ef85c0d535263bf92ee8",
  "local_stack_id": "wkfirstpaint_7c433b6f92",
  "supabase_cli_version": "2.121.0",
  "schema_generator_version": "2.107.0",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "baseline_migration_count": 304,
  "schema_migration_count": 305,
  "schema_migration_head": "20261216142117",
  "schema_types_sha256": "44d13dbb27b91cf1e0545bd37ca420a9ea7c183b80b3876e25cf9eed17f7ff4b",
  "prior_schema_types_sha256": "9906400f2b3e0b88f49b296ac0a4bf63b6f6119131f8906f4fa2021391570b73",
  "generated_baseline_types_sha256": "1baeda1d804123c882edadff6d31b922d183cb962d96d26d4e91956981ad032e",
  "generated_candidate_types_sha256": "58df3cb6dcdc465af65665c424a92437f560ee7b339402f943ff9ba5cb74fd37",
  "proposed_local_types_sha256": "e721891ceab1da544cbd694578cda41befaf7ac7fc70e6ce0b1af966e7c9ccfb",
  "generated_schema_delta": {
    "added": [
      "public.Functions.wk_public_release_catalogue_first_v1"
    ],
    "removed": [],
    "changed": []
  },
  "migration_ledger_sha256": "cc638208372e6bb1783e0a1bf6eef72263f4ef0993bd1390998260beea11a492",
  "table_acl_sha256": "19d2352cb1ac1ba1d2aac9b7fd1502c93ad44e272f9929a9172f8c0233401db2",
  "schema_receipt_sha256": "6692bf085f40f0986769e88c9fa97979e34f9ca095ae5cc447430873503bc83c",
  "governed_receipt_sha256": "f7146c66d30d16c3dc49c166a2d2c0cf7963fd8292890ede619bc5a024f355b4",
  "release_patch_sha256": "f94ec5bda4543b3b2dfcbac831e69086a1639fdb7084025baf80cafa2701a1af",
  "operator_reported_markers": [
    "FIRST_PAINT_GOVERNED_PREFLIGHT=PASS",
    "FIRST_PAINT_LOCAL_CRON_FENCE=PASS",
    "FIRST_PAINT_EXACT_LOCAL_LEDGER=304/304",
    "FIRST_PAINT_BASELINE_REPLAY=PASS",
    "FIRST_PAINT_EXACT_LOCAL_LEDGER=305/305",
    "FIRST_PAINT_FULL_SCHEMA_REPLAY=PASS",
    "FIRST_PAINT_TABLE_RLS_UNCHANGED=PASS",
    "FIRST_PAINT_FUNCTION_AUTHORITY=PASS",
    "FIRST_PAINT_REAL_SCHEMA_ROLE_READS=PASS",
    "FIRST_PAINT_EXACT_SCHEMA_DELTA=PASS",
    "FIRST_PAINT_DOCKER_CLEANUP=PASS",
    "FIRST_PAINT_GOVERNED_LOCAL_ACCEPTANCE=PASS",
    "PRODUCTION_WRITES=NONE",
    "PROMOTION_AUTHORITY=NONE"
  ]
};
const FIRST_PAINT_SEAL_FILES = new Set(["docs/engineering/live-schema-baseline.json", "docs/engineering/replay-proofs/20261216142117_wk_public_release_catalogue_first_v1.sql.json", "scripts/control-plane/verify-offline-operator-replay-proof.mjs", "test/control-plane/migration-replay-contract.test.ts"]);

function validateFirstPaintProof({proof,migrationFile,migrationSha256,baseMainSha}) {
  const e=FIRST_PAINT_EXPECTED, errors=[];
  if(migrationFile!==e.migration_file || migrationSha256!==e.migration_sha256 || baseMainSha!==e.base_main_sha) errors.push("First-paint migration/base mismatch");
  for(const [key,value] of Object.entries(e)) if(JSON.stringify(proof?.[key])!==JSON.stringify(value)) errors.push("First-paint retained evidence mismatch: "+key);
  if(Object.keys(proof??{}).some(key=>!Object.hasOwn(e,key))) errors.push("First-paint unexpected evidence field");
  return errors;
}
// The original release_patch_sha256 is retained and checked in the exact
// operator proof. Its textual git diff serialization is NOT a portable object
// identity (e.g. core.abbrev changes index lines). Bind the immutable base,
// candidate, single-parent ancestry and complete changed-path inventory instead.
const FIRST_PAINT_BASE_TREE = "19197d7ad25450df9502bc9e0e5a9f629faa09a2";
const FIRST_PAINT_FROZEN_CHANGES = Object.freeze([
  [
    "M",
    "index.html"
  ],
  [
    "M",
    "public/wk-theme-bootstrap-v1.js"
  ],
  [
    "M",
    "scripts/performance/audit-admin-route-build-output.mjs"
  ],
  [
    "M",
    "scripts/performance/audit-admin-route-splitting.mjs"
  ],
  [
    "M",
    "scripts/performance/audit-public-route-splitting.mjs"
  ],
  [
    "M",
    "src/App.tsx"
  ],
  [
    "M",
    "src/pages/releases/page.tsx"
  ],
  [
    "M",
    "src/router/lazyPublic.tsx"
  ],
  [
    "M",
    "src/services/publicContent/client.ts"
  ],
  [
    "A",
    "src/services/publicContent/firstCatalogue.ts"
  ],
  [
    "M",
    "src/types/database.types.ts"
  ],
  [
    "A",
    "supabase/migrations/20261216142117_wk_public_release_catalogue_first_v1.sql"
  ]
]);
export function validateFirstPaintFrozenObjects({mergeBase,candidate}) {
  const e=FIRST_PAINT_EXPECTED, errors=[];
  if(mergeBase!==e.base_main_sha || candidate!==e.replay_candidate_head_sha)
    return ["First-paint exact base/candidate mismatch"];
  const read=(args)=>spawnSync("git",["--no-replace-objects",...args],{encoding:"utf8",maxBuffer:32*1024*1024});
  const baseTree=read(["rev-parse",mergeBase+"^{tree}"]);
  if(baseTree.status!==0||baseTree.stdout.trim()!==FIRST_PAINT_BASE_TREE) errors.push("First-paint base tree mismatch");
  const tree=read(["rev-parse",candidate+"^{tree}"]);
  if(tree.status!==0||tree.stdout.trim()!==e.replay_candidate_tree_sha) errors.push("First-paint frozen tree mismatch");
  const parents=read(["rev-list","--parents","-n","1",candidate]);
  if(parents.status!==0||parents.stdout.trim()!==candidate+" "+mergeBase) errors.push("First-paint frozen parent mismatch");
  const delta=read(["diff-tree","--no-commit-id","--name-status","--no-renames","--no-ext-diff","--no-textconv","-r","-z",mergeBase,candidate,"--"]);
  // Compare NUL-delimited status/path pairs as a set, even if diff.orderFile
  // changes presentation order. Reject missing, extra or duplicate pairs.
  const fields=(delta.stdout??"").split("\0");
  const pairs=[];
  const terminated=fields.pop()==="";
  for(let i=0;i<fields.length;i+=2) pairs.push([fields[i],fields[i+1]]);
  const canonical=pairs.sort((x,y)=>x[1]<y[1]?-1:x[1]>y[1]?1:0);
  if(delta.status!==0||!terminated||fields.length%2!==0||
    JSON.stringify(canonical)!==JSON.stringify(FIRST_PAINT_FROZEN_CHANGES))
    errors.push("First-paint frozen changed-path inventory mismatch");
  return errors;
}

function validateFirstPaintRepositoryDelta({changedActive,mergeBase,actualTypesSha256}) {
  const e=FIRST_PAINT_EXPECTED, errors=[], candidate=e.replay_candidate_head_sha;
  if(JSON.stringify(changedActive.map(x=>[x.status,x.path]))!==JSON.stringify([["A",e.migration_file]])) errors.push("First-paint must bind exactly one added migration");
  errors.push(...validateFirstPaintFrozenObjects({mergeBase,candidate}));
  const prior=spawnSync("git",["show",mergeBase+":src/types/database.types.ts"],{maxBuffer:32*1024*1024});
  if(prior.status!==0||createHash("sha256").update(prior.stdout??Buffer.alloc(0)).digest("hex")!==e.prior_schema_types_sha256) errors.push("First-paint prior types mismatch");
  if(actualTypesSha256!==e.schema_types_sha256||createHash("sha256").update(readFileSync("src/types/database.types.ts")).digest("hex")!==e.schema_types_sha256) errors.push("First-paint predicted type bytes mismatch");
  for(const args of [["diff","--name-only",candidate,"--"],["diff","--name-only",candidate,"HEAD","--"]]){
    const drift=git(args,{allowFailure:true});
    if(drift.status!==0||drift.stdout.split(/\r?\n/).filter(Boolean).some(p=>!FIRST_PAINT_SEAL_FILES.has(p))) errors.push("First-paint accepted source changed");
  }
  return errors;
}

// Exact #1493 local catalogue acceptance: genuine provider egress and local
// authenticated browser review, not a hosted Preview or GitHub Actions run.
const DISCOGRAPHY_EXPECTED = {
  "proof_mode": "offline_operator_clean_replay_v1",
  "proof_profile": "discography_catalogue_capacity_v1",
  "base_main_sha": "24d8c22723b13201470a19f8c513514db0e2a022",
  "migration_file": "supabase/migrations/20261217090239_registry_discography_catalogue_batch_authority_v1.sql",
  "migration_sha256": "dc2e2fb93d1810c2628e1a7dcfc276e9ac72b90deebfd318ed9671b2187ed547",
  "baseline_migration_count": 305,
  "candidate_migration_count": 306,
  "first_catalogue_count": 47,
  "second_catalogue_count": 46,
  "first_only_count": 1,
  "second_only_count": 0,
  "selected_release_only": true,
  "authenticated_browser_acceptance": true,
  "provider_egress": true,
  "production_mutation": false,
  "github_ci_claimed": false,
  "prior_schema_types_sha256": "44d13dbb27b91cf1e0545bd37ca420a9ea7c183b80b3876e25cf9eed17f7ff4b",
  "schema_types_sha256": "4655d6e06c0f9dd1c8ca30f81ccd3f370da7743196e965bffc75b5b74e673bbd",
  "generated_schema_delta": {
    "added": [
      "public.Functions.admin_validate_registry_discography_acquisition_v1"
    ],
    "removed": [],
    "changed": []
  },
  "candidate_file_sha256": {
    "scripts/control-plane/verify-registry-discography-authority.sql": "628c521b33da69083d97619b2b06dbd37671e02d221dae490fc2840a38658be7",
    "scripts/control-plane/verify-registry-discography-reviewed-admission-behavior.sql": "cfa12dfe4a174ccaa2937858aa0e16a9aa87a5e9e1ea05920cd4d3b1ab12cb1c",
    "scripts/control-plane/verify-registry-discography-runtime.mjs": "994bd157d47d45e582fb91f62a6f3c65d961903fcba539993d4c419e46eee8f5",
    "src/components/admin/registry/artist-discography/ArtistDiscographyIntakeDrawer.tsx": "9e1125c18b16d09c14c1d785ee2f14f3d642130520fe6e78d0676e7a0d9c3083",
    "src/services/registry/admin/discography.ts": "d4ae0939e769eab13d9abf398d8df5b6b000f42934e5098eb0e581157e02153b",
    "src/types/database.types.ts": "4655d6e06c0f9dd1c8ca30f81ccd3f370da7743196e965bffc75b5b74e673bbd",
    "supabase/functions/ingest-artist-discography/governedBroker.ts": "301aa0ef219223bdd6cff79fd388e2c14d37ee830de33b1f4444f7afdfe1c8a1",
    "supabase/functions/ingest-artist-discography/governedHandler.ts": "825fa370335c533efe726bef13509015353b61f546e70b49dc1c9f925adffbad",
    "supabase/functions/ingest-artist-discography/governedPlan.ts": "3b94fcc03b9f1f1d11441098086f0653f2ddbb96baed28e4ed115b7b20f7b969",
    "supabase/functions/registry-discography-provider-fetch/index.ts": "48088a22aa0d4dc41da549ef57adecff4984ed1291fcf69047972f66e047bb7e",
    "supabase/migrations/20261217090239_registry_discography_catalogue_batch_authority_v1.sql": "dc2e2fb93d1810c2628e1a7dcfc276e9ac72b90deebfd318ed9671b2187ed547"
  },
  "retained_evidence_sha256": {
    "replay.sh": "cd8f48d1ead059502c56129b4f340a65f347cdee10003cdc3f2f57cff5fa752a",
    "activate-runtime.sh": "675d572cf2e839d09cf8d3c273ee9ec6e735566c44b92d2aa68712fe9f5de6d2",
    "runtime-control.mjs": "7c64e75543e0bf702773cc179bc0d884455ca88de50425b4c9f3234401af44ac",
    "browser-acceptance.mjs": "9c5b96a51cace3787d9286c0f3a4465c4c420e2ffb022262921101e795842bdc",
    "mobile-layout-diagnostic.mjs": "34cbb183720a776e9a98bedc91c49573cdeebec525631eed48409075b57fe7e7",
    "browser-resume.mjs": "ed2b143db41d371061d83d70f1c209369832cc59a0f4ddd84efa03c887ffeab3",
    "baseline-actual.txt": "a62a79d72d9a181bcc4bab383cda504f619bac2b481bde2b9db5d82c367a9ce5",
    "candidate-actual.txt": "19f46d9ef6315995bcd7800d6c7cbd5cebcefecfe9169085531abbe055d87bc0",
    "baseline.types.ts": "62da4df278d8025ea9c9281131864a046f1b1ea3a1fa9b053765f4746105a26c",
    "candidate.types.ts": "9434103e83bf93957bc6f9eabe98960f196d2ce5eabd5a2ca76aa1beab9ffb49",
    "authority.log": "9646da1b8af35970d3ab2a0522bbfc68199b1c36975b309b39e27272f3e55620",
    "behavior.log": "6b5a204b007e32b57760160f86348b322177d081be345ea065364074e1af26f4",
    "browser-receipts.json": "7535dbf006adb14de696261383f20e8987ba206f181ef2bed0854a3d1b499",
    "browser-resume-receipts.json": "55f16f8b691c689236267c5c2d553fee41311a60651166f09716ba51a3685a96"
  },
  "replay_candidate_head_sha": "70ed295a77f72f87ea58da1dfef445e5c20f4f3c",
  "replay_candidate_tree_sha": "a3323af8df9a40cd2a57d1127e68e3ae5c785c50",
  "candidate_commit_materialized_after_rehearsal": true,
  "replay_environment": "supabase-local-unlinked",
  "hosted_preview_used": false,
  "hosted_browser_execution": false,
  "evidence_kind": "operator_pasted_terminal_output",
  "operator_receipt_url": "https://github.com/bjuta/wakilisha/pull/1493#issuecomment-7804557977",
  "verified_at": "2026-12-17T11:32:36Z",
  "verified_at_basis": "PR receipt recorded time",
  "local_stack_id": "wkdiscography-1797500532-5117",
  "local_api_port": 51418,
  "supabase_cli_version": "2.121.0",
  "node_major": 26,
  "authenticated_transport": "genuine-local-gotrue-jwt-edge-and-chromium",
  "hosted_schema_generator_format_parity": "UNVERIFIED_LOCAL_DELTA_ONLY",
  "baseline_replay": "pass",
  "candidate_apply": "pass",
  "verifier": "pass",
  "cleanup": "pass",
  "schema_migration_head": "20261217090239",
  "schema_migration_count": 306,
  "generated_baseline_types_sha256": "62da4df278d8025ea9c9281131864a046f1b1ea3a1fa9b053765f4746105a26c",
  "generated_candidate_types_sha256": "9434103e83bf93957bc6f9eabe98960f196d2ce5eabd5a2ca76aa1beab9ffb49",
  "runner_file": "browser-resume.mjs",
  "runner_sha256": "ed2b143db41d371061d83d70f1c209369832cc59a0f4ddd84efa03c887ffeab3",
  "verifier_file": "scripts/control-plane/verify-registry-discography-reviewed-admission-behavior.sql",
  "operator_reported_markers": [
    "WK_BASELINE_REPLAY=PASS (305)",
    "WK_CANDIDATE_REPLAY=PASS (306)",
    "REGISTRY_DISCOGRAPHY_AUTHORITY_V1_PASS",
    "REGISTRY_DISCOGRAPHY_CATALOGUE_AUTHORITY_PASS",
    "WK_DISCOGRAPHY_CATALOGUE_BATCH_AUTHORITY_PASS",
    "REGISTRY_DISCOGRAPHY_REVIEWED_ADMISSION_BEHAVIOR_ROLLED_BACK_CLEAN",
    "WK_RUNTIME_MIGRATION_LEDGER=PASS (306)",
    "WK_REAL_AUTH_AND_CAPABILITY=PASS",
    "WK_SURAJ_DISCOVERED=47",
    "WK_SURAJ_ACQUIRED=47",
    "WK_SURAJ_DISCOVERED=46",
    "WK_SURAJ_ACQUIRED=46",
    "WK_BOUNDED_BATCHES=5",
    "WK_NO_UNREVIEWED_CANONICAL_WRITES=PASS",
    "WK_MOBILE_STABLE_LAYOUT=PASS",
    "WK_DESKTOP_AND_MOBILE_PREVIEW=PASS",
    "WK_EDGE_APPLY_HTTP=200",
    "WK_SELECTED_RELEASE_ONLY=PASS",
    "WK_DISCOGRAPHY_BROWSER_ACCEPTANCE=PASS",
    "WK_DISCOGRAPHY_DISPOSABLE_CLEANUP=PASS",
    "WK_EXACT_TESTED_CANDIDATE=PASS"
  ]
};
const DISCOGRAPHY_SEAL_FILES = new Set([
  "docs/engineering/replay-proofs/20261217090239_registry_discography_catalogue_batch_authority_v1.sql.json",
  "docs/engineering/live-schema-baseline.json",
  "scripts/control-plane/verify-offline-operator-replay-proof.mjs",
  "test/control-plane/migration-replay-contract.test.ts",
  "test/ui-browser/interaction-primitives.spec.ts"
]);
// The post-rehearsal CI fixture alone is reconciled to the tested discovery/acquisition contract.
const DISCOGRAPHY_BROWSER_FIXTURE_SHA256="36719a129bf37de708f938509ae6f018f9332249b867b73df3319a13eb4178c5";
function validateDiscographyOfflineProof({proof,migrationFile,migrationSha256,baseMainSha}){
  const e=DISCOGRAPHY_EXPECTED, errors=[];
  if(migrationFile!==e.migration_file||migrationSha256!==e.migration_sha256||baseMainSha!==e.base_main_sha)
    errors.push("Discography exact migration/base mismatch");
  for(const [key,value] of Object.entries(e)){
    if(JSON.stringify(proof?.[key])!==JSON.stringify(value))
      errors.push("Discography retained evidence mismatch: "+key);
  }
  if(Object.keys(proof??{}).some(key=>!Object.hasOwn(e,key)))
    errors.push("Discography unexpected evidence field");
  return errors;
}

export function validateDiscographyFrozenObjects({mergeBase,candidate}){
  const e=DISCOGRAPHY_EXPECTED, errors=[];
  if(mergeBase!==e.base_main_sha||candidate!==e.replay_candidate_head_sha)
    return ["Discography frozen commit/base mismatch"];
  const identity=git(["rev-list","--parents","-n","1",candidate],{allowFailure:true});
  const tree=git(["rev-parse",candidate+"^{tree}"],{allowFailure:true});
  if(identity.status!==0||identity.stdout.trim()!==candidate+" "+mergeBase||
     tree.status!==0||tree.stdout.trim()!==e.replay_candidate_tree_sha)
    errors.push("Discography frozen parent/tree mismatch");
  const delta=git(["diff","--name-status",mergeBase,candidate,"--"],{allowFailure:true});
  const expected=Object.keys(e.candidate_file_sha256).map(file=>(file===e.migration_file?"A":"M")+"\t"+file).sort();
  if(delta.status!==0||JSON.stringify(delta.stdout.split(/\r?\n/).filter(Boolean).sort())!==JSON.stringify(expected))
    errors.push("Discography frozen candidate inventory mismatch");
  for(const [file,digest] of Object.entries(e.candidate_file_sha256)){
    const original=spawnSync("git",["show",candidate+":"+file],{maxBuffer:32*1024*1024});
    if(original.status!==0||createHash("sha256").update(original.stdout??Buffer.alloc(0)).digest("hex")!==digest)
      errors.push("Discography frozen file mismatch: "+file);
  }
  const prior=spawnSync("git",["show",mergeBase+":src/types/database.types.ts"],{maxBuffer:32*1024*1024});
  if(prior.status!==0||createHash("sha256").update(prior.stdout??Buffer.alloc(0)).digest("hex")!==e.prior_schema_types_sha256)
    errors.push("Discography prior schema types mismatch");
  return errors;
}

function validateDiscographyRepositoryDelta({changedActive,mergeBase,actualTypesSha256}){
  const e=DISCOGRAPHY_EXPECTED, candidate=e.replay_candidate_head_sha;
  const errors=validateDiscographyFrozenObjects({mergeBase,candidate});
  if(JSON.stringify(changedActive.map(x=>[x.status,x.path]))!==JSON.stringify([["A",e.migration_file]]))
    errors.push("Discography must bind exactly one added migration");
  for(const [file,digest] of Object.entries(e.candidate_file_sha256)){
    try {
      if(createHash("sha256").update(readFileSync(file)).digest("hex")!==digest)
        errors.push("Discography current candidate file mismatch: "+file);
    } catch {
      errors.push("Discography current candidate file missing: "+file);
    }
  }
  if(actualTypesSha256!==e.schema_types_sha256)
    errors.push("Discography schema types changed after acceptance");
  try {
    if(createHash("sha256").update(readFileSync("test/ui-browser/interaction-primitives.spec.ts")).digest("hex")!==DISCOGRAPHY_BROWSER_FIXTURE_SHA256)
      errors.push("Discography post-acceptance browser fixture changed");
  } catch {
    errors.push("Discography post-acceptance browser fixture missing");
  }
  for(const args of [["diff","--name-only",candidate,"--"],["diff","--name-only",candidate,"HEAD","--"]]){
    const drift=git(args,{allowFailure:true});
    if(drift.status!==0||drift.stdout.split(/\r?\n/).filter(Boolean).some(file=>!DISCOGRAPHY_SEAL_FILES.has(file)))
      errors.push("Discography accepted source changed after acceptance");
  }
  return errors;
}

export function validateOfflineOperatorReplayProof({
  proof,migrationFile,migrationSha256,baseMainSha,
}){
  if(migrationFile===DISCOGRAPHY_EXPECTED.migration_file||proof?.proof_profile===DISCOGRAPHY_EXPECTED.proof_profile)
    return validateDiscographyOfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(migrationFile===FIRST_PAINT_EXPECTED.migration_file||proof?.proof_profile===FIRST_PAINT_EXPECTED.proof_profile)
    return validateFirstPaintProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(migrationFile===GEN12_OFFLINE_EXPECTED.migration_file||proof?.proof_profile===GEN12_OFFLINE_EXPECTED.proof_profile)
    return validateGen12OfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(ARTIST1479_MIGRATIONS.includes(migrationFile)||proof?.proof_profile===ARTIST1479_EXPECTED.proof_profile)
    return validateArtist1479OfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(REPORTING1471_MIGRATIONS.includes(migrationFile)||proof?.proof_profile===REPORTING1471_OFFLINE_EXPECTED.proof_profile)
    return validateReporting1471OfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(migrationFile===CHARTS1472_OFFLINE_EXPECTED.migration_file||proof?.proof_profile===CHARTS1472_OFFLINE_EXPECTED.proof_profile)
    return validateCharts1472OfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(migrationFile===AUTHOR_OFFLINE_EXPECTED.migration_file||proof?.proof_profile===AUTHOR_OFFLINE_EXPECTED.proof_profile)
    return validateAuthorOfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  if(migrationFile===ROUTE_REPAIR_MIGRATION||proof?.proof_profile===ROUTE_REPAIR_OFFLINE_PROFILE)
    return validateRouteRepairOfflineProof({proof,migrationFile,migrationSha256,baseMainSha});
  const errors=[];
  if(!isOfflineOperatorReplayProof(proof))errors.push("offline proof mode invalid");
  if(proof?.migration_file!==migrationFile ||
     !/^supabase\/migrations\/\d{14}_[\w-]+\.sql$/.test(migrationFile))
    errors.push("offline migration path mismatch");
  if(proof?.migration_sha256!==migrationSha256 ||
     !HEX64.test(proof?.migration_sha256??""))
    errors.push("offline migration digest mismatch");
  if(!HEX40.test(baseMainSha??"") || proof?.base_main_sha!==baseMainSha)
    errors.push("offline merge base mismatch");
  if(!HEX40.test(proof?.replay_candidate_head_sha??""))
    errors.push("offline tested commit missing");
  if(proof?.replay_environment!=="supabase-local-unlinked" ||
     proof?.hosted_preview_used!==false ||
     proof?.production_mutation!==false ||
     proof?.provider_egress!==false)
    errors.push("offline isolation or no-egress assertion invalid");
  if(proof?.evidence_kind!=="operator_pasted_terminal_output" ||
     !OWNER_RECEIPT.test(proof?.operator_receipt_url??"") ||
     !Number.isFinite(Date.parse(proof?.verified_at??"")))
    errors.push("offline owner-reported evidence identity invalid");
  if(!/^wk100_[a-z0-9_-]+\.sh$/.test(proof?.runner_file??"") ||
     !HEX64.test(proof?.runner_sha256??""))
    errors.push("offline runner artifact identity mismatch");
  if(!/^wk100accept[0-9a-f]{10}$/.test(proof?.local_stack_id??"") ||
     !Number.isInteger(proof?.local_api_port) ||
     proof.local_api_port<20000 || proof.local_api_port>64000 ||
     proof?.supabase_cli_version!=="2.121.0" ||
     proof?.node_major!==22)
    errors.push("offline tested environment identity mismatch");
  if(proof?.github_ci_claimed!==false ||
     proof?.workflow_run_id!=null ||
     proof?.workflow_conclusion!=null ||
     proof?.workflow_event!=null)
    errors.push("offline proof must never claim GitHub CI");
  if(!Array.isArray(proof?.operator_reported_markers) ||
     proof.operator_reported_markers.length!==OFFLINE_REQUIRED_MARKERS.length ||
     !OFFLINE_REQUIRED_MARKERS.every((marker,i)=>proof.operator_reported_markers[i]===marker))
    errors.push("offline required operator markers missing or reordered");
  if(proof?.baseline_replay!=="pass" ||
     proof?.candidate_apply!=="pass" ||
     proof?.verifier!=="pass" ||
     proof?.cleanup!=="pass")
    errors.push("offline replay or cleanup must pass");
  if(!HEX64.test(proof?.schema_types_sha256??"") ||
     !Number.isInteger(proof?.schema_migration_count) ||
     proof.schema_migration_count<1 ||
     proof?.schema_migration_head!==path.basename(migrationFile).slice(0,14))
    errors.push("offline type and migration head mismatch");
  return errors;
}

export function validateOfflineOperatorReplayRepositoryState({
  changedActive,proofs,mergeBase,baseline,migrations,
  latestMigration,actualTypesSha256,
}){
  const errors=[];
  const offline=changedActive.filter(entry=>
    entry.status!=="D" && isOfflineOperatorReplayProof(proofs.get(entry.path)));
  const latestEntry=changedActive.at(-1);
  const latest=proofs.get(latestEntry?.path);
  const reporting=latest?.proof_profile===REPORTING1471_OFFLINE_EXPECTED.proof_profile;
  if(latest?.proof_profile===ARTIST1479_EXPECTED.proof_profile){
    errors.push(...validateArtist1479RepositoryState(changedActive,proofs,mergeBase));
    if(offline.length!==2)errors.push("Artist #1479 requires both offline receipts");
    if(errors.length)return errors;
  }else if(reporting){
    errors.push(...validateReporting1471OfflinePair(changedActive,proofs));
    if(offline.length!==2)errors.push("reporting requires both offline receipts");
    if(errors.length)return errors;
    const frozen=REPORTING1471_OFFLINE_EXPECTED.replay_candidate_head_sha;
    const added=git(["diff","--name-status",mergeBase,frozen,"--","supabase/migrations"],{allowFailure:true});
    if(added.status!==0||added.stdout.trim()!==REPORTING1471_MIGRATIONS.map(p=>"A\t"+p).join("\n"))
      errors.push("reporting offline baseline migrations changed");
    // This receipt seals the entire tested product tree. Only the known
    // receipt, baseline and verifier/test files may be added/edited afterward.
    const drift=git(["diff","--name-only",frozen,"--"],{allowFailure:true});
    if(drift.status!==0||drift.stdout.split(/\r?\n/).filter(Boolean).some(p=>!REPORTING1471_EVIDENCE_FILES.has(p)))
      errors.push("reporting source or migration bytes changed after acceptance");
    const committedDrift=git(["diff","--name-only",frozen,"HEAD","--"],{allowFailure:true});
    if(committedDrift.status!==0||committedDrift.stdout.split(/\r?\n/).filter(Boolean).some(p=>!REPORTING1471_EVIDENCE_FILES.has(p)))
      errors.push("reporting committed candidate changed after acceptance");
    for(const file of REPORTING1471_MIGRATIONS){
      const at=git(["rev-parse",frozen+":"+file],{allowFailure:true});
      const now=git(["hash-object",file],{allowFailure:true});
      const bytes=git(["show",frozen+":"+file],{allowFailure:true});
      if(at.status!==0||now.status!==0||at.stdout.trim()!==now.stdout.trim()||bytes.status!==0||
        createHash("sha256").update(bytes.stdout).digest("hex")!==REPORTING1471_OFFLINE_EXPECTED.paired_migration_sha256[file])
        errors.push("reporting offline migration bytes changed: "+file);
    }
  }else if(offline.length!==1 || !isOfflineOperatorReplayProof(latest)){
    errors.push("offline proof must bind one latest changed active migration");
    return errors;
  }
  const candidate=latest.replay_candidate_head_sha;
  if(git(["merge-base","--is-ancestor",candidate,"HEAD"],{allowFailure:true}).status!==0)
    errors.push("offline tested commit is not an ancestor of current HEAD");
  if(git(["merge-base","--is-ancestor",mergeBase,candidate],{allowFailure:true}).status!==0)
    errors.push("offline tested commit predates the merge base");
  const atCandidate=git(["rev-parse",candidate+":"+latestEntry.path],{allowFailure:true});
  const atHead=git(["hash-object",latestEntry.path],{allowFailure:true});
  if(atCandidate.status!==0 || atHead.status!==0 ||
     atCandidate.stdout.trim()!==atHead.stdout.trim())
    errors.push("offline migration bytes changed after acceptance");
  const typesAtCandidate=git(["rev-parse",candidate+":src/types/database.types.ts"],{allowFailure:true});
  const typesAtHead=git(["hash-object","src/types/database.types.ts"],{allowFailure:true});
  if(latest.proof_profile===DISCOGRAPHY_EXPECTED.proof_profile){
    errors.push(...validateDiscographyRepositoryDelta({changedActive,mergeBase,actualTypesSha256}));
    if(typesAtCandidate.status!==0||typesAtHead.status!==0||typesAtCandidate.stdout.trim()!==typesAtHead.stdout.trim()) errors.push("Discography frozen types changed");
  }else if(latest.proof_profile===FIRST_PAINT_EXPECTED.proof_profile){
    errors.push(...validateFirstPaintRepositoryDelta({changedActive,mergeBase,actualTypesSha256}));
    if(typesAtCandidate.status!==0 || typesAtHead.status!==0 || typesAtCandidate.stdout.trim()!==typesAtHead.stdout.trim()) errors.push("First-paint frozen types changed");
  }else if(latest.proof_profile===GEN12_OFFLINE_EXPECTED.proof_profile){
    errors.push(...validateGen12RepositoryDelta({changedActive,mergeBase,actualTypesSha256}));
  }else if(typesAtCandidate.status!==0 || typesAtHead.status!==0 ||
     typesAtCandidate.stdout.trim()!==typesAtHead.stdout.trim())
    errors.push("offline database types changed after acceptance");
  const candidateNames=git(["ls-tree","-r","--name-only",candidate,"--","supabase/migrations"],
    {allowFailure:true}).stdout.split(/\r?\n/).filter(v=>v.endsWith(".sql"))
    .map(v=>path.basename(v)).sort();
  if(JSON.stringify(candidateNames)!==JSON.stringify(migrations))
    errors.push("offline active migration filename set changed after acceptance");
  // Earlier PR migrations may retain authentic disposable_ci receipts.
  // Their original tested SQL/types must remain immutable even though the
  // newer offline proof adds later migrations to the active filename set.
  for(const entry of changedActive){
    const prior=proofs.get(entry.path);
    if(prior?.proof_mode!=="disposable_ci_clean_replay_v1")continue;
    const tested=prior.replay_candidate_head_sha;
    if(!HEX40.test(tested??"") ||
       git(["merge-base","--is-ancestor",tested,"HEAD"],{allowFailure:true}).status!==0){
      errors.push("historical CI source commit is not an ancestor of current HEAD");
      continue;
    }
    const original=git(["rev-parse",tested+":"+entry.path],{allowFailure:true});
    const current=git(["hash-object",entry.path],{allowFailure:true});
    if(original.status!==0 || current.status!==0 ||
       original.stdout.trim()!==current.stdout.trim())
      errors.push(entry.path+": historically CI-accepted migration bytes changed");
    const originalTypes=git(["rev-parse",tested+":src/types/database.types.ts"],
      {allowFailure:true});
    const currentTypes=git(["hash-object","src/types/database.types.ts"],
      {allowFailure:true});
    if(originalTypes.status!==0 || currentTypes.status!==0 ||
       originalTypes.stdout.trim()!==currentTypes.stdout.trim())
      errors.push("historical CI-tested database types changed after acceptance");
    // Only additive migrations are permitted after a historical accepted
    // snapshot. Modifying or deleting prior SQL would require a new proof.
    const changes=git(["diff","--name-status",tested,"HEAD","--","supabase/migrations"],
      {allowFailure:true});
    if(changes.status!==0 || changes.stdout.split(/\r?\n/)
       .filter(Boolean).some(line=>!/^A\t(?:supabase\/migrations\/)\d{14}_[\w-]+\.sql$/.test(line)))
      errors.push("historical CI migration set changed non-additively");
  }
  if(latest.proof_profile===AUTHOR_OFFLINE_EXPECTED.proof_profile){
    const expected=AUTHOR_OFFLINE_EXPECTED;
    const added=git(["diff","--name-status",mergeBase,candidate,"--","supabase/migrations"],{allowFailure:true});
    if(added.status!==0||added.stdout.trim()!=="A\t"+expected.migration_file)
      errors.push("author offline baseline migrations changed");
    const migrationDrift=git(["diff","--name-only",candidate,"HEAD","--","supabase/migrations"],{allowFailure:true});
    if(migrationDrift.status!==0||migrationDrift.stdout.trim())errors.push("author offline replay ledger bytes changed after acceptance");
    const verifierAt=git(["rev-parse",candidate+":"+expected.verifier_file],{allowFailure:true});
    const verifierNow=git(["hash-object",expected.verifier_file],{allowFailure:true});
    if(verifierAt.status!==0||verifierNow.status!==0||verifierAt.stdout.trim()!==expected.committed_verifier_git_blob_sha||verifierNow.stdout.trim()!==expected.committed_verifier_git_blob_sha)
      errors.push("author offline committed statement verifier changed after acceptance");
  }
  if(latest.proof_profile===ROUTE_REPAIR_OFFLINE_PROFILE){
    for(const [file,digest] of Object.entries(ROUTE_REPAIR_FILES)){
      const then=git(["show",candidate+":"+file],{allowFailure:true});
      const now=git(["hash-object",file],{allowFailure:true});
      const at=git(["rev-parse",candidate+":"+file],{allowFailure:true});
      if(then.status!==0||at.status!==0||now.status!==0||at.stdout.trim()!==now.stdout.trim()||
         createHash("sha256").update(then.stdout).digest("hex")!==digest)
        errors.push("route repair acceptance bytes changed: "+file);
    }
  }
  if(latest.proof_profile===CHARTS1472_OFFLINE_EXPECTED.proof_profile){
    const expected=CHARTS1472_OFFLINE_EXPECTED;
    const added=git(["diff","--name-status",mergeBase,candidate,"--","supabase/migrations"],{allowFailure:true});
    if(added.status!==0||added.stdout.trim()!=="A\t"+expected.migration_file)
      errors.push("Charts #1472 baseline migrations changed");
    const migrationDrift=git(["diff","--name-only",candidate,"HEAD","--","supabase/migrations"],{allowFailure:true});
    if(migrationDrift.status!==0||migrationDrift.stdout.trim())
      errors.push("Charts #1472 migration bytes changed after acceptance");
    for(const [file,blob] of Object.entries(expected.acceptance_file_git_blobs)){
      const tested=git(["rev-parse",candidate+":"+file],{allowFailure:true});
      const current=git(["hash-object",file],{allowFailure:true});
      if(tested.status!==0||current.status!==0||tested.stdout.trim()!==blob||current.stdout.trim()!==blob)
        errors.push("Charts #1472 acceptance bytes changed: "+file);
    }
  }
  const seal=baseline.schemaSeal??{};
  if(seal.mode!==OFFLINE_OPERATOR_SCHEMA_SEAL_MODE ||
     seal.sourceProjectRef!==OFFLINE_OPERATOR_SOURCE ||
     seal.baseMainSha!==mergeBase ||
     seal.replayCandidateHeadSha!==candidate ||
     seal.operatorReceiptUrl!==latest.operator_receipt_url ||
     seal.migrationHead!==latest.schema_migration_head ||
     baseline.typesSha256!==actualTypesSha256 ||
     latest.schema_types_sha256!==actualTypesSha256 ||
     baseline.migrationCount!==migrations.length ||
     latest.schema_migration_count!==migrations.length ||
     baseline.latestMigration!==latestMigration ||
     latestMigration!==path.basename(latestEntry.path) ||
     seal.workflowRunId!=null)
    errors.push("offline operator schema seal does not bind exact tested migration, types and receipt");
  return errors;
}
