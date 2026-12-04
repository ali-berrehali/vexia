#!/usr/bin/env bash
# Run Vexia's checks and print a PASS/FAIL/SKIP table.
#
# Usage: bash verify.sh <path-to-vexia-root>
#
# It installs nothing and makes no network calls of its own. A
# component whose toolchain is missing is reported as SKIP. The web
# checks need `npm ci` to have been run first, and the E2E check
# needs `npx playwright install chromium`. Note: the first
# `cargo test` fetches the Rust crates listed in cli/Cargo.lock
# from crates.io unless they are already in the local Cargo cache.
# Exit code: 0 when nothing failed, 1 when any check failed.
set -u

ROOT=${1:-}
if [ -z "$ROOT" ] || [ ! -f "$ROOT/package.json" ] || [ ! -f "$ROOT/server/go.mod" ]; then
  echo "usage: bash verify.sh <path-to-vexia-root>" >&2
  exit 2
fi
ROOT=$(cd "$ROOT" && pwd)
# Logs go in verify-logs/ at the repo root — never inside test-results/,
# because `npx playwright test` wipes its default output dir
# (test-results/) at the start of a run, which would delete them.
LOGDIR="$ROOT/verify-logs"
mkdir -p "$LOGDIR"

ROWS=()
ANY_FAILED=0

# note <component> <result> <detail> — append one table row.
note() { ROWS+=("$(printf '%-16s %-5s %s' "$1" "$2" "$3")"); }

# step <component> <tool-that-must-exist> <command-run-from-ROOT>
step() {
  local name=$1 tool=$2 cmd=$3
  local log="$LOGDIR/$(echo "$name" | tr ' /:' '___').log"
  if ! command -v "$tool" >/dev/null 2>&1; then
    note "$name" "SKIP" "$tool not installed"
    return
  fi
  echo ">> $name: $cmd"
  if (cd "$ROOT" && bash -c "$cmd") >"$log" 2>&1; then
    note "$name" "PASS" "$cmd"
  else
    note "$name" "FAIL" "$cmd  (log: ${log#"$ROOT"/})"
    ANY_FAILED=1
  fi
}

if [ -d "$ROOT/node_modules" ]; then
  step "web build"    npm "npm run build"
  step "web lint"     npm "npm run lint"
  step "web unit"     npm "npm test"
  step "web coverage" npm "npm run test:coverage"
  step "web e2e"      npx "npx playwright test"
else
  for c in "web build" "web lint" "web unit" "web coverage" "web e2e"; do
    note "$c" "SKIP" "run 'npm ci' in $ROOT first"
  done
fi

step "go server" go    "cd server && go test ./..."
step "rust cli"  cargo "cd cli && cargo test"
if command -v pytest >/dev/null 2>&1; then
  step "python" pytest "pytest scripts/"
else
  step "python" python3 "python3 -m pytest scripts/"
fi
step "c++ rank"  g++ "make -C cpp test"
step "c guard"   gcc "make -C c test"
step "zig trace" zig "cd zig && zig build test"

echo
printf '%-16s %-5s %s\n' "COMPONENT" "RESULT" "COMMAND"
for r in "${ROWS[@]}"; do echo "$r"; done
echo
echo "Logs: $LOGDIR"
exit $ANY_FAILED
