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
