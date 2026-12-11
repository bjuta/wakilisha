#!/usr/bin/env bash
# Only the existing disposable SQL CI job may invoke this milestone-specific replay.
set -euo pipefail
MIG=supabase/migrations/20261210141458_seo_governed_publication_evidence.sql
VERIFY=scripts/control-plane/verify-seo-governed-publication-evidence.sql
BASE=${1:?exact pull request base required}
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == pull_request ]]
[[ $BASE =~ ^[0-9a-f]{40}$ ]]
test ! -e supabase/.temp/project-ref
test -z "${SUPABASE_ACCESS_TOKEN:-}${SUPABASE_PROJECT_REF:-}${SUPABASE_DB_PASSWORD:-}${DATABASE_URL:-}${SUPABASE_DB_URL:-}"
test "$(git diff --name-status "$BASE" HEAD -- supabase/migrations)" = "$(printf 'A\t%s' "$MIG")"
test "$(sha256sum "$MIG" | cut -d' ' -f1)" = f770187fc96885ecb5ed2186c47b4a5cafa025ff6d47d9f5c97ac4f0a68fcb3f
test "$(sha256sum "$VERIFY" | cut -d' ' -f1)" = 2165c4d7eb6182cda2e25dcc7e5bee18f33ed75620de7664ae382c2cfbb00e6e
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
test "$(psql_local -qAt -c "SELECT (to_regclass('cron.job') IS NOT NULL AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL)::text")" = true
restore
mv "$MIG" "$ROOT/candidate.sql"
supabase migration up --local
ledger() {
  find supabase/migrations -maxdepth 1 -name '*.sql' -type f -printf '%f\n' | cut -d_ -f1 | LC_ALL=C sort > "$ROOT/expected-ledger.txt"
  psql_local -qAt -c 'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version' > "$ROOT/actual-ledger.txt"
  diff -u "$ROOT/expected-ledger.txt" "$ROOT/actual-ledger.txt"
  test "$(wc -l < "$ROOT/actual-ledger.txt" | tr -d ' ')" = "$1"
}
ledger 290
psql_local <<'SQL'
DO $role$
BEGIN
  IF to_regrole('supabase_read_only_user') IS NULL THEN
    CREATE ROLE supabase_read_only_user NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION BYPASSRLS;
  END IF;
END;
$role$;
GRANT USAGE ON SCHEMA editorial TO supabase_read_only_user;
GRANT supabase_read_only_user TO supabase_admin;
SQL
supabase gen types typescript --local --schema public,editorial > "$ROOT/baseline.types.ts"
echo SEO_CI_EXACT_BASELINE_LEDGER=PASS
restore
supabase migration up --local
ledger 291
supabase gen types typescript --local --schema public,editorial > "$ROOT/candidate.types.ts"
git show "$BASE:src/types/database.types.ts" > "$ROOT/accepted.types.ts"
node --input-type=module - "$ROOT" <<'NODE'
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=process.argv[2];
const read=p=>fs.readFileSync(p,'utf8');
function withoutNewFunction(s) {
  // Generator schema order is not authority. Locate the exact declaration
  // inside editorial.Functions, then compare every other byte unchanged.
  const database=/^export type Database = \{\r?\n([\s\S]*?)^\}/m.exec(s);
  assert(database,'generated Database type missing');
  const headers=[...database[1].matchAll(/^  ([a-zA-Z_][a-zA-Z_0-9]*): \{\r?$/gm)];
  const editorial=headers.filter(m=>m[1]==='editorial');
  assert.equal(editorial.length,1,'editorial schema missing; headers='+headers.map(m=>m[1]).join(','));
  const header=editorial[0];
  const start=header.index+header[0].length;
  const end=headers[headers.indexOf(header)+1]?.index??database[1].length;
  const body=database[1].slice(start,end);
  const re=/^      seo_governed_publication_evidence_v1:[ \t]*\{\s*Args:\s*(?:Record<PropertyKey, never>|never);?\s*Returns:\s*Json;?\s*\}\r?\n/gm;
  const matches=[...body.matchAll(re)];
  assert.equal(matches.length,1,'expected one generated private function declaration in editorial');
  const match=matches[0];
  const section=[...body.slice(0,match.index).matchAll(/^    (Tables|Views|Functions|Enums|CompositeTypes): \{\r?$/gm)].at(-1);
  assert.equal(section?.[1],'Functions','SEO declaration is not an editorial function');
  const offset=database.index+database[0].indexOf('\n')+1+start+match.index;
  assert.equal(s.slice(offset,offset+match[0].length),match[0],'schema declaration offset mismatch');
  return s.slice(0,offset)+s.slice(offset+match[0].length);
}
assert.equal(withoutNewFunction(read(root+'/candidate.types.ts')),read(root+'/baseline.types.ts'),'unexpected local generated schema delta');
assert.equal(withoutNewFunction(read('src/types/database.types.ts')),read(root+'/accepted.types.ts'),'unexpected committed schema delta');
NODE
printf 'SEO_CI_COMMITTED_TYPES_SHA256=%s\n' "$(sha256sum src/types/database.types.ts | cut -d' ' -f1)"
printf 'SEO_CI_GENERATED_BASELINE_SHA256=%s\n' "$(sha256sum "$ROOT/baseline.types.ts" | cut -d' ' -f1)"
printf 'SEO_CI_GENERATED_CANDIDATE_SHA256=%s\n' "$(sha256sum "$ROOT/candidate.types.ts" | cut -d' ' -f1)"
printf 'SEO_CI_REPLAY_HEAD=%s\n' "$(git rev-parse HEAD)"
echo SEO_CI_EXACT_CANDIDATE_LEDGER_AND_SCHEMA_DELTA=PASS
psql_local < "$VERIFY"
test "$(psql_local -qAt -c 'SHOW cron.launch_active_jobs')" = off
echo SEO_CI_CANDIDATE_PRIVATE_EVIDENCE_SQL=PASS
