#!/usr/bin/env bash
# Existing disposable SQL workflow, exact SEO public projection and statement lane.
# This block is entered only through the existing CI runner's explicit mode.
if [[ ${2:-} == --public-rows ]]; then
  set -euo pipefail
  BASE=${1:?exact PR base required}
  [[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == pull_request ]]
  test "$BASE" = 51ae20f1103faf59981f170fd241b496ac5a0dfe
  test ! -e supabase/.temp/project-ref
  test -z "${SUPABASE_ACCESS_TOKEN:-}${SUPABASE_PROJECT_REF:-}${SUPABASE_DB_PASSWORD:-}${DATABASE_URL:-}${SUPABASE_DB_URL:-}"
  NEW=supabase/migrations/20261212060230_seo_governed_public_rows_v1.sql
  TRANSPORT=supabase/migrations/20261212064201_seo_chart_read_transport_v1.sql
  SNAPSHOT=supabase/migrations/20261213052147_seo_managed_statement_snapshot_v1.sql
  OLD=supabase/migrations/20261210141458_seo_governed_publication_evidence.sql
  REGISTRY=supabase/migrations/20261211142702_reviewed_distinct_recording_slug_planner.sql
  VERIFY=scripts/control-plane/verify-seo-governed-publication-evidence.sql
  test "$(git diff --name-status "$BASE" HEAD -- supabase/migrations)" = "$(printf 'A\t%s\nA\t%s\nA\t%s' "$NEW" "$TRANSPORT" "$SNAPSHOT")"
  test "$(sha256sum "$NEW" | cut -d' ' -f1)" = 3ac5490df10508af00a4a834d04f1c8b0098c4c6f02bee9abfbc5997acad336e
  test "$(sha256sum "$TRANSPORT" | cut -d' ' -f1)" = f30eac40c2e4868dac109b85ce79759c25d242a685d8596338172a2a61a51179
  test "$(sha256sum "$SNAPSHOT" | cut -d' ' -f1)" = dec76f15f04df3acebe4aeb01c090c7273707f0696f143ff3a3bbfeea99db851
  test "$(sha256sum "$OLD" | cut -d' ' -f1)" = f770187fc96885ecb5ed2186c47b4a5cafa025ff6d47d9f5c97ac4f0a68fcb3f
  test "$(sha256sum "$REGISTRY" | cut -d' ' -f1)" = f0f5702f1b351a4499ce45a30c7a93f36ec184dcb5daa319afb34da5800e6f13
  test "$(sha256sum "$VERIFY" | cut -d' ' -f1)" = 2165c4d7eb6182cda2e25dcc7e5bee18f33ed75620de7664ae382c2cfbb00e6e
  test "$(sha256sum src/types/database.types.ts | cut -d' ' -f1)" = 897114340d2d7d83f9fc368739b3fb42c9d6e55dafe48651944b3d780bd85fcd
  test -z "$(docker ps -a --filter 'name=^supabase_db_' --format '{{.Names}}')"
  test "$(supabase --version)" = 2.121.0
  npm ci --ignore-scripts --no-audit --no-fund
  WORK=$(mktemp -d)
  CAPTURE="${RUNNER_TEMP:?CI runner temp required}/wkseo-schema-delta"
  mkdir -m 700 "$CAPTURE"
  printf 'seo_schema_capture=true\n' >> "${GITHUB_OUTPUT:?CI step output required}"
  restore_new() {
    if [ -d "$WORK/migrations" ]; then
      rmdir supabase/migrations
      mv "$WORK/migrations" supabase/migrations
    fi
    for name in "$OLD" "$REGISTRY" "$NEW" "$TRANSPORT" "$SNAPSHOT"; do
      if [ -f "$WORK/$(basename "$name")" ]; then mv "$WORK/$(basename "$name")" "$name"; fi
    done
  }
  trap restore_new EXIT
  mv supabase/migrations "$WORK/migrations"
  mkdir supabase/migrations
  supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
  DB=$(docker ps --filter 'name=^supabase_db_' --format '{{.Names}}')
  test -n "$DB"
  test "$(printf '%s\n' "$DB" | wc -l | tr -d ' ')" = 1
  sql() { docker exec -i "$DB" psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
  sql -c 'ALTER SYSTEM SET cron.launch_active_jobs = off'
  sql -qAt -c 'SELECT pg_reload_conf()' >/dev/null
  for attempt in 1 2 3 4 5; do
    if [ "$(sql -qAt -c 'SHOW cron.launch_active_jobs')" = off ]; then break; fi
    sleep 1
  done
  test "$(sql -qAt -c 'SHOW cron.launch_active_jobs')" = off
  sql -c 'CREATE EXTENSION IF NOT EXISTS pg_cron'
  test "$(sql -qAt -c "SELECT (to_regclass('cron.job') IS NOT NULL AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL)::text")" = true
  restore_new
  for name in "$OLD" "$REGISTRY" "$NEW" "$TRANSPORT" "$SNAPSHOT"; do mv "$name" "$WORK/$(basename "$name")"; done
  ledger() {
    find supabase/migrations -maxdepth 1 -name '*.sql' -type f -printf '%f\n' | cut -d_ -f1 | LC_ALL=C sort > "$WORK/expected-ledger.txt"
    sql -qAt -c 'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version' > "$WORK/actual-ledger.txt"
    diff -u "$WORK/expected-ledger.txt" "$WORK/actual-ledger.txt"
    test "$(wc -l < "$WORK/actual-ledger.txt" | tr -d ' ')" = "$1"
    echo "SEO_CI_EXACT_LEDGER=$1"
  }
  supabase migration up --local
  ledger 290
  sql <<'SQL'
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
  # Restore only the two previously accepted historical migrations, then apply
  # the two candidates separately. Exact generator comparison is 292 -> 294.
  for name in "$OLD" "$REGISTRY"; do mv "$WORK/$(basename "$name")" "$name"; done
  supabase migration up --local
  ledger 292
  sql < "$VERIFY"
  supabase gen types typescript --local --schema public,editorial > "$CAPTURE/baseline.types.ts"
  for name in "$NEW" "$TRANSPORT"; do mv "$WORK/$(basename "$name")" "$name"; done
  supabase migration up --local
  ledger 294
  supabase gen types typescript --local --schema public,editorial > "$CAPTURE/candidate.types.ts"
  git show "$BASE:src/types/database.types.ts" > "$CAPTURE/accepted.types.ts"
  cat > "$WORK/schema-compare.cjs" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const [root, evidence, acceptedFile, proposedFile] = process.argv.slice(2);
const ts = require(require.resolve('typescript', { paths: [root] }));
const lock = JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
assert.equal(ts.version,lock.packages['node_modules/typescript'].version,'TypeScript parser does not match lockfile');
const oldKey='editorial.Functions.seo_governed_publication_evidence_v1';
const newKey='editorial.Functions.seo_governed_public_rows_v1';
const oldName=oldKey.split('.').at(-1), newName=newKey.split('.').at(-1);
const read=f=>fs.readFileSync(f,'utf8');
function canonical(node,omit) {
  if(node.parent && ts.isPropertySignature(node.parent) && node.parent.name===node && (ts.isIdentifier(node)||ts.isStringLiteral(node))) return ['property-name',node.text];
  if(ts.isIdentifier(node)||ts.isStringLiteral(node)||ts.isNumericLiteral(node)) return [node.kind,node.text];
  const children=[];
  ts.forEachChild(node,child=>{if(child!==omit)children.push(canonical(child,omit));});
  return [node.kind,...children];
}
function inspect(text) {
  const source=ts.createSourceFile('schema.ts',text,ts.ScriptTarget.Latest,true);
  assert.equal(source.parseDiagnostics.length,0,'Invalid generated TypeScript');
  const aliases=source.statements.filter(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==='Database');
  assert.equal(aliases.length,1,'Expected one Database type');
  assert(ts.isTypeLiteralNode(aliases[0].type),'Expected Database type literal');
  const schemas=new Set(),map=new Map();
  for(const schema of aliases[0].type.members){
    assert(ts.isPropertySignature(schema)&&schema.name&&ts.isTypeLiteralNode(schema.type),'Invalid schema member');
    const name=schema.name.text;
    assert(typeof name==='string'&&!schemas.has(name),'Duplicate schema'); schemas.add(name);
    if(name==='__InternalSupabase')continue;
    const groups=new Set();
    for(const group of schema.type.members){
      assert(ts.isPropertySignature(group)&&group.name&&group.type,'Invalid schema group');
      assert(!groups.has(group.name.text),'Duplicate schema group');groups.add(group.name.text);
      if(!ts.isTypeLiteralNode(group.type)){assert(ts.isMappedTypeNode(group.type),'Unexpected schema group');continue;}
      for(const member of group.type.members){
        assert(ts.isPropertySignature(member)&&member.name,'Invalid declaration');
        const key=[name,group.name.text,member.name.text].join('.');assert(!map.has(key),'Duplicate declaration '+key);
        map.set(key,{node:member,signature:JSON.stringify(canonical(member))});
      }
    }
  }
  assert.deepEqual([...schemas].filter(n=>n!=='__InternalSupabase').sort(),['editorial','public'],'Unexpected schemas');
  return {source,map};
}
function diff(a,b){return {added:[...b.map.keys()].filter(k=>!a.map.has(k)).sort(),removed:[...a.map.keys()].filter(k=>!b.map.has(k)).sort(),changed:[...a.map.keys()].filter(k=>b.map.has(k)&&a.map.get(k).signature!==b.map.get(k).signature).sort()};}
const baseline=inspect(read(path.join(evidence,'baseline.types.ts'))), candidate=inspect(read(path.join(evidence,'candidate.types.ts')));
const expected={added:[newKey],removed:[],changed:[]};
const local=diff(baseline,candidate);
console.log('GENERATED_SCHEMA_DELTA_COUNTS='+JSON.stringify(Object.fromEntries(Object.entries(local).map(([k,v])=>[k,v.length]))));
for(const [kind,keys] of Object.entries(local)) for(const key of keys.slice(0,20)) console.log('SCHEMA_'+kind.toUpperCase()+'='+key);
if(candidate.map.has(newKey))console.log('GENERATED_NEW_DECLARATION='+candidate.map.get(newKey).node.getText().replace(/\s+/g,' '));
assert.deepEqual(local,expected,'Unexpected generated schema declaration delta');
assert.equal(JSON.stringify(canonical(baseline.source)),JSON.stringify(canonical(candidate.source,candidate.map.get(newKey).node)),'Unrelated generated AST changed');
const accepted=read(acceptedFile), old=inspect(accepted);
assert(old.map.has(oldKey)&&!old.map.has(newKey),'Accepted function authority missing or duplicated');
assert(baseline.map.has(oldKey),'Baseline function missing');
// Preserve the existing accepted file byte for byte except for the new declaration.
// The new RPC has the same no-argument JSONB signature as the prior one.
const anchor=old.map.get(oldKey).node;
const replacement=anchor.getText().replace(oldName,newName);
const at=anchor.end;
const end=accepted.indexOf('\n',at);
assert(end>=at && /^\s*$/.test(accepted.slice(at,end)),'Unexpected accepted declaration formatting');
const start=anchor.getStart(old.source), lineStart=accepted.lastIndexOf('\n',start-1)+1;
const indent=accepted.slice(lineStart,start);
assert(/^\s*$/.test(indent),'Unexpected declaration indentation');
const proposed=accepted.slice(0,end+1)+indent+replacement+'\n'+accepted.slice(end+1);
const next=inspect(proposed);
assert.deepEqual(diff(old,next),expected,'Unexpected committed schema delta');
assert.equal(next.map.get(newKey).signature,candidate.map.get(newKey).signature,'New generated declaration differs from proposed committed declaration');
assert.deepEqual(diff(old,baseline),diff(next,candidate),'Pre-existing local/hosted declaration differences changed');
assert.equal(JSON.stringify(canonical(old.source)),JSON.stringify(canonical(next.source,next.map.get(newKey).node)),'Unrelated accepted AST changed');
fs.writeFileSync(proposedFile,proposed,{flag:'wx',mode:0o600});
console.log('GENERATED_SCHEMA_EXACT_FUNCTION_DELTA=PASS');
NODE
  node "$WORK/schema-compare.cjs" "$PWD" "$CAPTURE" "$CAPTURE/accepted.types.ts" "$CAPTURE/proposed.types.ts"
  cmp "$CAPTURE/proposed.types.ts" src/types/database.types.ts
  echo SEO_CI_SAME_GENERATOR_EXACT_FUNCTION_DELTA=PASS
  sql < "$VERIFY"
  sql <<'SQL'
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
DO $check$ DECLARE f regprocedure := 'editorial.seo_governed_public_rows_v1()'::regprocedure; r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'SEO projection improperly exposed to %',r; END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN RAISE EXCEPTION 'SEO projection exposed to PUBLIC'; END IF;
 IF NOT has_function_privilege('supabase_read_only_user',f,'EXECUTE') OR has_function_privilege('supabase_read_only_user','public.charts2_public_recording_projection_v2(text)','EXECUTE') THEN RAISE EXCEPTION 'Dedicated reader grants drifted'; END IF;
END $check$;
SET LOCAL ROLE supabase_read_only_user;
DO $check$ DECLARE a jsonb := editorial.seo_governed_public_rows_v1(); b jsonb := editorial.seo_governed_public_rows_v1(); e jsonb := editorial.seo_governed_publication_evidence_v1(); k text; BEGIN
 IF a IS DISTINCT FROM b OR a->>'protocol' IS DISTINCT FROM 'wk-seo-public-rows-v1' OR a->'publicationActivationAuthority' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Projection replay or envelope invalid'; END IF;
 IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(a) key) IS DISTINCT FROM ARRAY['charts','organizations','people','playlists','protocol','publicationActivationAuthority']::text[] THEN RAISE EXCEPTION 'Projection output contains unexpected keys'; END IF;
 FOREACH k IN ARRAY ARRAY['people','organizations','playlists','charts'] LOOP
  IF jsonb_typeof(a->k) IS DISTINCT FROM 'array' OR jsonb_array_length(a->k)>500 THEN RAISE EXCEPTION 'Projection invalid surface %',k; END IF;
 END LOOP;
 IF jsonb_array_length(a->'people') IS DISTINCT FROM (e#>>'{people,count}')::int OR jsonb_array_length(a->'playlists') IS DISTINCT FROM (e#>>'{playlists,count}')::int THEN RAISE EXCEPTION 'Projection membership differs from independent evidence'; END IF;
END $check$;
ROLLBACK;
BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY;
SET LOCAL ROLE supabase_read_only_user;
DO $check$ BEGIN BEGIN PERFORM editorial.seo_governed_public_rows_v1(); RAISE EXCEPTION 'Unsafe isolation accepted'; EXCEPTION WHEN read_only_sql_transaction THEN NULL; END; END $check$;
ROLLBACK;
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ WRITE;
SET LOCAL ROLE supabase_read_only_user;
DO $check$ BEGIN BEGIN PERFORM editorial.seo_governed_public_rows_v1(); RAISE EXCEPTION 'Writable invocation accepted'; EXCEPTION WHEN read_only_sql_transaction THEN NULL; END; END $check$;
ROLLBACK;
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL ROLE authenticated;
DO $check$ BEGIN BEGIN PERFORM editorial.seo_governed_public_rows_v1(); RAISE EXCEPTION 'Application invocation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $check$;
ROLLBACK;
SQL
  test "$(sql -qAt -c 'SHOW cron.launch_active_jobs')" = off
  echo SEO_CI_CANDIDATE_PUBLIC_ROWS_AND_CHART_TRANSPORT=PASS
  mv "$WORK/$(basename "$SNAPSHOT")" "$SNAPSHOT"
  supabase migration up --local
  ledger 295
  supabase gen types typescript --local --schema public,editorial > "$CAPTURE/statement.types.ts"
  cmp "$CAPTURE/candidate.types.ts" "$CAPTURE/statement.types.ts"
  echo "SEO_CI_STATEMENT_TYPES_SHA256=$(sha256sum "$CAPTURE/statement.types.ts" | cut -d' ' -f1)"
  echo SEO_CI_STATEMENT_PUBLIC_EDITORIAL_TYPES_UNCHANGED=PASS
  WKSEO_CI_DB="$DB" node --experimental-strip-types --test scripts/acceptance/verify-seo-managed-statement-ci.mjs
  exit 0
fi

# Local Auth jobs may need the platform-managed reader role before applying
# the private snapshot migration. This branch is CI-only and unlinked.
if [[ ${1:-} == --start-auth-stack ]]; then
  set -euo pipefail
  [[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == pull_request ]]
  test ! -e supabase/.temp/project-ref
  test -z "${SUPABASE_ACCESS_TOKEN:-}${SUPABASE_PROJECT_REF:-}${SUPABASE_DB_PASSWORD:-}${DATABASE_URL:-}${SUPABASE_DB_URL:-}"
  SNAPSHOT=supabase/migrations/20261213052147_seo_managed_statement_snapshot_v1.sql
  if [ -f "$SNAPSHOT" ]; then
    TMP=$(mktemp -d)
    trap 'if [ -f "$TMP/$(basename "$SNAPSHOT")" ]; then mv "$TMP/$(basename "$SNAPSHOT")" "$SNAPSHOT"; fi; rmdir "$TMP"' EXIT
    mv "$SNAPSHOT" "$TMP/"
  fi
  supabase start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
  if [ -n "${TMP:-}" ]; then
    DB=$(docker ps --filter 'name=^supabase_db_' --format '{{.Names}}')
    test -n "$DB"
    test "$(printf '%s\n' "$DB" | wc -l | tr -d ' ')" = 1
    docker exec -i "$DB" psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d postgres <<'SQL'
DO $role$ BEGIN
  IF to_regrole('supabase_read_only_user') IS NULL THEN
    CREATE ROLE supabase_read_only_user NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION BYPASSRLS;
  END IF;
END $role$;
SQL
    mv "$TMP/$(basename "$SNAPSHOT")" "$SNAPSHOT"
    supabase migration up --local
    test "$(docker exec -i "$DB" psql -X -qAt -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c "SELECT count(*)||'|'||max(version) FROM supabase_migrations.schema_migrations")" = '295|20261213052147'
    echo SEO_CI_AUTH_STATEMENT_LEDGER=PASS
  fi
  exit 0
fi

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
# This exact-migration acceptance only: use the existing locked TypeScript
# parser, rather than assuming the local generator's formatting.
npm ci --ignore-scripts --no-audit --no-fund
node -e 'require("node:assert/strict").equal(require("typescript").version,require("./package-lock.json").packages["node_modules/typescript"].version)'
ROOT=$(mktemp -d)
CAPTURE="${RUNNER_TEMP:?CI runner temp required}/wkseo-schema-delta"
mkdir -m 700 "$CAPTURE"
printf 'seo_schema_capture=true\n' >> "${GITHUB_OUTPUT:?CI step output required}"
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
supabase gen types typescript --local --schema public,editorial > "$CAPTURE/baseline.types.ts"
echo SEO_CI_EXACT_BASELINE_LEDGER=PASS
restore
supabase migration up --local
ledger 291
supabase gen types typescript --local --schema public,editorial > "$CAPTURE/candidate.types.ts"
git show "$BASE:src/types/database.types.ts" > "$CAPTURE/accepted.types.ts"
printf 'SEO_CI_COMMITTED_TYPES_SHA256=%s\n' "$(sha256sum src/types/database.types.ts | cut -d' ' -f1)"
printf 'SEO_CI_GENERATED_BASELINE_SHA256=%s\n' "$(sha256sum "$CAPTURE/baseline.types.ts" | cut -d' ' -f1)"
printf 'SEO_CI_GENERATED_CANDIDATE_SHA256=%s\n' "$(sha256sum "$CAPTURE/candidate.types.ts" | cut -d' ' -f1)"
printf 'SEO_CI_REPLAY_HEAD=%s\n' "$(git rev-parse HEAD)"
node --input-type=module - "$CAPTURE" <<'NODE'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const root=process.argv[2];
const read=p=>fs.readFileSync(p,'utf8');
const key='editorial.Functions.seo_governed_publication_evidence_v1';
// Same syntax-tree declaration comparison as the accepted Terms verifier.
function canonical(node,omit) {
  if(node.parent&&ts.isPropertySignature(node.parent) && node.parent.name===node &&
      (ts.isIdentifier(node)||ts.isStringLiteral(node))) return ['property-name',node.text];
  if(ts.isIdentifier(node)||ts.isStringLiteral(node)||ts.isNumericLiteral(node)) return [node.kind,node.text];
  const children=[];
  ts.forEachChild(node,child=>{if(child!==omit)children.push(canonical(child,omit));});
  return [node.kind,...children];
}
function inspect(text) {
  const source=ts.createSourceFile('schema.ts',text,ts.ScriptTarget.Latest,true);
  assert.equal(source.parseDiagnostics.length,0,'invalid generated TypeScript');
  const aliases=source.statements.filter(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==='Database');
  assert.equal(aliases.length,1,'expected one Database type');
  assert(ts.isTypeLiteralNode(aliases[0].type),'Database must be a type literal');
  const schemas=new Map(),map=new Map();
  for(const schema of aliases[0].type.members) {
    assert(ts.isPropertySignature(schema)&&schema.name&&ts.isTypeLiteralNode(schema.type),'invalid schema member');
    const name=schema.name.text;
    assert(typeof name==='string'&&!schemas.has(name),'duplicate or unnamed schema');
    schemas.set(name,schema);
    if(name==='__InternalSupabase')continue;
    const groups=new Set();
    for(const group of schema.type.members) {
      assert(ts.isPropertySignature(group)&&group.name&&group.type,'invalid schema group');
      assert(!groups.has(group.name.text),'duplicate schema group');
      groups.add(group.name.text);
      if(!ts.isTypeLiteralNode(group.type)) {
        assert(ts.isMappedTypeNode(group.type),'unexpected schema group shape');
        continue;
      }
      for(const member of group.type.members) {
        assert(ts.isPropertySignature(member)&&member.name,'invalid schema declaration');
        const k=[name,group.name.text,member.name.text].join('.');
        assert(!map.has(k),'duplicate schema declaration '+k);
        map.set(k,{node:member,signature:JSON.stringify(canonical(member))});
      }
    }
  }
  assert.deepEqual([...schemas.keys()].filter(n=>n!=='__InternalSupabase').sort(),['editorial','public'],'unexpected generated schemas');
  return {source,map};
}
function diff(a,b) {
  return {added:[...b.map.keys()].filter(k=>!a.map.has(k)).sort(),
    removed:[...a.map.keys()].filter(k=>!b.map.has(k)).sort(),
    changed:[...a.map.keys()].filter(k=>b.map.has(k)&&a.map.get(k).signature!==b.map.get(k).signature).sort()};
}
const baseline=inspect(read(root+'/baseline.types.ts'));
const candidate=inspect(read(root+'/candidate.types.ts'));
const accepted=read(root+'/accepted.types.ts');
const committed=read('src/types/database.types.ts');
const old=inspect(accepted),next=inspect(committed);
const expected={added:[key],removed:[],changed:[]};
const localDelta=diff(baseline,candidate);
const localSummary=Object.fromEntries(Object.entries(localDelta).map(([k,v])=>[k,v.length]));
console.log('SEO_CI_GENERATED_SCHEMA_DELTA_COUNTS='+JSON.stringify(localSummary));
if(candidate.map.has(key))console.log('SEO_CI_GENERATED_FUNCTION_DECLARATION='+candidate.map.get(key).node.getText().replace(/\s+/g,' '));
assert.deepEqual(localDelta,expected,'unexpected same-generator schema declaration delta');
assert.deepEqual(diff(old,next),expected,'unexpected committed schema declaration delta');
assert.equal(next.map.get(key).signature,candidate.map.get(key).signature,'committed declaration differs from generator');
// Stronger than per-declaration comparison: all other generated AST nodes stay unchanged.
assert.equal(JSON.stringify(canonical(baseline.source)),JSON.stringify(canonical(candidate.source,candidate.map.get(key).node)),'unrelated generated syntax changed');
assert.deepEqual(diff(old,baseline),diff(next,candidate),'pre-existing local/hosted declaration differences changed');
const block='      seo_governed_publication_evidence_v1: {\n        Args: Record<PropertyKey, never>\n        Returns: Json\n      }\n';
assert.equal(committed.split(block).length,2,'expected exact committed declaration');
assert.equal(committed.replace(block,''),accepted,'accepted hosted type bytes changed outside new declaration');
console.log('SEO_CI_SAME_GENERATOR_EXACT_FUNCTION_DELTA=PASS');
NODE
echo SEO_CI_EXACT_CANDIDATE_LEDGER_AND_SCHEMA_DELTA=PASS
psql_local < "$VERIFY"
test "$(psql_local -qAt -c 'SHOW cron.launch_active_jobs')" = off
echo SEO_CI_CANDIDATE_PRIVATE_EVIDENCE_SQL=PASS
