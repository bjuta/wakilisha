#!/bin/bash
set -euo pipefail

RUNNER_VERSION="6"
BASE_EXPECTED_MAIN="57e4c9de7a205bbffde0ff97c9ec40f9a46b1b65"
BASE_PREVIEW_REF="oeownzbanzbuvuyidwqh"
TEMPLATE_SHA256="f09247b490703332b4113a66058d210ba42b2a13b45c5468bb7680089bc28959"

SCRIPT_DIR="$(
  CDPATH= cd -- "$(dirname -- "$0")" >/dev/null 2>&1
  pwd
)"
TEMPLATE="$SCRIPT_DIR/templates/lightsail-frontend-production-v6.sh"
AUDIO_NGINX_TEMPLATE="$SCRIPT_DIR/templates/wakilisha-audio-public-delivery.conf"

EXPECTED_MAIN=""
DEPLOY_LABEL=""
FORBID_REF=""
SELF_TEST=0
GOVERNED_LEGACY=0

usage() {
  cat <<'USAGE'
WAKILISHA canonical Production frontend runner

Usage:
  scripts/deploy/production-frontend.sh \
    --expected-main <40-char merged main SHA> \
    --label <deployment-label> \
    [--forbid-ref <preview Supabase project ref>]

First governed adoption (explicit operator action):
  Add --governed-legacy to the exact merged-main command, with the private
  legacy evidence directory, state directory, baseline and manifest pins,
  and previously authenticated managed CLI path supplied in environment.

Validation only:
  scripts/deploy/production-frontend.sh --self-test

The wrapper renders the versioned canonical Lightsail deployment template
with the requested merged-main SHA and deployment label, validates the
rendered Bash, and only then executes it.

If --forbid-ref is omitted, the template receives a non-matching sentinel.
The template still requires the Production project ref in the built artifact.
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --expected-main)
      test "$#" -ge 2 || {
        echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_MISSING_EXPECTED_MAIN_VALUE'
        exit 2
      }
      EXPECTED_MAIN="$2"
      shift 2
      ;;
    --label)
      test "$#" -ge 2 || {
        echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_MISSING_LABEL_VALUE'
        exit 2
      }
      DEPLOY_LABEL="$2"
      shift 2
      ;;
    --forbid-ref)
      test "$#" -ge 2 || {
        echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_MISSING_FORBID_REF_VALUE'
        exit 2
      }
      FORBID_REF="$2"
      shift 2
      ;;
    --governed-legacy)
      GOVERNED_LEGACY=1
      shift
      ;;
    --self-test)
      SELF_TEST=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1"
      usage
      exit 2
      ;;
  esac
done

test -f "$TEMPLATE" || {
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_TEMPLATE_MISSING'
  exit 1
}

test -f "$AUDIO_NGINX_TEMPLATE" || {
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_AUDIO_NGINX_TEMPLATE_MISSING'
  exit 1
}

ACTUAL_TEMPLATE_SHA="$(
  shasum -a 256 "$TEMPLATE" | awk '{print $1}'
)"
printf 'RUNNER_VERSION=%s\n' "$RUNNER_VERSION"
printf 'TEMPLATE_SHA256=%s\n' "$ACTUAL_TEMPLATE_SHA"

test "$ACTUAL_TEMPLATE_SHA" = "$TEMPLATE_SHA256" || {
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_TEMPLATE_DRIFT'
  exit 1
}

render_runner() {
  target="$1"
  expected="$2"
  label="$3"
  forbid="$4"

  python3 - "$TEMPLATE" "$target" "$expected" "$label" "$forbid" <<'PY'
from pathlib import Path
import sys

source = Path(sys.argv[1])
target = Path(sys.argv[2])
expected = sys.argv[3]
label = sys.argv[4]
forbid = sys.argv[5] or "__NO_PREVIEW_REF__"

text = source.read_text()

replacements = [
    (
        'EXPECTED_MAIN="57e4c9de7a205bbffde0ff97c9ec40f9a46b1b65"',
        f'EXPECTED_MAIN="{expected}"',
        "expected main",
    ),
    (
        'PREVIEW_REF="oeownzbanzbuvuyidwqh"',
        f'PREVIEW_REF="{forbid}"',
        "preview ref",
    ),
    (
        'BACKUP="${BACKUP_ROOT}/gate-d-${UTC_STAMP}-${SHORT_SHA}"',
        f'BACKUP="${{BACKUP_ROOT}}/{label}-${{UTC_STAMP}}-${{SHORT_SHA}}"',
        "rollback label",
    ),
    (
        'REMOTE_STAGE="/tmp/wakilisha-gate-d-${UTC_STAMP}-${SHORT_SHA}"',
        f'REMOTE_STAGE="/tmp/wakilisha-{label}-${{UTC_STAMP}}-${{SHORT_SHA}}"',
        "remote stage label",
    ),
]

for old, new, name in replacements:
    count = text.count(old)
    if count != 1:
        raise SystemExit(
            f"Template authority mismatch for {name}: expected 1 anchor, found {count}"
        )
    text = text.replace(old, new, 1)

text = text.replace(
    "GATE_D_PRODUCTION_FINISH",
    "PRODUCTION_FRONTEND_FINISH",
)

target.write_text(text)
PY

  /bin/bash -n "$target"
}

if [ "$SELF_TEST" -eq 1 ]; then
  TMP_SELF="$(
    mktemp "${TMPDIR:-/tmp}/wakilisha-production-frontend-self-test.XXXXXX.sh"
  )"
  trap 'rm -f "$TMP_SELF"' EXIT HUP INT TERM

  render_runner \
    "$TMP_SELF" \
    "1111111111111111111111111111111111111111" \
    "self-test" \
    "previewrefpreviewrefab"

  grep -Fq \
    'EXPECTED_MAIN="1111111111111111111111111111111111111111"' \
    "$TMP_SELF"
  grep -Fq 'PREVIEW_REF="previewrefpreviewrefab"' "$TMP_SELF"
  grep -Fq \
    'BACKUP="${BACKUP_ROOT}/self-test-${UTC_STAMP}-${SHORT_SHA}"' \
    "$TMP_SELF"
  grep -Fq \
    'REMOTE_STAGE="/tmp/wakilisha-self-test-${UTC_STAMP}-${SHORT_SHA}"' \
    "$TMP_SELF"

  if grep -Fq "$BASE_EXPECTED_MAIN" "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_OLD_MAIN_REMAINS'
    exit 1
  fi

  if grep -Fq "$BASE_PREVIEW_REF" "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_OLD_PREVIEW_REMAINS'
    exit 1
  fi

  if ! grep -Fq \
    'proxy_pass https://\$wk_audio_public_upstream_host;' \
    "$TMP_SELF"
  then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_AUDIO_REMOTE_VARIABLE_ESCAPE_MISSING'
    exit 1
  fi

  if grep -Fq \
    'proxy_pass https://\\$wk_audio_public_upstream_host;' \
    "$TMP_SELF"
  then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_AUDIO_REMOTE_VARIABLE_DOUBLE_ESCAPE'
    exit 1
  fi

  if ! grep -Fxq 'npm ci --prefer-offline --no-audit --no-fund' "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_DEPENDENCY_BOOTSTRAP_MISSING'
    exit 1
  fi

  if ! grep -Fxq 'npm run build' "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_FULL_BUILD_MISSING'
    exit 1
  fi

  if grep -Fq 'npm run build:app' "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_BUILD_APP_REMAINS'
    exit 1
  fi

  grep -Fq 'PRODUCTION_GA_MEASUREMENT_ID="G-ML0E5BEL57"' "$TMP_SELF"
  grep -Fq 'export VITE_GA_MEASUREMENT_ID="$PRODUCTION_GA_MEASUREMENT_ID"' "$TMP_SELF"
  grep -Fq 'PRODUCTION_PUBLIC_BUILD_CONFIG=PASS' "$TMP_SELF"

  grep -Fq 'resolver 127.0.0.53 valid=30s ipv6=off;' "$AUDIO_NGINX_TEMPLATE"
  test "$(
    grep -Fc 'proxy_pass https://$wk_audio_public_upstream_host;' "$AUDIO_NGINX_TEMPLATE"
  )" = "2"
  if grep -Fq     'proxy_pass https://pgzizndxdyhqmtyywjmt.supabase.co;'     "$AUDIO_NGINX_TEMPLATE"
  then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_AUDIO_NGINX_STATIC_DNS_REINTRODUCED'
    exit 1
  fi

  if ! grep -Fq 'rev-parse --is-inside-work-tree' "$TMP_SELF"; then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_SELF_TEST_WORKTREE_AUTHORITY_MISSING'
    exit 1
  fi

  grep -Fq 'STAGE_WEB_MODE_CONTRACT=PASS' "$TMP_SELF"
  grep -Fq 'LIVE_WEB_MODE_CONTRACT=PASS' "$TMP_SELF"
  grep -Fq 'chmod 755' "$TMP_SELF"
  grep -Fq 'chmod 644' "$TMP_SELF"
  grep -Fq 'sudo systemctl is-active --quiet nginx' "$TMP_SELF"
  grep -Fq 'PRE_ACTIVATION_ORIGIN_ROUTE=' "$TMP_SELF"
  grep -Fq 'AUDIO_RUNTIME_DNS_AUTHORITY=PASS' "$TMP_SELF"
  grep -Fq -- '--connect-timeout 5' "$TMP_SELF"
  grep -Fq -- '--max-time 15' "$TMP_SELF"

  grep -Fq 'exec python3 "$REPO/scripts/deploy/governed-production-frontend.py"' "$TMP_SELF"
  grep -Fq 'flock -n' "$TMP_SELF"
  grep -Fq '.governed-origin-state/origin.lock' "$TMP_SELF"
  python3 - "$SCRIPT_DIR/governed-production-frontend.py" <<'PY'
import ast, pathlib, sys
ast.parse(pathlib.Path(sys.argv[1]).read_text())
PY
  echo 'PRODUCTION_FRONTEND_GOVERNED_CALLER_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_AUDIO_NGINX_TEMPLATE_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_ORIGIN_HEALTH_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_AUDIO_RUNTIME_DNS_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_WEB_MODE_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_FULL_BUILD_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_PUBLIC_BUILD_CONFIG_AUTHORITY=PASS'
  echo 'PRODUCTION_FRONTEND_RUNNER_SELF_TEST=PASS'
  exit 0
fi

case "$EXPECTED_MAIN" in
  *[!0-9a-f]*|'')
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_EXPECTED_MAIN_FORMAT'
    exit 2
    ;;
esac

test "${#EXPECTED_MAIN}" -eq 40 || {
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_EXPECTED_MAIN_LENGTH'
  exit 2
}

case "$DEPLOY_LABEL" in
  ''|*[!a-z0-9-]*|-*|*-)
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_LABEL_FORMAT'
    echo 'Use lowercase letters, numbers, and internal hyphens only.'
    exit 2
    ;;
esac

test "${#DEPLOY_LABEL}" -le 48 || {
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_LABEL_TOO_LONG'
  exit 2
}

if [ -n "$FORBID_REF" ]; then
  case "$FORBID_REF" in
    *[!a-z]*|'')
      echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_FORBID_REF_FORMAT'
      exit 2
      ;;
  esac
  test "${#FORBID_REF}" -eq 20 || {
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_FORBID_REF_LENGTH'
    exit 2
  }
fi

# A code-only Production build MUST reuse independently accepted public SEO.
# Verify the signed-off snapshot before npm ci, critical tests or any remote write.
# The default build repeats this check; this gate prevents wasting an operator's
# time when either accepted snapshot input is missing or invalid.
if [ "$GOVERNED_LEGACY" -eq 1 ]; then
  printf '\n=== GOVERNED FIRST-ADOPTION PREFLIGHT ===\n'
  if ! (
    cd "$SCRIPT_DIR/../.."
    node --input-type=module -e '
      import fs from "node:fs";
      import path from "node:path";
      import {readLegacyAdoptionInputs} from "./scripts/seo/governed-legacy-adoption-input.mjs";
      const env=process.env;
      const dir=env.WAKILISHA_LEGACY_EVIDENCE_DIR, state=env.WAKILISHA_GOVERNED_STATE_DIR, cli=env.WAKILISHA_SEO_MANAGED_CLI;
      if(![dir,state,cli].every(v=>typeof v==="string"&&path.isAbsolute(v)))throw Error("Absolute private evidence, state and managed CLI paths required");
      if(fs.realpathSync(state)!==state||!fs.statSync(state).isDirectory()||(fs.statSync(state).mode&0o077)||fs.existsSync(path.join(state,"pending.json")))throw Error("Private nonpending stage state required");
      if(!fs.statSync(cli).isFile())throw Error("Existing managed CLI required");
      readLegacyAdoptionInputs(path.join(dir,"legacy-baseline.json"),path.join(dir,"seo-metadata-manifest.json"),env.WAKILISHA_LEGACY_BASELINE_SHA256,env.WAKILISHA_ACCEPTED_METADATA_SHA256);
    '
  ); then
    echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_GOVERNED_LEGACY_PREFLIGHT'
    exit 1
  fi
  echo 'GOVERNED_LEGACY_PREFLIGHT=PASS'
else
printf '\n=== ACCEPTED PRERENDER RELEASE PREFLIGHT ===\n'
if [ -z "${WAKILISHA_ACCEPTED_PRERENDER_DIR:-}" ]; then
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_DIR_UNSET'
  echo 'STOP: Supply an independently accepted, absolute SEO snapshot directory.'
  exit 1
fi

if [ -z "${WAKILISHA_ACCEPTED_PRERENDER_SHA256:-}" ]; then
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_PIN_UNSET'
  echo 'STOP: Supply the SHA-256 seal of that accepted snapshot.'
  exit 1
fi

if ! (
  cd "$SCRIPT_DIR/../.."
  node scripts/seo/restore-accepted-prerender.mjs --check
); then
  echo 'PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_CHECK'
  echo 'STOP: Do not reseal an arbitrary or stale snapshot to bypass this gate.'
  exit 1
fi
echo 'ACCEPTED_PRERENDER_PREFLIGHT=PASS'

# A format-2 governed candidate inventory is not an activation receipt. Until
# the canonical origin's atomic release and independent current-source gates
# are installed and accepted, this runner must not promote it as a code-only
# legacy artifact. Existing accepted format-1 snapshots retain their contract.
if [ -e "$WAKILISHA_ACCEPTED_PRERENDER_DIR/governed-seo-inventory.json" ]; then
  echo 'PRODUCTION_FRONTEND_RUNNER=HOLD_GOVERNED_PUBLICATION_ACTIVATION'
  echo 'STOP: Candidate inventory is not independently accepted Production activation authority.'
  exit 1
fi

fi
export WAKILISHA_GOVERNED_LEGACY_MODE="$GOVERNED_LEGACY"

TMP_RUNNER="$(
  mktemp "${TMPDIR:-/tmp}/wakilisha-production-frontend.XXXXXX.sh"
)"
trap 'rm -f "$TMP_RUNNER"' EXIT HUP INT TERM

render_runner \
  "$TMP_RUNNER" \
  "$EXPECTED_MAIN" \
  "$DEPLOY_LABEL" \
  "$FORBID_REF"

printf 'EXPECTED_MAIN=%s\n' "$EXPECTED_MAIN"
printf 'DEPLOY_LABEL=%s\n' "$DEPLOY_LABEL"
if [ -n "$FORBID_REF" ]; then
  printf 'FORBID_REF=%s\n' "$FORBID_REF"
else
  echo 'FORBID_REF=NONE'
fi
echo 'RENDERED_RUNNER_BASH_SYNTAX=PASS'

/bin/bash "$TMP_RUNNER"
