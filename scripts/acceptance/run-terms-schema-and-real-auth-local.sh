#!/usr/bin/env bash
set -Eeuo pipefail
trap 'echo "FAILED_AT_LINE=$LINENO"' ERR

REPO="$(git rev-parse --show-toplevel)"
cd "$REPO"
BASE="45f32d9a4168a057f6667aded7ad064126afb8cc"
HEAD="$(git rev-parse HEAD)"
MIGRATION="supabase/migrations/20261208204026_terms_versioned_acceptance_v1.sql"
PRIOR="${1:?Supply previous accepted local generated types path}"
MODE="${2:-full}"
case "$MODE" in full|--auth-only|--browser-retirement) ;; *) echo "STOP: Unknown mode"; exit 1 ;; esac
if [ "$MODE" != "full" ]; then
  test "$(shasum -a 256 src/types/database.types.ts | awk '{print $1}')" = "dff8dce8b190e048c16a4c3290caf4e61ac74914a6fd3fe2f8850a4718e5ee1b"
  echo "REUSE_ACCEPTED_SCHEMA_TYPES=PASS"
fi
test -z "$(git status --porcelain)"
test ! -e supabase/.temp/project-ref
test "$(shasum -a 256 "$MIGRATION" | awk '{print $1}')" = "f1e002a26b054325ede5ff28cc5e7177e1f448dfe73f33691fc72545894eeabf"
test "$(shasum -a 256 "$PRIOR" | awk '{print $1}')" = "db2c3e3f21b2861f86c8aaea267a666caac63ca75a5625ded7e705ac4c13dd93"
test "$(shasum -a 256 src/pages/terms/documents/terms-v2.0.json | awk '{print $1}')" = "00a3348acdfac3afee2846262f056b4ab57dc4a5058243d08b36e396621d2832"
test "$(git diff --name-status "$BASE" "$HEAD" -- supabase/migrations)" = "$(printf 'A\t%s' "$MIGRATION")"
node --check scripts/acceptance/terms-real-auth-local.mjs
node --check scripts/acceptance/verify-terms-generated-schema-delta.mjs
test -d node_modules
if [ "$MODE" = "--browser-retirement" ]; then
  node --check scripts/acceptance/terms-real-browser-retirement-local.mjs
  ./node_modules/.bin/vitest run test/ui-interactions/terms-versioned-acceptance.test.tsx
  if ! node --input-type=module -e 'import {chromium} from "@playwright/test"; import {existsSync} from "node:fs"; if(!existsSync(chromium.executablePath()))process.exit(1)'; then
    ./node_modules/.bin/playwright install chromium
  fi
  node --input-type=module -e 'import {chromium} from "@playwright/test"; const browser=await chromium.launch({headless:true}); await browser.close(); console.log("LOCAL_CHROMIUM_PREFLIGHT=PASS")'
fi
docker info >/dev/null

RUN="$(mktemp -d "$HOME/Desktop/wakilisha-terms-auth.XXXXXXXX")"
PROJECT="wk_terms_$(python3 -c 'import uuid; print(uuid.uuid4().hex[:12])')"
git archive "$HEAD" supabase | tar -x -C "$RUN"
if [ "$MODE" = "--browser-retirement" ]; then
  mkdir "$RUN/app"
  git archive "$HEAD" | tar -x -C "$RUN/app"
  ln -s "$REPO/node_modules" "$RUN/app/node_modules"
  printf 'Local synthetic release rehearsal only. Never deploy this copy.\n' > "$RUN/app/FIXTURE_ONLY_DO_NOT_DEPLOY"
fi
if [ "$MODE" = "full" ]; then mv "$RUN/$MIGRATION" "$RUN/candidate.sql"; fi
read API_PORT DB_PORT SHADOW_PORT <<EOF
$(python3 - <<'PY'
import socket
sockets=[socket.socket() for _ in range(3)]
for s in sockets:
    s.bind(("127.0.0.1",0))
print(*(s.getsockname()[1] for s in sockets))
PY
)
EOF
python3 - "$RUN/supabase/config.toml" "$PROJECT" "$API_PORT" "$DB_PORT" "$SHADOW_PORT" <<'PY'
import sys
from pathlib import Path
p=Path(sys.argv[1])
original=p.read_text()
assert "project_id =" not in original and "[db]" not in original and "[api]" not in original
p.write_text(f'project_id = "{sys.argv[2]}"\n\n[api]\nport = {sys.argv[3]}\n\n[db]\nport = {sys.argv[4]}\nshadow_port = {sys.argv[5]}\n\n'+original)
PY
cd "$RUN"
unset SUPABASE_ACCESS_TOKEN SUPABASE_PROJECT_REF SUPABASE_DB_URL
CLI() { npx --yes supabase@2.121.0 "$@"; }
test "$(CLI --version)" = "2.121.0"
test ! -e supabase/.temp/project-ref
test -z "$(docker ps -aq --filter "label=com.supabase.cli.project=$PROJECT")"
test -z "$(docker volume ls -q --filter "label=com.supabase.cli.project=$PROJECT")"
echo "AUTH_WORKSPACE=$RUN"
echo "LOCAL_PROJECT=$PROJECT"
echo "LOCAL_API_PORT=$API_PORT"
echo "CANDIDATE_HEAD=$HEAD"
echo "NO_REMOTE_TARGET=PASS"
cleanup() {
  RC=$?
  trap - EXIT
  cd "$RUN"
  if ! CLI stop --no-backup > "$RUN/cleanup.log" 2>&1; then
    echo "LOCAL_CLEANUP=FAIL"; exit 1
  fi
  if [ -n "$(docker ps -aq --filter "label=com.supabase.cli.project=$PROJECT")" ] ||
     [ -n "$(docker volume ls -q --filter "label=com.supabase.cli.project=$PROJECT")" ]; then
    echo "LOCAL_CLEANUP=FAIL"; exit 1
  fi
  echo "LOCAL_CLEANUP=PASS"
  if [ "$RC" -eq 0 ]; then
    case "$MODE" in
      full) echo "TERMS_SCHEMA_AND_REAL_AUTH=PASS" ;;
      --auth-only) echo "TERMS_REAL_AUTH_RESUME=PASS" ;;
      --browser-retirement) echo "TERMS_BROWSER_AND_RETIREMENT_ACCEPTANCE=PASS" ;;
    esac
  fi
  exit "$RC"
}
trap cleanup EXIT
echo "=== ISOLATED LOCAL AUTH STACK ($MODE) ==="
if ! CLI start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor > "$RUN/start.log" 2>&1; then
  tail -n 60 "$RUN/start.log"; exit 1
fi
DB="supabase_db_$PROJECT"
test "$(docker inspect --format '{{index .Config.Labels "com.supabase.cli.project"}}' "$DB")" = "$PROJECT"
ledger() {
  find supabase/migrations -maxdepth 1 -name '*.sql' | sed 's#^.*/##' | cut -d_ -f1 | sort > "$RUN/expected-versions.txt"
  docker exec "$DB" psql -X -At -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c 'select version from supabase_migrations.schema_migrations order by version' > "$RUN/actual-versions.txt"
  diff -u "$RUN/expected-versions.txt" "$RUN/actual-versions.txt"
  test "$(wc -l < "$RUN/actual-versions.txt" | tr -d ' ')" = "$1"
}
if [ "$MODE" = "full" ]; then
ledger 289
echo "BASELINE_LEDGER=289/289"
CLI gen types typescript --local --schema public,editorial > "$RUN/baseline.types.ts"
test -s "$RUN/baseline.types.ts"
echo "=== APPLY ONLY TERMS MIGRATION TO LOCAL STACK ==="
cp "$RUN/candidate.sql" "$RUN/$MIGRATION"
CLI migration up --help > "$RUN/migration-up-help.txt"
grep -q -- '--local' "$RUN/migration-up-help.txt"
CLI migration up --local
fi
ledger 290
echo "CANDIDATE_LEDGER=290/290"
if [ "$MODE" = "full" ]; then
  CLI gen types typescript --local --schema public,editorial > "$RUN/candidate.types.ts"
  test -s "$RUN/candidate.types.ts"
fi
docker exec "$DB" psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c "NOTIFY pgrst, 'reload schema';"
cd "$REPO"
if [ "$MODE" = "full" ]; then
  echo "=== EXACT TERMS-ONLY SCHEMA DELTA ==="
  node scripts/acceptance/verify-terms-generated-schema-delta.mjs "$RUN/baseline.types.ts" "$RUN/candidate.types.ts" "$PRIOR"
fi
shasum -a 256 src/types/database.types.ts
if [ "$MODE" = "--browser-retirement" ]; then
  echo "=== ENACTED BUILD BROWSER AND ACCOUNT RETIREMENT ==="
  WK_TERMS_LOCAL_ROOT="$RUN" WK_TERMS_LOCAL_PROJECT="$PROJECT" WK_TERMS_LOCAL_API_PORT="$API_PORT" node scripts/acceptance/terms-real-browser-retirement-local.mjs
else
  echo "=== GENUINE LOCAL AUTH AND RECEIPT TRANSPORT ==="
  WK_TERMS_LOCAL_ROOT="$RUN" WK_TERMS_LOCAL_PROJECT="$PROJECT" WK_TERMS_LOCAL_API_PORT="$API_PORT" node scripts/acceptance/terms-real-auth-local.mjs
fi
