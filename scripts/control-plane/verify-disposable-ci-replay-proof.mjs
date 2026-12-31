import crypto from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const DISPOSABLE_CI_REPLAY_PROOF_MODE = "disposable_ci_clean_replay_v1";
export const DISPOSABLE_CI_SCHEMA_SEAL_MODE = "disposable_ci";
export const DISPOSABLE_CI_SOURCE = "unlinked-local-ci";
const MIGRATIONS_DIR = "supabase/migrations";
const TYPE_FILE = "src/types/database.types.ts";
const WORKFLOW = "WK100 Disposable SQL Concurrency and Signed-in Storage ACL";
export const CHARTS2_CI_REPLAY_PROOF_MODE = "charts2_disposable_ci_clean_replay_v1";
const CHARTS2_CI_WORKFLOW = "MIZIZI Slice 1 Disposable PostgreSQL Proof";
const CHARTS2_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CHARTS2_LOCAL_PRIVATE_EVIDENCE_DB_SECURITY=PASS",
  "WK_CHARTS2_LOCAL_PRIVATE_EVIDENCE_ROLLBACK=PASS",
  "WK_CHARTS2_LOCAL_PRIVATE_EVIDENCE_SQL=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
]);
// Terms foundation uses the existing MIZIZI workflow but has its own
// migration-specific SQL and real Auth evidence; never reuse Charts markers.
export const TERMS_CI_REPLAY_PROOF_MODE = "terms_disposable_ci_clean_replay_v1";
const TERMS_MIGRATION = "supabase/migrations/20261208204026_terms_versioned_acceptance_v1.sql";
export const TERMS_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_TERMS_ACCEPTANCE_ACL_READ_ONLY=PASS",
  "WK_TERMS_ACCEPTANCE_DISPOSABLE_SQL=PASS",
  "WK_TERMS_INACTIVE_EMPTY_STATE=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
  "WK_CI_AUTH_NO_REMOTE_TARGET=PASS",
  "WK_CI_LOCAL_GOTRUE_REST_MIGRATION_REPLAY=PASS",
  "WK_TERMS_REAL_AUTH_EMPTY_EXACT_LEDGER=PASS",
  "WK_TERMS_REAL_SIGNUP_AND_PASSWORD_SESSIONS=PASS",
  "WK_TERMS_REAL_PASSWORDLESS_NEW_ACCOUNT=PASS",
  "WK_TERMS_REAL_SIGNUP_PASSWORD_MAGIC_LINK_SESSIONS=PASS",
  "WK_TERMS_REAL_POSTGREST_RECEIPT_AND_DENIAL=PASS",
  "WK_TERMS_REAL_RETURNING_RECEIPT=PASS",
  "WK_TERMS_AUTH_FIXTURES_REQUIRE_STACK_CLEANUP=PASS",
  "WK_CI_LOCAL_AUTH_USERS_MEMBERSHIPS_AND_VOLUMES_DESTROYED=PASS",
]);
// SEO uses the existing SQL worker job with a same-generator schema delta.
// Its separately reported local behavior acceptance is not claimed as CI.
export const SEO_CI_REPLAY_PROOF_MODE = "seo_disposable_ci_clean_replay_v1";
const SEO_MIGRATION = "supabase/migrations/20261210141458_seo_governed_publication_evidence.sql";
export const SEO_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "SEO_CI_EXACT_BASELINE_LEDGER=PASS",
  "SEO_CI_EXACT_CANDIDATE_LEDGER_AND_SCHEMA_DELTA=PASS",
  "SEO_EVIDENCE_ACL_AND_REPLAY=PASS",
  "SEO_EVIDENCE_TRANSACTION_FENCE=PASS",
  "SEO_EVIDENCE_READ_ONLY_FENCE=PASS",
  "SEO_EVIDENCE_APPLICATION_ROLE_DENIAL=PASS",
  "SEO_CI_CANDIDATE_PRIVATE_EVIDENCE_SQL=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
]);
export const REGISTRY_CI_REPLAY_PROOF_MODE = "registry_reviewed_distinct_disposable_ci_clean_replay_v1";
const REGISTRY_MIGRATION = "supabase/migrations/20261211142702_reviewed_distinct_recording_slug_planner.sql";
export const REGISTRY_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "REGISTRY_CI_EXACT_BASELINE_LEDGER=PASS",
  "REGISTRY_CI_EXACT_CANDIDATE_LEDGER=PASS",
  "REGISTRY_CI_PUBLIC_EDITORIAL_TYPES_UNCHANGED=PASS",
  "REGISTRY_CI_PLANNER_VERIFIER=PASS",
  "REGISTRY_BEHAVIOR_UNREVIEWED_REFUSED=PASS",
  "REGISTRY_BEHAVIOR_PROJECT_AND_SLUG_DENIAL=PASS",
  "REGISTRY_BEHAVIOR_TERMINAL_PAYLOAD=PASS",
  "REGISTRY_BEHAVIOR_RECORDED_DECISION_AND_GRANT=PASS",
  "REGISTRY_BEHAVIOR_STALE_EVIDENCE_REFUSED=PASS",
  "REGISTRY_BEHAVIOR_EXECUTOR_VERIFIER_AND_PRESERVATION=PASS",
  "REGISTRY_BEHAVIOR_REVIEW_FINALIZATION=PASS",
  "REGISTRY_BEHAVIOR_IDEMPOTENT_REPLAY=PASS",
  "REGISTRY_BEHAVIOR_ROLLBACK=PASS",
  "REGISTRY_CI_EXACT_REVIEWED_BEHAVIOR=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS"
]);
// The two SEO transport migrations were verified in ONE 292 -> 294 replay.
// Both receipts disclose the final ledger, not a separate 293 CI replay.
export const SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE = "seo_public_rows_paired_disposable_ci_clean_replay_v1";
const SEO_PUBLIC_ROWS_PAIR = Object.freeze({
  "supabase/migrations/20261212060230_seo_governed_public_rows_v1.sql": "3ac5490df10508af00a4a834d04f1c8b0098c4c6f02bee9abfbc5997acad336e",
  "supabase/migrations/20261212064201_seo_chart_read_transport_v1.sql": "f30eac40c2e4868dac109b85ce79759c25d242a685d8596338172a2a61a51179",
});
const SEO_PUBLIC_ROWS_FINAL_HEAD = "20261212064201";
const SEO_PUBLIC_ROWS_TYPES = "897114340d2d7d83f9fc368739b3fb42c9d6e55dafe48651944b3d780bd85fcd";
const SEO_PUBLIC_ROWS_BASE = "51ae20f1103faf59981f170fd241b496ac5a0dfe";
const SEO_PUBLIC_ROWS_REPLAY_HEAD = "60823cbc3354d398569be567e20d5103e3b55e11";
const SEO_PUBLIC_ROWS_RUN = 48993645458;
const SEO_PUBLIC_ROWS_RUNNER = "scripts/acceptance/run-seo-governed-evidence-ci.sh";
const SEO_PUBLIC_ROWS_WORKFLOW = ".github/workflows/mizizi-slice1-disposable-postgres.yml";
const SEO_PUBLIC_ROWS_RUNNER_BLOB = "5861e827fd21b2e029b143b4fb66b14add2af7be";
const SEO_PUBLIC_ROWS_WORKFLOW_BLOB = "12b1d7e3cfdfaea13c21e613630048626a026281";
export const SEO_PUBLIC_ROWS_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "SEO_CI_EXACT_LEDGER=290",
  "SEO_CI_EXACT_LEDGER=292",
  "SEO_EVIDENCE_ACL_AND_REPLAY=PASS",
  "SEO_EVIDENCE_TRANSACTION_FENCE=PASS",
  "SEO_EVIDENCE_READ_ONLY_FENCE=PASS",
  "SEO_EVIDENCE_APPLICATION_ROLE_DENIAL=PASS",
  "SEO_CI_EXACT_LEDGER=294",
  "GENERATED_SCHEMA_DELTA_COUNTS={\"added\":1,\"removed\":0,\"changed\":0}",
  "GENERATED_SCHEMA_EXACT_FUNCTION_DELTA=PASS",
  "SEO_CI_SAME_GENERATOR_EXACT_FUNCTION_DELTA=PASS",
  "SEO_EVIDENCE_ACL_AND_REPLAY=PASS",
  "SEO_EVIDENCE_TRANSACTION_FENCE=PASS",
  "SEO_EVIDENCE_READ_ONLY_FENCE=PASS",
  "SEO_EVIDENCE_APPLICATION_ROLE_DENIAL=PASS",
  "SEO_CI_CANDIDATE_PUBLIC_ROWS_AND_CHART_TRANSPORT=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
  "WK_CI_AUTH_NO_REMOTE_TARGET=PASS",
  "WK_CI_LOCAL_GOTRUE_REST_MIGRATION_REPLAY=PASS",
  "WK_CI_LOCAL_AUTH_USERS_MEMBERSHIPS_AND_VOLUMES_DESTROYED=PASS"
]);
export const SEO_STATEMENT_CI_REPLAY_PROOF_MODE="seo_managed_statement_disposable_ci_clean_replay_v1";
const SEO_STATEMENT_MIGRATION="supabase/migrations/20261213052147_seo_managed_statement_snapshot_v1.sql";
const SEO_STATEMENT_SHA="dec76f15f04df3acebe4aeb01c090c7273707f0696f143ff3a3bbfeea99db851";
const SEO_STATEMENT_HEAD="20261213052147";
export const SEO_STATEMENT_CI_MARKERS=Object.freeze([
  ...SEO_PUBLIC_ROWS_CI_MARKERS.slice(0,16),
  "SEO_CI_EXACT_LEDGER=295",
  "SEO_CI_STATEMENT_PUBLIC_EDITORIAL_TYPES_UNCHANGED=PASS",
  "SEO_CI_STATEMENT_ACL_AND_FENCES=PASS",
  "SEO_CI_STATEMENT_PROJECTION_REPLAY=PASS",
  "SEO_CI_STATEMENT_CONCURRENT_MEDIA_FENCE=PASS",
  "SEO_CI_STATEMENT_CLONE_CLEANUP=PASS",
  ...SEO_PUBLIC_ROWS_CI_MARKERS.slice(16),
]);
export function validateSeoPublicRowsPair(changedActive, proofs) {
  const expected=Object.keys(SEO_PUBLIC_ROWS_PAIR);
  if (!changedActive.some(entry=>Object.hasOwn(SEO_PUBLIC_ROWS_PAIR,entry.path))) return [];
  const statement=changedActive.length===3&&changedActive[2]?.path===SEO_STATEMENT_MIGRATION&&proofs.get(SEO_STATEMENT_MIGRATION)?.proof_mode===SEO_STATEMENT_CI_REPLAY_PROOF_MODE;
  if ((!statement&&changedActive.length!==expected.length) ||
      !expected.every((file,i)=>changedActive[i]?.path===file &&
        proofs.get(file)?.proof_mode===SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE))
    return ["SEO public rows CI requires the exact two-migration paired replay"];
  const pair=expected.map(file=>proofs.get(file));
  for (const key of ["base_main_sha","replay_candidate_head_sha","workflow_run_id",
      "schema_types_sha256","schema_migration_count","schema_migration_head","schema_artifact_id",
      "schema_artifact_digest","verified_at"]) {
    if (pair[0][key]!==pair[1][key]) return ["SEO public rows paired replay evidence disagrees: "+key];
  }
  return [];
}
export const RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE = "recording_research_disposable_ci_clean_replay_v1";
const RECORDING_RESEARCH_MIGRATION = "supabase/migrations/20261217214923_mizizi_recording_research_evidence_v1.sql";
const RECORDING_RESEARCH_WORKFLOW = "MIZIZI Recording Research Focused Checks";
const RECORDING_RESEARCH_WORKFLOW_FILE = ".github/workflows/mizizi-recording-focused.yml";
const RECORDING_RESEARCH_VERIFIER = "scripts/acceptance/mizizi-recording-evidence-disposable-ci.sql";
export const RECORDING_RESEARCH_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=306",
  "WK_RECORDING_EXACT_LEDGER=307",
  "WK_RECORDING_PUBLIC_EDITORIAL_TYPES_UNCHANGED=PASS",
  "WK_RECORDING_STALE_CASE_REJECTED=PASS",
  "WK_RECORDING_UNRELATED_PROVIDER_REJECTED=PASS",
  "WK_RECORDING_EVIDENCE_RECEIPT=PASS",
  "WK_RECORDING_PRIVATE_ACL=PASS",
  "WK_RECORDING_REVOKED_DETERMINATION_REJECTED=PASS",
  "WK_RECORDING_REVOKED_LEAD_REJECTED=PASS",
  "WK_RECORDING_DISPOSABLE_ROLLBACK=PASS",
  "WK_RESEARCH_MEDIA_AUTHORITY_REJECTED=PASS",
  "WK_RESEARCH_OBSERVATION_RETENTION=PASS",
  "WK_RESEARCH_NO_FORBIDDEN_WRITES=PASS",
  "WK_RESEARCH_OBSERVATION_ROLLBACK=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS"
]);
// One clean 307 -> 309 replay covers the engine and its admission repair.
// The earlier 306 -> 307 private-only proof remains immutable.
export const RECORDING_ENGINE_CI_REPLAY_PROOF_MODE = "recording_research_engine_paired_disposable_ci_clean_replay_v1";
const RECORDING_ENGINE_PAIR = Object.freeze({
  "supabase/migrations/20261218095332_mizizi_recording_research_engine_v1.sql": "0d3ae708fee92815e4c2ca7071be2462da890013deb8d5b3c705b80df094293a",
  "supabase/migrations/20261218132208_mizizi_recording_policy_job_admission_v1.sql": "f6484823649eadb13e400ae7c7168cdbc98e5ee07481d5f13c74fe344488967d",
});
const RECORDING_ENGINE_FINAL_HEAD = "20261218132208";
const RECORDING_ENGINE_BASELINE_TYPES = "9434103e83bf93957bc6f9eabe98960f196d2ce5eabd5a2ca76aa1beab9ffb49";
const RECORDING_ENGINE_CANDIDATE_TYPES = "fc47df9fd0d04bb98fc9e0149f7270de019cd79085ae9d738be7620b11c78ab5";
export const RECORDING_ENGINE_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=307",
  "WK_RECORDING_EXACT_LEDGER=309",
  "WK_RECORDING_GENERATED_TYPES_MATCH=PASS",
  "WK_RECORDING_GENERATED_BASELINE_TYPES_SHA256="+RECORDING_ENGINE_BASELINE_TYPES,
  "WK_RECORDING_GENERATED_CANDIDATE_TYPES_SHA256="+RECORDING_ENGINE_CANDIDATE_TYPES,
  "WK_RECORDING_COMMITTED_TYPES_SHA256="+RECORDING_ENGINE_CANDIDATE_TYPES,
  "WK_RECORDING_MIGRATION_SHA256="+Object.values(RECORDING_ENGINE_PAIR)[0],
  ...RECORDING_RESEARCH_CI_MARKERS.slice(4,-2),
  "WK_ENGINE_EXACT_SUBJECT=PASS",
  "WK_ENGINE_RESEARCH_DEDUPLICATED=PASS",
  "WK_ENGINE_RESEARCH_RECEIPT_VERIFIED=PASS",
  "WK_ENGINE_MEDIA_AND_WRONG_LEASE_REJECTED=PASS",
  "WK_ENGINE_RESEARCH_RETAINED_PUBLICATION_HELD=PASS",
  "WK_RECORDING_POLICY_REPLAY=PASS",
  "WK_RECORDING_NEW_POLICY_SAME_CASE=PASS",
  "WK_RECORDING_DUPLICATE_AND_CONCURRENT_POLICY_REJECTED=PASS",
  ...RECORDING_RESEARCH_CI_MARKERS.slice(-2),
]);
export function validateRecordingEnginePair(changedActive, proofs) {
  const expected=Object.keys(RECORDING_ENGINE_PAIR);
  if (!changedActive.some(entry=>Object.hasOwn(RECORDING_ENGINE_PAIR,entry.path))) return [];
  if (changedActive.length!==expected.length ||
      !expected.every((file,i)=>changedActive[i]?.path===file && changedActive[i]?.status==="A" &&
        proofs.get(file)?.proof_mode===RECORDING_ENGINE_CI_REPLAY_PROOF_MODE))
    return ["Recording engine requires both exact added migrations in one paired replay"];
  const pair=expected.map(file=>proofs.get(file));
  for (const key of ["base_main_sha","replay_candidate_head_sha","workflow_run_id",
      "schema_types_sha256","baseline_migration_count","schema_migration_count","schema_migration_head",
      "verifier_git_blob_sha","workflow_git_blob_sha","generated_baseline_types_sha256",
      "generated_candidate_types_sha256","verified_at"]) {
    if (pair[0][key]!==pair[1][key]) return ["Recording engine paired replay evidence disagrees: "+key];
  }
  return [];
}
// Separate 309 -> 310 Admin dispatch replay. CI has no published edition
// fixture; exact 100-row acceptance is separately proven by the operator.
export const RECORDING_ADMIN_CI_REPLAY_PROOF_MODE = "recording_admin_dispatch_disposable_ci_clean_replay_v1";
const RECORDING_ADMIN_MIGRATION = "supabase/migrations/20261219122406_mizizi_recording_admin_dispatch_v1.sql";
const RECORDING_ADMIN_MIGRATION_SHA = "2e2845899e699fcd70ccc483523d3da3a751d8175cc1d13f433b750699b62edc";
const RECORDING_ADMIN_TYPES = "cabe03a53b5d85d0ba43285d1c1b326b821d976ed2497a1db970c5367c3a90e6";
export const RECORDING_ADMIN_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=307",
  "WK_RECORDING_EXACT_LEDGER=309",
  "WK_RECORDING_GENERATED_TYPES_MATCH_ACCEPTED_REPLAY=PASS",
  "WK_RECORDING_GENERATED_BASELINE_TYPES_SHA256="+RECORDING_ENGINE_BASELINE_TYPES,
  "WK_RECORDING_GENERATED_CANDIDATE_TYPES_SHA256="+RECORDING_ENGINE_CANDIDATE_TYPES,
  "WK_RECORDING_MIGRATION_SHA256="+Object.values(RECORDING_ENGINE_PAIR)[0],
  "WK_RECORDING_EXACT_LEDGER=310",
  "WK_RECORDING_ADMIN_GENERATED_TYPES_MATCH=PASS",
  "WK_RECORDING_ADMIN_GENERATED_TYPES_SHA256="+RECORDING_ADMIN_TYPES,
  "WK_RECORDING_ADMIN_MIGRATION_SHA256="+RECORDING_ADMIN_MIGRATION_SHA,
  ...RECORDING_ENGINE_CI_MARKERS.slice(8,-1),
  "WK_RECORDING_ADMIN_DISPATCH_GRANTS=PASS",
  "WK_RECORDING_ADMIN_UNAUTHORIZED_DENIED=PASS",
  "WK_RECORDING_ADMIN_INVALID_EDITION_DENIED=PASS",
  "WK_RECORDING_ADMIN_EXACT_100_REPLAY=NO_PUBLISHED_FIXTURE",
  "WK_RECORDING_ADMIN_ROLLBACK=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
// ISRC private admission changes no public/editorial types.
export const RECORDING_ISRC_CI_REPLAY_PROOF_MODE = "recording_isrc_disposable_ci_clean_replay_v1";
const RECORDING_ISRC_MIGRATION = "supabase/migrations/20261220072308_mizizi_recording_isrc_machine_admission_v1.sql";
const RECORDING_ISRC_SHA = "6be8bf46cfd1daaf4cea281b17381cfcb71103a7b0b499373bc146e236aba0d4";
export const RECORDING_ISRC_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_ISRC_BASELINE_LEDGER=310",
  "WK_RECORDING_ISRC_CANDIDATE_LEDGER=311",
  "WK_RECORDING_ISRC_TYPES_MATCH=PASS",
  "WK_RECORDING_ISRC_MIGRATION_SHA256="+RECORDING_ISRC_SHA,
  "ADMISSION_ACL=PASS",
  "GOVERNED_ISRC_ACCEPTANCE=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_SERVER_CI_REPLAY_PROOF_MODE = "recording_server_dispatch_disposable_ci_clean_replay_v1";
const RECORDING_SERVER_MIGRATION = "supabase/migrations/20261220104425_mizizi_recording_server_dispatch_v1.sql";
const RECORDING_SERVER_SHA = "656129be4fc8be0c9d565f44d4df8f65cd195623fe4c14bc105009fde9d6dc38";
export const RECORDING_SERVER_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=312",
  "WK_RECORDING_SERVER_TYPES_UNCHANGED=PASS",
  "ADMISSION_ACL=PASS",
  "GOVERNED_ISRC_ACCEPTANCE=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_WORKER_CI_REPLAY_PROOF_MODE = "recording_worker_logins_disposable_ci_clean_replay_v1";
const RECORDING_WORKER_MIGRATION = "supabase/migrations/20261220141738_mizizi_recording_worker_logins_v1.sql";
const RECORDING_WORKER_SHA = "396d2cab72f1fc3da5684083e9e53e03c3433a1252b073c8a5caa1ba8b90290c";
export const RECORDING_WORKER_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=312",
  "WK_RECORDING_SERVER_TYPES_UNCHANGED=PASS",
  "WK_RECORDING_EXACT_LEDGER=313",
  "WK_RECORDING_WORKER_LOGINS=PASS",
  "ADMISSION_ACL=PASS",
  "GOVERNED_ISRC_ACCEPTANCE=PASS",
  "RECORDING_WORKER_LOGINS=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_CLASSES_CI_REPLAY_PROOF_MODE = "recording_source_classes_disposable_ci_clean_replay_v1";
const RECORDING_CLASSES_MIGRATION = "supabase/migrations/20261220190000_mizizi_recording_source_classes_v2.sql";
const RECORDING_CLASSES_SHA = "32951c504baae963bd67b7df2110171f201b8bc1a57b4e909c162a3c29893f2b";
export const RECORDING_CLASSES_CI_MARKERS = Object.freeze([
  "WK_RECORDING_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_EXACT_LEDGER=313",
  "WK_RECORDING_WORKER_LOGINS=PASS",
  "WK_RECORDING_EXACT_LEDGER=314",
  "WK_RECORDING_SOURCE_CLASS_TYPES_UNCHANGED=PASS",
  "ADMISSION_ACL=PASS",
  "RECORDING_SOURCE_CLASSES=PASS",
  "GOVERNED_ISRC_ACCEPTANCE=PASS",
  "RECORDING_WORKER_LOGINS=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS"
]);
const CI_MARKERS = Object.freeze([
  "WK100_CI_DISPOSABLE_NO_REMOTE_TARGET=PASS",
  "WK100_CI_LOCAL_FULL_MIGRATION_REPLAY=PASS",
  "WK100_DISPOSABLE_EXACT_ACTIVE_MIGRATION_LEDGER=PASS",
  "WK100_GENUINE_AUTH_EXACT_ACTIVE_LEDGER_AND_ZERO_DATA=PASS",
  "WK100_GOTRUE_SUPERADMIN_ADMISSION_AND_IMMUTABLE_ENROLLMENT=PASS",
  "WK100_GOTRUE_METHOD_PAUSE_AND_LIVE_ROLE_REVOCATION=PASS",
  "WK100_LOCAL_PRIVATE_SERVICE_BYTE_READBACK_SHA256=PASS",
  "WK100_CI_LOCAL_AUTH_STORAGE_CONTRACT_AND_LEASE_VOLUME_DESTROYED=PASS",
]);
export const MDUndo_MODE = "charts2_mdundo_page_disposable_ci_v1";
const MDUndo_MIGRATION = "supabase/migrations/20261222103419_charts2_mdundo_page_upload_v1.sql";
const MDUndo_SHA = "b234c1f05c6959dc14a471193eaa9583dc47ff2e4a975a4b5a25f0c098c649f3";
const MDUndo_TYPES = "239d9d17f8b3993e0949e91d6943f02ccd29741fc991d53454038faa99bf9ff2";
const MDUndo_WORKFLOW = "Charts Mdundo Page Intake Proof";
const MDUndo_WORKFLOW_FILE = ".github/workflows/charts2-mdundo-page-proof.yml";
export const MDUndo_MARKERS = Object.freeze([
  "MDUNDO_NO_REMOTE_TARGET=PASS","MDUNDO_BASELINE_LEDGER=320",
  "MDUNDO_CANDIDATE_LEDGER=321","MDUNDO_TYPES_UNCHANGED=PASS",
  "MDUNDO_RECEIPT_CONTRACT=PASS","MDUNDO_FOCUSED_TESTS=PASS","MDUNDO_LOCAL_CLEANUP=PASS",
]);
export const MDUndo_RESEARCHER_UPLOAD_MODE = "charts2_mdundo_researcher_origin_upload_disposable_ci_v1";
const MDUndo_RESEARCHER_UPLOAD_MIGRATION = "supabase/migrations/20261229211303_charts2_mdundo_researcher_origin_upload_v1.sql";
const MDUndo_RESEARCHER_UPLOAD_SHA = "86ffa5a8605b3c92e371eb6aeaab62f70dd992482602bf51c5e0d183a1ac90ee";
const MDUndo_RESEARCHER_UPLOAD_BASE_TYPES = "7752a3d556183add994238e670c33f9e4e76ac3449e28afc5ce257c1af815329";
export const MDUndo_RESEARCHER_UPLOAD_MARKERS = Object.freeze([
  "MDUNDO_FOCUSED_TESTS=PASS",
  "MDUNDO_RESEARCHER_NO_REMOTE_TARGET=PASS",
  "MDUNDO_RESEARCHER_BASELINE_LEDGER=325",
  "MDUNDO_RESEARCHER_CANDIDATE_LEDGER=326",
  "MDUNDO_RESEARCHER_TYPES_MATCH=PASS",
  "MDUNDO_RESEARCHER_RECEIPT_CONTEXT=PASS",
  "MDUNDO_AUTOMATED_COLLECTION_STILL_ADMISSION_GATED=PASS",
  "MDUNDO_RESEARCHER_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_ENRICHMENT_MODE = "recording_enrichment_disposable_ci_v1";
const RECORDING_ENRICHMENT_MIGRATION = "supabase/migrations/20261222124949_mizizi_recording_automatic_enrichment_v1.sql";
const RECORDING_ENRICHMENT_SHA = "731997d0fd89c984f980525ca4ab320c6475f0f5280bdbebf3faa2037ab7ac56";
const RECORDING_ENRICHMENT_WORKFLOW = ".github/workflows/mizizi-recording-enrichment.yml";
export const RECORDING_ENRICHMENT_MARKERS = Object.freeze([
  "MIZIZI_ENRICHMENT_BOUNDARIES=PASS","MIZIZI_ENRICHMENT_REPLAY=PASS","MIZIZI_ENRICHMENT_CLEANUP=PASS",
]);
// still replays the Pass 1 dependency before applying Pass 2.
export const RECORDING_ADAPTIVE_MODE = "recording_adaptive_research_paired_disposable_ci_v1";
export const RECORDING_ADAPTIVE_PAIR = Object.freeze({
  "supabase/migrations/20261227181456_mizizi_recording_knowledge_resolution_v1.sql": "deab373d265b4319a4fcfd269fc523e38476a3b9cfe2299029a7fb65c2ba01cd",
  "supabase/migrations/20261227213037_mizizi_recording_adaptive_research_v1.sql": "f3b0500e34691bc5e5a55f44085968b6ccec41d38daadd2d84720c09ea800e08",
});
const RECORDING_ADAPTIVE_MIGRATION = "supabase/migrations/20261227213037_mizizi_recording_adaptive_research_v1.sql";
const RECORDING_ADAPTIVE_SHA = RECORDING_ADAPTIVE_PAIR[RECORDING_ADAPTIVE_MIGRATION];
const RECORDING_ADAPTIVE_BASE = "fefc3bc6e5d4e0f31067e2d1919a0701840c95ed";
const RECORDING_ADAPTIVE_REPLAY_HEAD = "d0e7d0251b72418198793b04217ffb96c656e472";
const RECORDING_ADAPTIVE_TYPES = "239d9d17f8b3993e0949e91d6943f02ccd29741fc991d53454038faa99bf9ff2";
const RECORDING_ADAPTIVE_WORKFLOW_RUN = 52368939833;
const RECORDING_ADAPTIVE_WORKFLOW_BLOB = "1454a9e09c28d14229bebebd32d8fa106910bc5a";
const RECORDING_ADAPTIVE_VERIFIER_BLOB = "a014c90d38a6b001dc7ad704a8f73dcf5567489a";
const RECORDING_ADAPTIVE_ARTIFACT_ID = 18081460897;
const RECORDING_ADAPTIVE_ARTIFACT_DIGEST = "sha256:d607fefc3b75d2a3b707b6b44352ff79898747462d785c7d6c540f2467c4ba39";
const RECORDING_ADAPTIVE_VERIFIER = "scripts/acceptance/verify-mizizi-recording-adaptive-research-v1.sql";
export const RECORDING_ADAPTIVE_MARKERS = Object.freeze([
  "MIZIZI_ENRICHMENT_BOUNDARIES=PASS",
  "MIZIZI_ADAPTIVE_REPLAY=PASS",
  "MIZIZI_ENRICHMENT_CLEANUP=PASS",
]);
// Provisional schema/authority-only Pass 3 proof. Positive Registry execution
// and canonical readback stay outside this receipt until the disposable
// behavior fixture and final API markers are available.
export const RECORDING_PASS3_SCHEMA_MODE = "recording_registry_execution_schema_disposable_ci_v1";
const RECORDING_PASS3_MIGRATION = "supabase/migrations/20261228204756_mizizi_recording_pass3_registry_execution_v1.sql";
const RECORDING_PASS3_VERSION = "20261228204756";
const RECORDING_PASS3_WORKFLOW = "MIZIZI Recording Enrichment Replay";
const RECORDING_PASS3_WORKFLOW_FILE = ".github/workflows/mizizi-recording-enrichment.yml";
const RECORDING_PASS3_VERIFIER = "scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql";
export const RECORDING_PASS3_SCHEMA_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "WK_RECORDING_PASS3_BASELINE_LEDGER=324",
  "WK_RECORDING_PASS3_CANDIDATE_LEDGER=325",
  "WK_RECORDING_PASS3_TYPES_MATCH=PASS",
  "MIZIZI_PASS3_REGISTRY_EXECUTION_CONTRACT=PASS",
  "MIZIZI_PASS3_PROVIDER_CANDIDATE_PARTITION=PASS",
  "MIZIZI_PASS3_WORKER_AUTH_BOUNDARY=PASS",
  "MIZIZI_PASS3_NO_AUTHORITY_AT_REST=PASS",
  "MIZIZI_PASS3_MUTATIONS_HELD_PENDING_BEHAVIOR_PROOF=PASS",
  "MIZIZI_PASS3_ADMIN_RECONCILIATION=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
]);
export const RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE = "mizizi_recording_registry_execution_youtube_lead_disposable_ci_v1";
const RECORDING_REGISTRY_EXECUTION_MIGRATION = "supabase/migrations/20261231091733_mizizi_recording_registry_execution_youtube_policy_v1.sql";
const RECORDING_REGISTRY_EXECUTION_SHA = "4b3712e1ae15a83283b6e13216fb09d2177348efd2ed2266aa1a013325378dfa";
const RECORDING_REGISTRY_EXECUTION_BASE = "b27ec9460a42403fbec2bf21e7469813a215d186";
const RECORDING_REGISTRY_EXECUTION_REPLAY_HEAD = "886df853943b8cb735fb9ce577bd7e75e7b9c65e";
const RECORDING_REGISTRY_EXECUTION_TYPES = "3dc716c395c5ef0e089d159e9f4e2171f2a2f1d6703cdf6652fbfc8a2fa62a83";
const RECORDING_REGISTRY_EXECUTION_WORKFLOW = "MIZIZI Recording Registry Execution Replay";
const RECORDING_REGISTRY_EXECUTION_WORKFLOW_FILE = ".github/workflows/mizizi-recording-registry-execution.yml";
export const RECORDING_REGISTRY_EXECUTION_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "WK_MIZIZI_REGISTRY_BASELINE_LEDGER=326",
  "WK_MIZIZI_REGISTRY_CANDIDATE_LEDGER=327",
  "WK_MIZIZI_REGISTRY_TYPES_UNCHANGED=PASS",
  "MIZIZI_RECORDING_ADAPTIVE_RESEARCH_CONTRACT=PASS",
  "MIZIZI_RECORDING_GRANT_BOUNDARIES=PASS",
  "MIZIZI_RECORDING_GRANT_LIFECYCLE=PASS",
  "MIZIZI_PASS3_REGISTRY_EXECUTION_CONTRACT=PASS",
  "MIZIZI_PASS3_YOUTUBE_LEAD_BOUNDARY=PASS",
  "MIZIZI_PASS3_OPERATION_FAMILIES=PASS",
  "MIZIZI_PASS3_POLICY_PAYLOAD_BINDING=PASS",
  "MIZIZI_PASS3_TARGET_SNAPSHOT_REPLAN=PASS",
  "MIZIZI_PASS3_REVERSE_CORRECTION_RETRY=PASS",
  "MIZIZI_PASS3_PROVIDER_CANDIDATE_PARTITION=PASS",
  "MIZIZI_PASS3_WORKER_AUTH_BOUNDARY=PASS",
  "MIZIZI_PASS3_NO_AUTHORITY_AT_REST=PASS",
  "MIZIZI_PASS3_ONLY_PROVIDER_LINK_ENABLED=PASS",
  "MIZIZI_PASS3_DISABLED_OPERATIONS_REMAIN_HELD=PASS",
  "MIZIZI_PASS3_ADMIN_RECONCILIATION=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
]);
// Pass 1 is sealed by the clean full-ledger replay and the focused Recording
// workflow that exercised its knowledge-resolution contract on the same head.
export const RECORDING_KNOWLEDGE_RESOLUTION_MODE = "recording_knowledge_resolution_disposable_ci_v1";
const RECORDING_KNOWLEDGE_RESOLUTION_MIGRATION = "supabase/migrations/20261227181456_mizizi_recording_knowledge_resolution_v1.sql";
const RECORDING_KNOWLEDGE_RESOLUTION_SHA = "deab373d265b4319a4fcfd269fc523e38476a3b9cfe2299029a7fb65c2ba01cd";
const RECORDING_KNOWLEDGE_RESOLUTION_BASE = "1a03c53ce6de053d267eddddcbc9800a71b9041a";
const RECORDING_KNOWLEDGE_RESOLUTION_REPLAY_HEAD = "6dba0ca47c27b0180be6f0e58e5aaa5d3f3750a2";
const RECORDING_KNOWLEDGE_RESOLUTION_TYPES = "239d9d17f8b3993e0949e91d6943f02ccd29741fc991d53454038faa99bf9ff2";
const RECORDING_KNOWLEDGE_RESOLUTION_WORKFLOW = ".github/workflows/mizizi-slice1-disposable-postgres.yml";
const RECORDING_KNOWLEDGE_RESOLUTION_WORKFLOW_BLOB = "072855febea7e943d32bc61c2f4c5bbab4eccdfd";
const RECORDING_KNOWLEDGE_RESOLUTION_TEST = "test/registry/mizizi-recording-knowledge-resolution.test.ts";
const RECORDING_KNOWLEDGE_RESOLUTION_TEST_BLOB = "b506f22fcded6c0ebaa87fc0d9e52b9c43d19268";
const RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW = ".github/workflows/mizizi-recording-focused.yml";
const RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW_BLOB = "52f32234395b3b4b29c1bc39fe208a557ec3989d";
const RECORDING_FOCUSED_WORKFLOW_CURRENT_BLOB = "6eb2fd9229cc7daee802729bcb8b91b2590e099b";
export const RECORDING_KNOWLEDGE_RESOLUTION_CI_MARKERS = Object.freeze([
  "WK_CI_NO_REMOTE_TARGET=PASS",
  "WK_CI_LOCAL_MIGRATION_REPLAY_FINISHED=PASS",
  "WK_CI_LOCAL_CONTAINERS_AND_VOLUMES_DESTROYED=PASS",
]);
const RECORDING_KNOWLEDGE_RESOLUTION_REPLAY_RUN = 52173951024;
const RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_RUN = 52173951056;
export const RECORDING_GRANTS_MODE = "recording_research_grants_disposable_ci_v1";
const RECORDING_GRANTS_MIGRATION = "supabase/migrations/20261221200014_mizizi_recording_research_grants_v1.sql";
const RECORDING_GRANTS_SHA = "37c0da88fb3762b86b12ca80b1f29452e13743256d6066d125cffcfddd68d4ec";
const RECORDING_GRANTS_BASE_TYPES = "cabe03a53b5d85d0ba43285d1c1b326b821d976ed2497a1db970c5367c3a90e6";
const RECORDING_GRANTS_TYPES = "239d9d17f8b3993e0949e91d6943f02ccd29741fc991d53454038faa99bf9ff2";
export const RECORDING_GRANTS_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=320","MIZIZI_RECORDING_GRANT_BOUNDARIES=PASS",
  "WK_RECORDING_DISCOGRAPHY_SCHEMA=PASS","WK_RECORDING_LOCAL_CLEANUP=PASS",
  "MIZIZI_RECORDING_GRANT_LIFECYCLE=PASS",
]);
export const RECORDING_DISCOGRAPHY_MODE = "recording_discography_read_disposable_ci_v1";
const RECORDING_DISCOGRAPHY_MIGRATION = "supabase/migrations/20261221182411_mizizi_recording_discography_read_v1.sql";
const RECORDING_DISCOGRAPHY_SHA = "3408ce25082af34a72e59616e1f3a341ca9e560165a82ea07a3ff9fd689ca09f";
export const RECORDING_DISCOGRAPHY_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=318","WK_RECORDING_EXACT_LEDGER=319",
  "WK_RECORDING_DISCOGRAPHY_SCHEMA=PASS","RECORDING_DISCOGRAPHY_READ=PASS",
  "RECORDING_DISCOGRAPHY_READ_ACL=PASS","WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_DURATION_MODE = "recording_duration_disposable_ci_v1";
const RECORDING_DURATION_MIGRATION = "supabase/migrations/20261221170640_mizizi_recording_duration_admission_v1.sql";
const RECORDING_DURATION_SHA = "876dea62f1012e9da0a2f6986d0e643d6da922360ef6c59aebddb86bd37d4902";
export const RECORDING_DURATION_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=317",
  "WK_RECORDING_EXACT_LEDGER=318",
  "WK_RECORDING_DURATION_SCHEMA=PASS",
  "RECORDING_DURATION_ADMISSION=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_CHART_ANCHORED_MODE = "recording_chart_anchored_disposable_ci_v1";
const RECORDING_CHART_ANCHORED_MIGRATION = "supabase/migrations/20261221154008_mizizi_recording_chart_anchored_isrc_v1.sql";
const RECORDING_CHART_ANCHORED_SHA = "e90f6d92352671ae45ad16c648bb583052efa40fd298ccfd61dd0ae20cf89ffd";
export const RECORDING_CHART_ANCHORED_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=316",
  "WK_RECORDING_EXACT_LEDGER=317",
  "WK_RECORDING_CHART_ANCHORED_SCHEMA=PASS",
  "RECORDING_CHART_ANCHORED_ADMISSION=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_WORKER_LIFECYCLE_MODE = "recording_worker_lifecycle_disposable_ci_v1";
const RECORDING_WORKER_LIFECYCLE_MIGRATION = "supabase/migrations/20261221134500_mizizi_recording_worker_lifecycle_v1.sql";
const RECORDING_WORKER_LIFECYCLE_SHA = "785461cd22a11caa9d411004dc7a0b7e42b146a828d363e4a5c857ecb56f74dd";
export const RECORDING_WORKER_LIFECYCLE_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=315",
  "WK_RECORDING_EXACT_LEDGER=316",
  "WK_RECORDING_WORKER_LIFECYCLE=PASS",
  "RECORDING_RESTRICTED_LIFECYCLE=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
export const RECORDING_PERMISSION_REMOVAL_MODE = "recording_permission_removal_disposable_ci_v1";
const RECORDING_PERMISSION_REMOVAL_MIGRATION = "supabase/migrations/20261221103000_remove_recording_research_permission_fields.sql";
const RECORDING_PERMISSION_REMOVAL_SHA = "5cbc4e383ac09afbae22ebc43ea680bb2c0a0647bfd11af1b8506914ca4c1464";
export const RECORDING_PERMISSION_REMOVAL_MARKERS = Object.freeze([
  "WK_RECORDING_EXACT_LEDGER=314",
  "WK_RECORDING_EXACT_LEDGER=315",
  "WK_RECORDING_PERMISSION_FIELDS_REMOVED=PASS",
  "ADMISSION_ACL=PASS",
  "RECORDING_SOURCE_CLASSES=PASS",
  "GOVERNED_ISRC_ACCEPTANCE=PASS",
  "RECORDING_WORKER_LOGINS=PASS",
  "WK_RECORDING_LOCAL_CLEANUP=PASS",
]);
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
function git(args,{allowFailure=false}={}) {
  const r=spawnSync("git",args,{encoding:"utf8"});
  if(r.status!==0 && !allowFailure)throw Error("WK100 local proof Git check failed: "+args[0]);
  return {status:r.status,stdout:r.stdout??""};
}
export function isDisposableCiReplayProof(proof){
  return proof?.proof_mode===RECORDING_PASS3_SCHEMA_MODE ||
    proof?.proof_mode===RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE ||
    proof?.proof_mode===RECORDING_ENRICHMENT_MODE || proof?.proof_mode===RECORDING_ADAPTIVE_MODE ||
    proof?.proof_mode===MDUndo_RESEARCHER_UPLOAD_MODE || proof?.proof_mode===MDUndo_MODE || proof?.proof_mode===RECORDING_KNOWLEDGE_RESOLUTION_MODE ||
    proof?.proof_mode===RECORDING_GRANTS_MODE ||
    proof?.proof_mode===RECORDING_DISCOGRAPHY_MODE ||
    proof?.proof_mode===RECORDING_DURATION_MODE ||
    proof?.proof_mode===RECORDING_CHART_ANCHORED_MODE ||
    proof?.proof_mode===RECORDING_WORKER_LIFECYCLE_MODE ||
    proof?.proof_mode===RECORDING_PERMISSION_REMOVAL_MODE ||
    proof?.proof_mode===DISPOSABLE_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===CHARTS2_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===TERMS_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===SEO_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===REGISTRY_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===SEO_STATEMENT_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_ENGINE_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_ADMIN_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_ISRC_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_SERVER_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_WORKER_CI_REPLAY_PROOF_MODE ||
    proof?.proof_mode===RECORDING_CLASSES_CI_REPLAY_PROOF_MODE;
}
export function validateDisposableCiReplayProof({proof,migrationFile,migrationSha256,baseMainSha}){
  const e=[];
  if(!isDisposableCiReplayProof(proof))e.push("wrong disposable CI proof mode");
  if(proof?.migration_file!==migrationFile)e.push("disposable CI migration file mismatch");
  if(proof?.migration_sha256!==migrationSha256 || !HEX64.test(proof?.migration_sha256??""))
    e.push("disposable CI migration digest mismatch");
  if(proof?.base_main_sha!==baseMainSha || !HEX40.test(proof?.base_main_sha??""))
    e.push("disposable CI merge base mismatch");
  if(!HEX40.test(proof?.replay_candidate_head_sha??""))e.push("disposable CI replay head SHA missing");
  if(proof?.replay_environment!=="supabase-local-unlinked" || proof?.hosted_preview_used!==false ||
      proof?.production_mutation!==false)e.push("disposable CI must be unlinked, not hosted or Production");
  const isCharts2 = proof?.proof_mode===CHARTS2_CI_REPLAY_PROOF_MODE;
  const isTerms = proof?.proof_mode===TERMS_CI_REPLAY_PROOF_MODE;
  if(isTerms && migrationFile!==TERMS_MIGRATION)
    e.push("Terms CI evidence is limited to its exact foundation migration");
  if(migrationFile===TERMS_MIGRATION && !isTerms)
    e.push("Terms foundation requires its own SQL and Auth CI markers");
  const isSeo = proof?.proof_mode===SEO_CI_REPLAY_PROOF_MODE;
  if(isSeo && migrationFile!==SEO_MIGRATION)
    e.push("SEO CI evidence is limited to its exact migration");
  if(migrationFile===SEO_MIGRATION && !isSeo)
    e.push("SEO publication evidence requires its own SQL and schema delta CI markers");
  if(isSeo && (proof?.schema_migration_count!==291 ||
      proof?.verifier_file!=="scripts/control-plane/verify-seo-governed-publication-evidence.sql" ||
      proof?.operator_behavior_receipt_url!=="https://github.com/bjuta/wakilisha/pull/1379#issuecomment-7598383331" ||
      !HEX64.test(proof?.generated_baseline_types_sha256??"") ||
      !HEX64.test(proof?.generated_candidate_types_sha256??"") ||
      proof.generated_baseline_types_sha256===proof.generated_candidate_types_sha256))
    e.push("SEO CI schema delta or separately identified operator behavior receipt missing");
  const isRegistry = proof?.proof_mode===REGISTRY_CI_REPLAY_PROOF_MODE;
  if(isRegistry && migrationFile!==REGISTRY_MIGRATION)
    e.push("Registry CI evidence is limited to its exact migration");
  if(migrationFile===REGISTRY_MIGRATION && !isRegistry)
    e.push("Reviewed distinct Registry migration requires its own lifecycle CI markers");
  if(isRegistry && (proof?.schema_migration_count!==292 ||
      proof?.migration_sha256!=="f0f5702f1b351a4499ce45a30c7a93f36ec184dcb5daa319afb34da5800e6f13" ||
      proof?.verifier_file!=="scripts/control-plane/verify-public-music-identity-track-review-decision-authority-v1.sql" ||
      proof?.verifier_sha256!=="8ae7570501ff716c566996a2baf9ef814234fe1a5e7b77ac2ec9642064ef253c" ||
      proof?.behavior_fixture_file!=="scripts/acceptance/reviewed-distinct-recording-disposable.sql" ||
      proof?.behavior_fixture_sha256!=="41f66e643f887d43e9075ef04d09c4c108264d04506e521593707b34c974a5c6" ||
      !HEX64.test(proof?.generated_baseline_types_sha256??"") ||
      proof.generated_baseline_types_sha256!==proof.generated_candidate_types_sha256))
    e.push("Registry CI exact verifier, fixture or unchanged schema evidence missing");
  const isSeoPublicRows=proof?.proof_mode===SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE;
  const isSeoPairMigration=Object.hasOwn(SEO_PUBLIC_ROWS_PAIR,migrationFile);
  if (isSeoPublicRows!==isSeoPairMigration)
    e.push("SEO public rows evidence is limited to its exact paired migrations");
  if (isSeoPublicRows && (proof?.migration_sha256!==SEO_PUBLIC_ROWS_PAIR[migrationFile] ||
      proof?.base_main_sha!==SEO_PUBLIC_ROWS_BASE ||
      proof?.replay_candidate_head_sha!==SEO_PUBLIC_ROWS_REPLAY_HEAD ||
      proof?.workflow_run_id!==SEO_PUBLIC_ROWS_RUN ||
      proof?.baseline_migration_count!==292 || proof?.schema_migration_count!==294 ||
      proof?.schema_types_sha256!==SEO_PUBLIC_ROWS_TYPES ||
      proof?.verifier_file!==SEO_PUBLIC_ROWS_RUNNER ||
      proof?.verifier_git_blob_sha!==SEO_PUBLIC_ROWS_RUNNER_BLOB ||
      proof?.workflow_git_blob_sha!==SEO_PUBLIC_ROWS_WORKFLOW_BLOB ||
      proof?.schema_artifact_id!==16624457581 ||
      proof?.schema_artifact_digest!=="sha256:6519c65358283445d9119b2a9b35deae6c689ceaf02e522343db71fb5a20b7ef" ||
      proof?.generated_schema_delta?.added!==1 ||
      proof?.generated_schema_delta?.removed!==0 ||
      proof?.generated_schema_delta?.changed!==0 ||
      proof?.schema_migration_head!==SEO_PUBLIC_ROWS_FINAL_HEAD ||
      proof?.migration_version!==path.basename(migrationFile).slice(0,14)))
    e.push("SEO public rows exact paired CI schema and replay evidence missing");
  const isStatement=proof?.proof_mode===SEO_STATEMENT_CI_REPLAY_PROOF_MODE;
  if(isStatement!==(migrationFile===SEO_STATEMENT_MIGRATION))e.push("SEO statement migration requires its own exact CI proof");
  if(isStatement&&(proof.migration_sha256!==SEO_STATEMENT_SHA||proof.base_main_sha!==SEO_PUBLIC_ROWS_BASE||
      proof.baseline_migration_count!==294||proof.schema_migration_count!==295||proof.schema_types_sha256!==SEO_PUBLIC_ROWS_TYPES||
      proof.verifier_file!==SEO_PUBLIC_ROWS_RUNNER||!HEX40.test(proof.verifier_git_blob_sha??"")||
      !HEX40.test(proof.workflow_git_blob_sha??"")||!HEX40.test(proof.local_roles_git_blob_sha??"")||
      !HEX40.test(proof.statement_fixture_git_blob_sha??"")||!HEX40.test(proof.statement_driver_git_blob_sha??"")||!Number.isInteger(proof.schema_artifact_id)||proof.schema_artifact_id<1||
      !/^sha256:[a-f0-9]{64}$/.test(proof.schema_artifact_digest??"")||
      !HEX64.test(proof.generated_baseline_types_sha256??"")||proof.generated_baseline_types_sha256!==proof.generated_candidate_types_sha256||
      proof.generated_schema_delta?.added!==0||proof.generated_schema_delta?.removed!==0||proof.generated_schema_delta?.changed!==0||
      proof.migration_version!==SEO_STATEMENT_HEAD))e.push("SEO statement exact replay, schema parity and artifact proof missing");
  const isRecordingResearch = proof?.proof_mode===RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE;
  if(isRecordingResearch!==(migrationFile===RECORDING_RESEARCH_MIGRATION))
    e.push("Recording research requires its own exact migration replay proof");
  if(isRecordingResearch && (proof?.baseline_migration_count!==306 ||
      proof?.schema_migration_count!==307 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") ||
      !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      !HEX64.test(proof?.generated_baseline_types_sha256??"") ||
      proof.generated_baseline_types_sha256!==proof.generated_candidate_types_sha256))
    e.push("Recording research baseline/candidate ledger, schema parity or verifier binding missing");
  const isRecordingKnowledgeResolution=proof?.proof_mode===RECORDING_KNOWLEDGE_RESOLUTION_MODE;
  if(isRecordingKnowledgeResolution!==(migrationFile===RECORDING_KNOWLEDGE_RESOLUTION_MIGRATION))
    e.push("Recording knowledge resolution requires its exact migration replay proof");
  if(isRecordingKnowledgeResolution && (proof?.migration_sha256!==RECORDING_KNOWLEDGE_RESOLUTION_SHA ||
      proof?.migration_version!=="20261227181456" ||
      proof?.base_main_sha!==RECORDING_KNOWLEDGE_RESOLUTION_BASE ||
      proof?.replay_candidate_head_sha!==RECORDING_KNOWLEDGE_RESOLUTION_REPLAY_HEAD ||
      proof?.baseline_migration_count!==322 || proof?.schema_migration_count!==323 ||
      proof?.schema_migration_head!=="20261227181456" ||
      proof?.schema_types_sha256!==RECORDING_KNOWLEDGE_RESOLUTION_TYPES ||
      proof?.generated_baseline_types_sha256!==RECORDING_KNOWLEDGE_RESOLUTION_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_KNOWLEDGE_RESOLUTION_TYPES ||
      proof?.workflow_name!==CHARTS2_CI_WORKFLOW ||
      proof?.workflow_run_id!==RECORDING_KNOWLEDGE_RESOLUTION_REPLAY_RUN ||
      proof?.workflow_git_blob_sha!==RECORDING_KNOWLEDGE_RESOLUTION_WORKFLOW_BLOB ||
      proof?.verifier_file!==RECORDING_KNOWLEDGE_RESOLUTION_TEST ||
      proof?.verifier_git_blob_sha!==RECORDING_KNOWLEDGE_RESOLUTION_TEST_BLOB ||
      proof?.focused_workflow_name!==RECORDING_RESEARCH_WORKFLOW ||
      proof?.focused_workflow_file!==RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW ||
      proof?.focused_workflow_git_blob_sha!==RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW_BLOB ||
      proof?.focused_workflow_run_id!==RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_RUN ||
      proof?.focused_replay_candidate_head_sha!==RECORDING_KNOWLEDGE_RESOLUTION_REPLAY_HEAD ||
      proof?.focused_workflow_run_url!=="https://github.com/bjuta/wakilisha/actions/runs/"+RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_RUN ||
      proof?.focused_workflow_conclusion!=="success" || proof?.focused_workflow_event!=="pull_request" ||
      proof?.focused_test_file!==RECORDING_KNOWLEDGE_RESOLUTION_TEST ||
      proof?.focused_test_git_blob_sha!==RECORDING_KNOWLEDGE_RESOLUTION_TEST_BLOB ||
      proof?.focused_test_count!==124))
    e.push("Recording knowledge resolution exact replay, focused tests or unchanged schema proof missing");
  const isRecordingEngine=proof?.proof_mode===RECORDING_ENGINE_CI_REPLAY_PROOF_MODE;
  if(isRecordingEngine!==Object.hasOwn(RECORDING_ENGINE_PAIR,migrationFile))
    e.push("Recording engine evidence is limited to its exact paired migrations");
  if(isRecordingEngine && (proof?.migration_sha256!==RECORDING_ENGINE_PAIR[migrationFile] ||
      proof?.migration_version!==path.basename(migrationFile).slice(0,14) ||
      proof?.baseline_migration_count!==307 || proof?.schema_migration_count!==309 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ENGINE_BASELINE_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ENGINE_CANDIDATE_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ENGINE_CANDIDATE_TYPES))
    e.push("Recording engine exact paired ledger, generated schema delta or verifier binding missing");
  const isRecordingAdmin=proof?.proof_mode===RECORDING_ADMIN_CI_REPLAY_PROOF_MODE;
  if(isRecordingAdmin!==(migrationFile===RECORDING_ADMIN_MIGRATION))
    e.push("Recording Admin dispatch requires its own exact migration replay proof");
  if(isRecordingAdmin && (proof?.migration_sha256!==RECORDING_ADMIN_MIGRATION_SHA ||
      proof?.migration_version!=="20261219122406" ||
      proof?.baseline_migration_count!==309 || proof?.schema_migration_count!==310 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") ||
      !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ENGINE_CANDIDATE_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording Admin exact ledger, generated schema or verifier binding missing");
  const isRecordingIsrc=proof?.proof_mode===RECORDING_ISRC_CI_REPLAY_PROOF_MODE;
  if(isRecordingIsrc!==(migrationFile===RECORDING_ISRC_MIGRATION))
    e.push("Recording ISRC requires its exact migration replay proof");
  if(isRecordingIsrc && (proof?.migration_sha256!==RECORDING_ISRC_SHA ||
      proof?.migration_version!=="20261220072308" ||
      proof?.baseline_migration_count!==310 || proof?.schema_migration_count!==311 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording ISRC exact ledger, public type parity or verifier binding missing");
  const isRecordingServer=proof?.proof_mode===RECORDING_SERVER_CI_REPLAY_PROOF_MODE;
  if(isRecordingServer!==(migrationFile===RECORDING_SERVER_MIGRATION))
    e.push("Recording server dispatch requires its exact migration replay proof");
  if(isRecordingServer && (proof?.migration_sha256!==RECORDING_SERVER_SHA ||
      proof?.migration_version!=="20261220104425" ||
      proof?.baseline_migration_count!==311 || proof?.schema_migration_count!==312 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording server exact ledger, public type parity or verifier binding missing");
  const isRecordingWorker=proof?.proof_mode===RECORDING_WORKER_CI_REPLAY_PROOF_MODE;
  if(isRecordingWorker!==(migrationFile===RECORDING_WORKER_MIGRATION))
    e.push("Recording worker logins require their exact migration replay proof");
  if(isRecordingWorker && (proof?.migration_sha256!==RECORDING_WORKER_SHA ||
      proof?.migration_version!=="20261220141738" ||
      proof?.baseline_migration_count!==312 || proof?.schema_migration_count!==313 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording worker exact ledger, public type parity or verifier binding missing");
  const isMdundo=proof?.proof_mode===MDUndo_MODE;
  if(isMdundo!==(migrationFile===MDUndo_MIGRATION))
    e.push("Mdundo page intake requires its exact migration replay proof");
  if(isMdundo && (proof?.migration_sha256!==MDUndo_SHA ||
      proof?.migration_version!=="20261222103419" || proof?.baseline_migration_count!==320 ||
      proof?.schema_migration_count!==321 || proof?.schema_migration_head!=="20261222103419" ||
      proof?.verifier_file!=="scripts/acceptance/verify-charts2-mdundo-page-upload-v1.sql" ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==MDUndo_TYPES ||
      proof?.generated_candidate_types_sha256!==MDUndo_TYPES || proof?.schema_types_sha256!==MDUndo_TYPES))
    e.push("Mdundo exact ledger, types or verifier binding missing");
  const isMdundoResearcherUpload=proof?.proof_mode===MDUndo_RESEARCHER_UPLOAD_MODE;
  if(isMdundoResearcherUpload!==(migrationFile===MDUndo_RESEARCHER_UPLOAD_MIGRATION))
    e.push("Mdundo researcher-origin upload requires its exact migration replay proof");
  if(isMdundoResearcherUpload && (proof?.migration_sha256!==MDUndo_RESEARCHER_UPLOAD_SHA ||
      proof?.migration_version!=="20261229211303" || proof?.baseline_migration_count!==325 ||
      proof?.schema_migration_count!==326 || proof?.schema_migration_head!=="20261229211303" ||
      proof?.verifier_file!=="scripts/acceptance/verify-charts2-mdundo-page-upload-v1.sql" ||
      proof?.generated_baseline_types_sha256!==MDUndo_RESEARCHER_UPLOAD_BASE_TYPES ||
      !HEX64.test(proof?.generated_candidate_types_sha256??"") ||
      proof?.generated_candidate_types_sha256===MDUndo_RESEARCHER_UPLOAD_BASE_TYPES ||
      proof?.schema_types_sha256!==proof?.generated_candidate_types_sha256 ||
      proof?.supabase_cli_version!=="2.121.0" ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      !Number.isInteger(proof?.workflow_artifact_id) || proof.workflow_artifact_id<1 ||
      !/^sha256:[a-f0-9]{64}$/.test(proof?.workflow_artifact_digest??"")))
    e.push("Mdundo researcher-origin exact 325-to-326 schema and replay evidence missing");
  const isRecordingEnrichment=proof?.proof_mode===RECORDING_ENRICHMENT_MODE;
  if(isRecordingEnrichment!==(migrationFile===RECORDING_ENRICHMENT_MIGRATION))
    e.push("Recording enrichment requires its exact migration replay proof");
  if(isRecordingEnrichment && (proof?.migration_sha256!==RECORDING_ENRICHMENT_SHA ||
      proof?.migration_version!=="20261222124949" || proof?.baseline_migration_count!==321 ||
      proof?.schema_migration_count!==322 || proof?.schema_migration_head!=="20261222124949" ||
      proof?.verifier_file!=="scripts/acceptance/verify-mizizi-recording-automatic-enrichment-v1.sql" ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_GRANTS_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_GRANTS_TYPES ||
      proof?.schema_types_sha256!==RECORDING_GRANTS_TYPES))
    e.push("Recording enrichment exact ledger, schema and verifier binding missing");
  const isRecordingAdaptive=proof?.proof_mode===RECORDING_ADAPTIVE_MODE;
  if(isRecordingAdaptive!==(migrationFile===RECORDING_ADAPTIVE_MIGRATION))
    e.push("Pass 2 adaptive research requires its exact paired current-set replay proof");
  if(isRecordingAdaptive && (proof?.migration_sha256!==RECORDING_ADAPTIVE_SHA ||
      proof?.migration_version!=="20261227213037" || proof?.base_main_sha!==RECORDING_ADAPTIVE_BASE ||
      proof?.replay_candidate_head_sha!==RECORDING_ADAPTIVE_REPLAY_HEAD ||
      proof?.workflow_run_id!==RECORDING_ADAPTIVE_WORKFLOW_RUN ||
      proof?.baseline_migration_count!==323 || proof?.schema_migration_count!==324 ||
      proof?.schema_migration_head!=="20261227213037" ||
      proof?.verifier_file!==RECORDING_ADAPTIVE_VERIFIER ||
      proof?.verifier_git_blob_sha!==RECORDING_ADAPTIVE_VERIFIER_BLOB ||
      proof?.workflow_git_blob_sha!==RECORDING_ADAPTIVE_WORKFLOW_BLOB ||
      proof?.workflow_artifact_id!==RECORDING_ADAPTIVE_ARTIFACT_ID ||
      proof?.workflow_artifact_digest!==RECORDING_ADAPTIVE_ARTIFACT_DIGEST ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADAPTIVE_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADAPTIVE_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADAPTIVE_TYPES))
    e.push("Pass 2 exact full-ledger replay, schema and artifact binding missing");
  const isRecordingRegistryExecution=proof?.proof_mode===RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE;
  if(isRecordingRegistryExecution!==(migrationFile===RECORDING_REGISTRY_EXECUTION_MIGRATION))
    e.push("MIZIZI Registry execution requires its exact 326-to-327 migration proof");
  if(isRecordingRegistryExecution && (
      proof?.migration_sha256!==RECORDING_REGISTRY_EXECUTION_SHA ||
      proof?.migration_version!=="20261231091733" ||
      proof?.base_main_sha!==RECORDING_REGISTRY_EXECUTION_BASE ||
      proof?.replay_candidate_head_sha!==RECORDING_REGISTRY_EXECUTION_REPLAY_HEAD ||
      proof?.baseline_migration_count!==326 ||
      proof?.schema_migration_count!==327 ||
      proof?.schema_migration_head!=="20261231091733" ||
      proof?.schema_types_sha256!==RECORDING_REGISTRY_EXECUTION_TYPES ||
      proof?.generated_baseline_types_sha256!==RECORDING_REGISTRY_EXECUTION_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_REGISTRY_EXECUTION_TYPES ||
      proof?.workflow_name!==RECORDING_REGISTRY_EXECUTION_WORKFLOW ||
      proof?.workflow_run_id!==52967099991 ||
      proof?.workflow_git_blob_sha!=="e6a2cc3be55602a184542f67a4f5e6b3b2062245" ||
      proof?.verifier_file!=="scripts/acceptance/verify-mizizi-recording-pass3-registry-execution-v1.sql" ||
      proof?.verifier_git_blob_sha!=="21cc4efe2b308016cfe36b03e4858d61e188fad3" ||
      proof?.workflow_artifact_id!==18330950959 ||
      proof?.workflow_artifact_digest!=="sha256:ac09a6e1f7329d8496a65574ab57ca282b795cadc078a8ead86d4b7943206db2" ||
      proof?.supabase_cli_version!=="2.121.0" ||
      proof?.proof_scope!=="full_ledger_registry_execution_and_youtube_lead_contracts"))
    e.push("MIZIZI Registry execution exact full-ledger replay, artifact, schema parity or verifier binding missing");
  const isRecordingPass3=proof?.proof_mode===RECORDING_PASS3_SCHEMA_MODE;
  if(isRecordingPass3!==(migrationFile===RECORDING_PASS3_MIGRATION))
    e.push("Pass 3 schema replay evidence is limited to its exact migration");
  if(isRecordingPass3 && (proof?.migration_version!==RECORDING_PASS3_VERSION ||
      proof?.baseline_migration_count!==324 || proof?.schema_migration_count!==325 ||
      proof?.schema_migration_head!==RECORDING_PASS3_VERSION ||
      proof?.verifier_file!==RECORDING_PASS3_VERIFIER ||
      proof?.proof_scope!=="schema_authority_and_admin_contract_only" ||
      proof?.supabase_cli_version!=="2.121.0" ||
      !HEX64.test(proof?.generated_baseline_types_sha256??"") ||
      !HEX64.test(proof?.generated_candidate_types_sha256??"") ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") ||
      !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256===proof?.generated_candidate_types_sha256 ||
      proof?.generated_candidate_types_sha256!==proof?.schema_types_sha256 ||
      !Number.isInteger(proof?.workflow_artifact_id) || proof.workflow_artifact_id<1 ||
      !/^sha256:[a-f0-9]{64}$/.test(proof?.workflow_artifact_digest??"")))
    e.push("Pass 3 exact 324-to-325 schema, artifact and generated-types evidence missing");
  const isRecordingGrants=proof?.proof_mode===RECORDING_GRANTS_MODE;
  if(isRecordingGrants!==(migrationFile===RECORDING_GRANTS_MIGRATION))
    e.push("Recording grants require their exact migration replay proof");
  if(isRecordingGrants && (proof?.migration_sha256!==RECORDING_GRANTS_SHA ||
      proof?.migration_version!=="20261221200014" || proof?.baseline_migration_count!==319 ||
      proof?.schema_migration_count!==320 || proof?.schema_migration_head!=="20261221200014" ||
      proof?.verifier_file!=="scripts/acceptance/verify-mizizi-recording-research-grants-v1.sql" ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_GRANTS_BASE_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_GRANTS_TYPES ||
      proof?.schema_types_sha256!==RECORDING_GRANTS_TYPES))
    e.push("Recording grants exact ledger, schema and verifier binding missing");
  const isRecordingDiscography=proof?.proof_mode===RECORDING_DISCOGRAPHY_MODE;
  if(isRecordingDiscography!==(migrationFile===RECORDING_DISCOGRAPHY_MIGRATION))
    e.push("Recording discography requires its exact migration replay proof");
  if(isRecordingDiscography && (proof?.migration_sha256!==RECORDING_DISCOGRAPHY_SHA ||
      proof?.migration_version!=="20261221182411" || proof?.baseline_migration_count!==318 ||
      proof?.schema_migration_count!==319 || proof?.schema_migration_head!=="20261221182411" ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording discography ledger, type parity or verifier binding missing");
  const isRecordingDuration=proof?.proof_mode===RECORDING_DURATION_MODE;
  if(isRecordingDuration!==(migrationFile===RECORDING_DURATION_MIGRATION))
    e.push("Recording duration requires its exact migration replay proof");
  if(isRecordingDuration && (proof?.migration_sha256!==RECORDING_DURATION_SHA ||
      proof?.migration_version!=="20261221170640" || proof?.baseline_migration_count!==317 ||
      proof?.schema_migration_count!==318 || proof?.schema_migration_head!=="20261221170640" ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording duration ledger, type parity or verifier binding missing");
  const isRecordingAnchor=proof?.proof_mode===RECORDING_CHART_ANCHORED_MODE;
  if(isRecordingAnchor!==(migrationFile===RECORDING_CHART_ANCHORED_MIGRATION))
    e.push("Recording chart-anchored admission requires its exact migration replay proof");
  if(isRecordingAnchor && (proof?.migration_sha256!==RECORDING_CHART_ANCHORED_SHA ||
      proof?.migration_version!=="20261221154008" ||
      proof?.baseline_migration_count!==316 || proof?.schema_migration_count!==317 ||
      proof?.schema_migration_head!=="20261221154008" ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording chart-anchored ledger, type parity or verifier binding missing");
  const isRecordingLifecycle=proof?.proof_mode===RECORDING_WORKER_LIFECYCLE_MODE;
  if(isRecordingLifecycle!==(migrationFile===RECORDING_WORKER_LIFECYCLE_MIGRATION))
    e.push("Recording worker lifecycle requires its exact migration replay proof");
  if(isRecordingLifecycle && (proof?.migration_sha256!==RECORDING_WORKER_LIFECYCLE_SHA ||
      proof?.migration_version!=="20261221134500" ||
      proof?.baseline_migration_count!==315 || proof?.schema_migration_count!==316 ||
      proof?.schema_migration_head!=="20261221134500" ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording lifecycle ledger, public type parity or verifier binding missing");
  const isRecordingPermissionRemoval=proof?.proof_mode===RECORDING_PERMISSION_REMOVAL_MODE;
  if(isRecordingPermissionRemoval!==(migrationFile===RECORDING_PERMISSION_REMOVAL_MIGRATION))
    e.push("Recording permission removal requires its own exact migration replay proof");
  if(isRecordingPermissionRemoval && (proof?.migration_sha256!==RECORDING_PERMISSION_REMOVAL_SHA ||
      proof?.migration_version!=="20261221103000" ||
      proof?.baseline_migration_count!==314 || proof?.schema_migration_count!==315 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording permission removal ledger, type parity or verifier binding missing");
  const isRecordingClasses=proof?.proof_mode===RECORDING_CLASSES_CI_REPLAY_PROOF_MODE;
  if(isRecordingClasses!==(migrationFile===RECORDING_CLASSES_MIGRATION))
    e.push("Recording source classes require their exact migration replay proof");
  if(isRecordingClasses && (proof?.migration_sha256!==RECORDING_CLASSES_SHA ||
      proof?.migration_version!=="20261220190000" ||
      proof?.baseline_migration_count!==313 || proof?.schema_migration_count!==314 ||
      proof?.verifier_file!==RECORDING_RESEARCH_VERIFIER ||
      !HEX40.test(proof?.verifier_git_blob_sha??"") || !HEX40.test(proof?.workflow_git_blob_sha??"") ||
      proof?.generated_baseline_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.generated_candidate_types_sha256!==RECORDING_ADMIN_TYPES ||
      proof?.schema_types_sha256!==RECORDING_ADMIN_TYPES))
    e.push("Recording source classes exact ledger, public type parity or verifier binding missing");
  const expectedWorkflow = isRecordingRegistryExecution ? RECORDING_REGISTRY_EXECUTION_WORKFLOW : isRecordingPass3 ? RECORDING_PASS3_WORKFLOW : isRecordingEnrichment || isRecordingAdaptive ? "MIZIZI Recording Enrichment Replay" : isMdundoResearcherUpload || isMdundo ? MDUndo_WORKFLOW : (isRecordingGrants || isRecordingDiscography || isRecordingDuration || isRecordingAnchor || isRecordingLifecycle || isRecordingPermissionRemoval || isRecordingClasses || isRecordingWorker || isRecordingResearch || isRecordingEngine || isRecordingAdmin || isRecordingIsrc || isRecordingServer) ? RECORDING_RESEARCH_WORKFLOW : isCharts2 || isTerms || isSeo || isRegistry || isSeoPublicRows || isStatement || isRecordingKnowledgeResolution ? CHARTS2_CI_WORKFLOW : WORKFLOW;
  const expectedMarkers = isRecordingRegistryExecution ? RECORDING_REGISTRY_EXECUTION_CI_MARKERS : isRecordingPass3 ? RECORDING_PASS3_SCHEMA_CI_MARKERS : isRecordingAdaptive ? RECORDING_ADAPTIVE_MARKERS : isRecordingEnrichment ? RECORDING_ENRICHMENT_MARKERS : isRecordingKnowledgeResolution ? RECORDING_KNOWLEDGE_RESOLUTION_CI_MARKERS : isMdundoResearcherUpload ? MDUndo_RESEARCHER_UPLOAD_MARKERS : isMdundo ? MDUndo_MARKERS : isRecordingGrants ? RECORDING_GRANTS_MARKERS : isRecordingDiscography ? RECORDING_DISCOGRAPHY_MARKERS : isRecordingDuration ? RECORDING_DURATION_MARKERS : isRecordingAnchor ? RECORDING_CHART_ANCHORED_MARKERS : isRecordingLifecycle ? RECORDING_WORKER_LIFECYCLE_MARKERS : isRecordingPermissionRemoval ? RECORDING_PERMISSION_REMOVAL_MARKERS : isRecordingClasses ? RECORDING_CLASSES_CI_MARKERS : isRecordingWorker ? RECORDING_WORKER_CI_MARKERS : isRecordingServer ? RECORDING_SERVER_CI_MARKERS : isRecordingIsrc ? RECORDING_ISRC_CI_MARKERS : isRecordingAdmin ? RECORDING_ADMIN_CI_MARKERS : isRecordingEngine ? RECORDING_ENGINE_CI_MARKERS : isRecordingResearch ? RECORDING_RESEARCH_CI_MARKERS : isStatement ? SEO_STATEMENT_CI_MARKERS : isSeoPublicRows ? SEO_PUBLIC_ROWS_CI_MARKERS : isRegistry ? REGISTRY_CI_MARKERS : isSeo ? SEO_CI_MARKERS : isTerms ? TERMS_CI_MARKERS : isCharts2 ? CHARTS2_CI_MARKERS : CI_MARKERS;
  if(proof?.workflow_name!==expectedWorkflow || !Number.isInteger(proof?.workflow_run_id)||
      proof.workflow_run_id<1 || proof?.workflow_run_url!==
      "https://github.com/bjuta/wakilisha/actions/runs/"+proof.workflow_run_id)
    e.push("disposable CI workflow evidence URL/identity mismatch");
  if(proof?.workflow_conclusion!=="success" || proof?.workflow_event!=="pull_request")
    e.push("disposable CI requires successful pull-request workflow evidence");
  if(!Array.isArray(proof?.ci_markers) || proof.ci_markers.length!==expectedMarkers.length ||
      !expectedMarkers.every((marker,index)=>proof.ci_markers[index]===marker))
    e.push("disposable CI missing ordered independent replay/auth/storage/cleanup markers");
  if(proof?.baseline_replay!=="pass" || proof?.candidate_apply!=="pass" ||
      proof?.verifier!=="pass" || proof?.cleanup!=="pass")
    e.push("disposable CI results must all pass");
  if(!HEX64.test(proof?.schema_types_sha256??""))
    e.push("disposable CI schema types digest invalid");
  if(!Number.isInteger(proof?.schema_migration_count)||proof.schema_migration_count<1)
    e.push("disposable CI migration count invalid");
  const version=path.basename(migrationFile).match(/^(\d{14})_/ )?.[1];
  if(proof?.schema_migration_head!==(isSeoPublicRows ? SEO_PUBLIC_ROWS_FINAL_HEAD : isRecordingEngine ? RECORDING_ENGINE_FINAL_HEAD : version))e.push("disposable CI migration head mismatch");
  if(!Number.isFinite(Date.parse(proof?.verified_at??"")))
    e.push("disposable CI proof timestamp invalid");
  return e;
}
export function validateDisposableCiReplayRepositoryState({
  changedActive,proofs,mergeBase,baseline,migrations,latestMigration,actualTypesSha256,
}){
  const errors=[...validateSeoPublicRowsPair(changedActive,proofs),...validateRecordingEnginePair(changedActive,proofs)];
  const statementLatest=changedActive.at(-1)?.path===SEO_STATEMENT_MIGRATION&&proofs.get(SEO_STATEMENT_MIGRATION)?.proof_mode===SEO_STATEMENT_CI_REPLAY_PROOF_MODE;
  // The newest changed migration owns the full current-set clean replay.
  // Earlier CI and offline receipts remain immutable historical evidence,
  // and may legitimately cover smaller additive migration filename sets.
  const latestEntry=changedActive.at(-1);
  const latestProof=proofs.get(latestEntry?.path);
  if(!isDisposableCiReplayProof(latestProof)){
    errors.push("latest active migration must carry current unlinked CI proof");
    return errors;
  }
  for(const entry of changedActive){
    const proof=proofs.get(entry.path);
    if(!isDisposableCiReplayProof(proof) &&
       proof?.proof_mode!=="offline_operator_clean_replay_v1")continue;
    const replay=proof.replay_candidate_head_sha;
    if(!HEX40.test(replay??"") ||
       git(["merge-base","--is-ancestor",replay,"HEAD"],{allowFailure:true}).status!==0)
      errors.push("disposable/earlier offline replay head must be ancestor of current head");
    const atReplay=git(["rev-parse",replay+":"+entry.path],{allowFailure:true});
    const atHead=git(["hash-object",entry.path],{allowFailure:true});
    if(atReplay.status!==0 || atHead.status!==0 ||
       atReplay.stdout.trim()!==atHead.stdout.trim())
      errors.push(entry.path+": migration bytes changed since accepted replay");
    const typesReplay=git(["rev-parse",replay+":"+TYPE_FILE],{allowFailure:true});
    const typesNow=git(["hash-object",TYPE_FILE],{allowFailure:true});
    if(typesReplay.status!==0 || typesNow.status!==0 ||
       typesReplay.stdout.trim()!==typesNow.stdout.trim())
      errors.push("replay-accepted database types changed since verification");
    const atReplayNames=git(["ls-tree","-r","--name-only",replay,"--",MIGRATIONS_DIR],
      {allowFailure:true}).stdout.split(/\r?\n/).filter(x=>x.endsWith(".sql"))
      .map(x=>path.basename(x)).sort();
    const paired=proof.proof_mode===SEO_PUBLIC_ROWS_CI_REPLAY_PROOF_MODE;
    const statement=proof.proof_mode===SEO_STATEMENT_CI_REPLAY_PROOF_MODE;
    const recordingEngine=proof.proof_mode===RECORDING_ENGINE_CI_REPLAY_PROOF_MODE;
    const recordingKnowledgeResolution=proof.proof_mode===RECORDING_KNOWLEDGE_RESOLUTION_MODE;
    const recordingAdmin=proof.proof_mode===RECORDING_ADMIN_CI_REPLAY_PROOF_MODE;
    const recordingIsrc=proof.proof_mode===RECORDING_ISRC_CI_REPLAY_PROOF_MODE;
    const recordingServer=proof.proof_mode===RECORDING_SERVER_CI_REPLAY_PROOF_MODE;
    const recordingWorker=proof.proof_mode===RECORDING_WORKER_CI_REPLAY_PROOF_MODE;
    const recordingClasses=proof.proof_mode===RECORDING_CLASSES_CI_REPLAY_PROOF_MODE;
    const mdundo=proof.proof_mode===MDUndo_MODE;
    const mdundoResearcherUpload=proof.proof_mode===MDUndo_RESEARCHER_UPLOAD_MODE;
    const recordingPass3=proof.proof_mode===RECORDING_PASS3_SCHEMA_MODE;
    const recordingRegistryExecution=proof.proof_mode===RECORDING_REGISTRY_EXECUTION_YOUTUBE_LEAD_MODE;
    const recordingEnrichment=proof.proof_mode===RECORDING_ENRICHMENT_MODE;
    const recordingAdaptive=proof.proof_mode===RECORDING_ADAPTIVE_MODE;
    const recordingGrants=proof.proof_mode===RECORDING_GRANTS_MODE;
    const recordingDiscography=proof.proof_mode===RECORDING_DISCOGRAPHY_MODE;
    const recordingDuration=proof.proof_mode===RECORDING_DURATION_MODE;
    const recordingAnchor=proof.proof_mode===RECORDING_CHART_ANCHORED_MODE;
    const recordingLifecycle=proof.proof_mode===RECORDING_WORKER_LIFECYCLE_MODE;
    const recordingPermissionRemoval=proof.proof_mode===RECORDING_PERMISSION_REMOVAL_MODE;
    if(mdundo || mdundoResearcherUpload || recordingPass3 || recordingRegistryExecution || recordingEnrichment || recordingAdaptive || recordingKnowledgeResolution || recordingGrants || recordingDiscography || recordingDuration || recordingAnchor || recordingLifecycle || recordingPermissionRemoval || recordingClasses || recordingEngine || recordingAdmin || recordingIsrc || recordingServer || recordingWorker || proof.proof_mode===RECORDING_RESEARCH_CI_REPLAY_PROOF_MODE){
      const delta=git(["diff","--name-status",mergeBase,replay,"--",MIGRATIONS_DIR],{allowFailure:true});
      const expectedDelta=recordingRegistryExecution ? "A\t"+RECORDING_REGISTRY_EXECUTION_MIGRATION : recordingPass3 ? "A\t"+RECORDING_PASS3_MIGRATION : recordingAdaptive ? "A\t"+RECORDING_ADAPTIVE_MIGRATION : recordingEnrichment ? "A\t"+RECORDING_ENRICHMENT_MIGRATION : recordingKnowledgeResolution ? "A\t"+RECORDING_KNOWLEDGE_RESOLUTION_MIGRATION : mdundoResearcherUpload ? "A\t"+MDUndo_RESEARCHER_UPLOAD_MIGRATION : mdundo ? "A\t"+MDUndo_MIGRATION : recordingGrants ? "A\t"+RECORDING_GRANTS_MIGRATION : recordingDiscography ? "A\t"+RECORDING_DISCOGRAPHY_MIGRATION : recordingDuration ? "A\t"+RECORDING_DURATION_MIGRATION : recordingAnchor ? "A\t"+RECORDING_CHART_ANCHORED_MIGRATION : recordingLifecycle ? "A\t"+RECORDING_WORKER_LIFECYCLE_MIGRATION : recordingPermissionRemoval ? "A\t"+RECORDING_PERMISSION_REMOVAL_MIGRATION : recordingClasses ? "A\t"+RECORDING_CLASSES_MIGRATION : recordingWorker ? "A\t"+RECORDING_WORKER_MIGRATION : recordingServer ? "A\t"+RECORDING_SERVER_MIGRATION : recordingIsrc ? "A\t"+RECORDING_ISRC_MIGRATION : recordingEngine ? Object.keys(RECORDING_ENGINE_PAIR).map(file=>"A\t"+file).join("\n") : "A\t"+(recordingAdmin ? RECORDING_ADMIN_MIGRATION : RECORDING_RESEARCH_MIGRATION);
      if(delta.status!==0 || delta.stdout.trim()!==expectedDelta)
        errors.push("Recording research replay must add only its exact migration set to the accepted baseline");
      const baselineTypes=git(["rev-parse",mergeBase+":"+TYPE_FILE],{allowFailure:true});
      if(mdundoResearcherUpload){
        const baselineTypesContent=git(["show",mergeBase+":"+TYPE_FILE],{allowFailure:true});
        const candidateTypesContent=git(["show",replay+":"+TYPE_FILE],{allowFailure:true});
        const sha256=value=>crypto.createHash("sha256").update(value).digest("hex");
        if(baselineTypes.status!==0 || baselineTypesContent.status!==0 || candidateTypesContent.status!==0 ||
           sha256(baselineTypesContent.stdout)!==MDUndo_RESEARCHER_UPLOAD_BASE_TYPES ||
           sha256(baselineTypesContent.stdout)!==proof.generated_baseline_types_sha256 ||
           sha256(candidateTypesContent.stdout)!==proof.generated_candidate_types_sha256 ||
           proof.generated_candidate_types_sha256!==proof.schema_types_sha256 ||
           proof.generated_baseline_types_sha256===proof.generated_candidate_types_sha256)
          errors.push("Mdundo researcher-origin committed types do not bind the exact generated 325-to-326 schema");
      }else if(recordingRegistryExecution){
        const baselineTypesContent=git(["show",mergeBase+":"+TYPE_FILE],{allowFailure:true});
        const candidateTypesContent=git(["show",replay+":"+TYPE_FILE],{allowFailure:true});
        const sha256=value=>crypto.createHash("sha256").update(value).digest("hex");
        if(baselineTypes.status!==0 || baselineTypesContent.status!==0 || candidateTypesContent.status!==0 ||
           sha256(baselineTypesContent.stdout)!==RECORDING_REGISTRY_EXECUTION_TYPES ||
           sha256(candidateTypesContent.stdout)!==RECORDING_REGISTRY_EXECUTION_TYPES ||
           sha256(baselineTypesContent.stdout)!==proof.generated_baseline_types_sha256 ||
           sha256(candidateTypesContent.stdout)!==proof.generated_candidate_types_sha256 ||
           proof.generated_baseline_types_sha256!==proof.generated_candidate_types_sha256 ||
           proof.generated_candidate_types_sha256!==proof.schema_types_sha256)
          errors.push("MIZIZI Registry execution must bind unchanged generated 326-to-327 public types");
      }else if(recordingPass3){
        const baselineTypesContent=git(["show",mergeBase+":"+TYPE_FILE],{allowFailure:true});
        const candidateTypesContent=git(["show",replay+":"+TYPE_FILE],{allowFailure:true});
        const sha256=value=>crypto.createHash("sha256").update(value).digest("hex");
        if(baselineTypes.status!==0 || baselineTypesContent.status!==0 || candidateTypesContent.status!==0 ||
           sha256(baselineTypesContent.stdout)!==proof.generated_baseline_types_sha256 ||
           sha256(candidateTypesContent.stdout)!==proof.generated_candidate_types_sha256 ||
           proof.generated_candidate_types_sha256!==proof.schema_types_sha256 ||
           proof.generated_baseline_types_sha256===proof.generated_candidate_types_sha256)
          errors.push("Pass 3 committed types must bind distinct generated baseline and candidate schemas");
      }else if(baselineTypes.status!==0 || baselineTypes.stdout.trim()!==typesReplay.stdout.trim()){
        errors.push("Recording research committed public types do not match the required schema transition");
      }
      const workflowFile=recordingRegistryExecution ? RECORDING_REGISTRY_EXECUTION_WORKFLOW_FILE : recordingPass3 ? RECORDING_PASS3_WORKFLOW_FILE : recordingEnrichment || recordingAdaptive ? RECORDING_ENRICHMENT_WORKFLOW : recordingKnowledgeResolution ? RECORDING_KNOWLEDGE_RESOLUTION_WORKFLOW : mdundoResearcherUpload || mdundo ? MDUndo_WORKFLOW_FILE : RECORDING_RESEARCH_WORKFLOW_FILE;
      const verifierFile=recordingRegistryExecution || recordingPass3 || mdundoResearcherUpload || mdundo || recordingEnrichment || recordingAdaptive || recordingGrants || recordingKnowledgeResolution ? proof.verifier_file : RECORDING_RESEARCH_VERIFIER;
      for(const [file,blob] of [[workflowFile,proof.workflow_git_blob_sha],[verifierFile,proof.verifier_git_blob_sha]]){
        const then=git(["rev-parse",replay+":"+file],{allowFailure:true});
        const now=git(["hash-object",file],{allowFailure:true});
        if(then.status!==0 || now.status!==0 || then.stdout.trim()!==blob || now.stdout.trim()!==blob)
          errors.push("Recording research replay verifier/workflow bytes changed: "+file);
      }
      if(recordingKnowledgeResolution){
        const file=proof.focused_workflow_file;
        const blob=proof.focused_workflow_git_blob_sha;
        const then=git(["rev-parse",replay+":"+file],{allowFailure:true});
        const now=git(["hash-object",file],{allowFailure:true});
        if(file!==RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW || blob!==RECORDING_KNOWLEDGE_RESOLUTION_FOCUSED_WORKFLOW_BLOB ||
           then.status!==0 || now.status!==0 || then.stdout.trim()!==blob || now.stdout.trim()!==RECORDING_FOCUSED_WORKFLOW_CURRENT_BLOB)
          errors.push("Recording knowledge resolution focused test workflow bytes changed since replay");
      }
    }
    if (paired||statement) {
      for (const [file,blob] of [[SEO_PUBLIC_ROWS_RUNNER,statement?proof.verifier_git_blob_sha:SEO_PUBLIC_ROWS_RUNNER_BLOB],
          [SEO_PUBLIC_ROWS_WORKFLOW,statement?proof.workflow_git_blob_sha:SEO_PUBLIC_ROWS_WORKFLOW_BLOB],
          ...(statement?[["supabase/roles.sql",proof.local_roles_git_blob_sha],["scripts/acceptance/seo-managed-statement-fixture.sql",proof.statement_fixture_git_blob_sha],["scripts/acceptance/verify-seo-managed-statement-ci.mjs",proof.statement_driver_git_blob_sha]]:[])]) {
        const then=git(["rev-parse",replay+":"+file],{allowFailure:true});
        const now=git(["hash-object",file],{allowFailure:true});
        if (then.status!==0 || now.status!==0 || then.stdout.trim()!==blob || (!(paired&&statementLatest)&&now.stdout.trim()!==blob))
          errors.push("SEO public rows CI verifier/workflow bytes changed since replay: "+file);
      }
    }
    if(proof.schema_types_sha256!==actualTypesSha256 ||
       proof.schema_migration_count!==atReplayNames.length ||
       proof.schema_migration_head!==(paired ? SEO_PUBLIC_ROWS_FINAL_HEAD : recordingEngine ? RECORDING_ENGINE_FINAL_HEAD : path.basename(entry.path).slice(0,14)))
      errors.push(entry.path+": proof metadata does not match its actual accepted replay");
    if(entry.path===latestEntry.path){
      if(JSON.stringify(atReplayNames)!==JSON.stringify(migrations))
        errors.push("disposable CI migration filename set changed since latest replay");
      if(proof.schema_migration_count!==migrations.length ||
         proof.schema_migration_head!==path.basename(latestMigration).slice(0,14))
        errors.push("disposable CI latest proof does not bind active migration head");
    }else{
      const changes=git(["diff","--name-status",replay,"HEAD","--",MIGRATIONS_DIR],
        {allowFailure:true});
      if(changes.status!==0 || changes.stdout.split(/\r?\n/)
         .filter(Boolean).some(line=>!/^A\t(?:supabase\/migrations\/)\d{14}_[\w-]+\.sql$/.test(line)))
        errors.push(entry.path+": historical replay migration set changed non-additively");
    }
  }
  const seal=baseline.schemaSeal??{};
  const newest=proofs.get(changedActive.at(-1).path);
  if(seal.mode!==DISPOSABLE_CI_SCHEMA_SEAL_MODE ||
      seal.sourceProjectRef!==DISPOSABLE_CI_SOURCE ||
      seal.baseMainSha!==mergeBase ||
      seal.replayCandidateHeadSha!==newest.replay_candidate_head_sha ||
      seal.workflowRunId!==newest.workflow_run_id ||
      seal.migrationHead!==newest.schema_migration_head ||
      baseline.typesSha256!==actualTypesSha256 ||
      baseline.migrationCount!==migrations.length ||
      baseline.latestMigration!==latestMigration)
    errors.push("disposable CI schema seal does not match clean replay candidate, base, and current schema");
  return errors;
}


