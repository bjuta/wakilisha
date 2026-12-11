#!/usr/bin/env bash
# Exact reviewed distinct Registry migration only, in the existing unlinked CI job.
set -euo pipefail
MIG=supabase/migrations/20261211142702_reviewed_distinct_recording_slug_planner.sql
VERIFY=scripts/control-plane/verify-public-music-identity-track-review-decision-authority-v1.sql
FIXTURE=scripts/acceptance/reviewed-distinct-recording-disposable.sql
BASE=${1:?exact PR base required}
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == pull_request ]]
test "$BASE" = 554310f35c3a69bc70f4d6f99d3a384bd02bbf37
test ! -e supabase/.temp/project-ref
test -z "${SUPABASE_ACCESS_TOKEN:-}${SUPABASE_PROJECT_REF:-}${SUPABASE_DB_PASSWORD:-}${DATABASE_URL:-}${SUPABASE_DB_URL:-}"
test "$(git diff --name-status "$BASE" HEAD -- supabase/migrations)" = "$(printf 'A\t%s' "$MIG")"
test "$(sha256sum "$MIG" | cut -d' ' -f1)" = f0f5702f1b351a4499ce45a30c7a93f36ec184dcb5daa319afb34da5800e6f13
test "$(sha256sum "$VERIFY" | cut -d' ' -f1)" = 8ae7570501ff716c566996a2baf9ef814234fe1a5e7b77ac2ec9642064ef253c
test "$(sha256sum "$FIXTURE" | cut -d' ' -f1)" = 41f66e643f887d43e9075ef04d09c4c108264d04506e521593707b34c974a5c6
test -z "$(docker ps -a --filter 'name=^supabase_db_' --format '{{.Names}}')"
test "$(supabase --version)" = 2.121.0
ROOT=$(mktemp -d)
restore() {
  if [ -d "$ROOT/migrations" ]; then
    rmdir supabase/migrations
    mv "$ROOT/migrations" supabase/migrations
  fi
  if [ -f "$ROOT/candidate.sql" ]; then mv "$ROOT/candidate.sql" "$MIG"; fi
}
trap restore EXIT
mv supabase/migrations "$ROOT/migrations"
mkdir supabase/migrations
supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
DB=$(docker ps --filter 'name=^supabase_db_' --format '{{.Names}}')
test -n "$DB"
test "$(printf '%s\n' "$DB" | wc -l | tr -d ' ')" = 1
psql_local() { docker exec -i "$DB" psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
psql_local -c 'ALTER SYSTEM SET cron.launch_active_jobs = off'
psql_local -qAt -c 'SELECT pg_reload_conf()' >/dev/null
for attempt in 1 2 3 4 5; do
  if [ "$(psql_local -qAt -c 'SHOW cron.launch_active_jobs')" = off ]; then break; fi
  sleep 1
done
test "$(psql_local -qAt -c 'SHOW cron.launch_active_jobs')" = off
psql_local -c 'CREATE EXTENSION IF NOT EXISTS pg_cron'
restore
mv "$MIG" "$ROOT/candidate.sql"
supabase migration up --local
ledger() {
  find supabase/migrations -maxdepth 1 -name '*.sql' -type f -printf '%f\n' | cut -d_ -f1 | LC_ALL=C sort > "$ROOT/expected-ledger.txt"
  psql_local -qAt -c 'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version' > "$ROOT/actual-ledger.txt"
  diff -u "$ROOT/expected-ledger.txt" "$ROOT/actual-ledger.txt"
  test "$(wc -l < "$ROOT/actual-ledger.txt" | tr -d ' ')" = "$1"
}
ledger 291
supabase gen types typescript --local --schema public,editorial > "$ROOT/baseline.types.ts"
echo REGISTRY_CI_EXACT_BASELINE_LEDGER=PASS
restore
supabase migration up --local
ledger 292
echo REGISTRY_CI_EXACT_CANDIDATE_LEDGER=PASS
supabase gen types typescript --local --schema public,editorial > "$ROOT/candidate.types.ts"
cmp "$ROOT/baseline.types.ts" "$ROOT/candidate.types.ts"
git show "$BASE:src/types/database.types.ts" > "$ROOT/accepted.types.ts"
cmp "$ROOT/accepted.types.ts" src/types/database.types.ts
printf 'REGISTRY_CI_GENERATED_BASELINE_SHA256=%s\n' "$(sha256sum "$ROOT/baseline.types.ts" | cut -d' ' -f1)"
printf 'REGISTRY_CI_GENERATED_CANDIDATE_SHA256=%s\n' "$(sha256sum "$ROOT/candidate.types.ts" | cut -d' ' -f1)"
printf 'REGISTRY_CI_COMMITTED_TYPES_SHA256=%s\n' "$(sha256sum src/types/database.types.ts | cut -d' ' -f1)"
printf 'REGISTRY_CI_REPLAY_HEAD=%s\n' "$(git rev-parse HEAD)"
echo REGISTRY_CI_PUBLIC_EDITORIAL_TYPES_UNCHANGED=PASS
psql_local < "$VERIFY"
echo REGISTRY_CI_PLANNER_VERIFIER=PASS
psql_local < "$FIXTURE" 2>&1 | tee "$ROOT/fixture.log"
for marker in UNREVIEWED_REFUSED PROJECT_AND_SLUG_DENIAL TERMINAL_PAYLOAD RECORDED_DECISION_AND_GRANT STALE_EVIDENCE_REFUSED EXECUTOR_VERIFIER_AND_PRESERVATION REVIEW_FINALIZATION IDEMPOTENT_REPLAY ROLLBACK; do
  grep -F "REGISTRY_BEHAVIOR_${marker}=PASS" "$ROOT/fixture.log" >/dev/null
done
ledger 292
test "$(psql_local -qAt -c 'SHOW cron.launch_active_jobs')" = off
echo REGISTRY_CI_EXACT_REVIEWED_BEHAVIOR=PASS
