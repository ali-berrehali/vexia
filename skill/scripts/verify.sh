#!/usr/bin/env bash
# Run Vexia's checks and print a PASS/FAIL/SKIP table with the test
# counts each check produced next to the counts this package expects.
#
# Usage: bash verify.sh [--allow-skip] <path-to-vexia-root>
#
# It installs nothing and makes no network calls of its own. A
# component whose toolchain is missing is reported as SKIP. The web
# checks need `npm ci` to have been run first, and the E2E check
# needs `npx playwright install chromium`. Note: the first
# `cargo test` fetches the Rust crates listed in cli/Cargo.lock
# from crates.io unless they are already in the local Cargo cache.
#
# A check FAILS when its command fails, or when it passes but its
# test count differs from the expected count below (so a silently
# shrunken suite is caught).
#
# Exit code (strict by default):
#   0  every check ran and passed with the expected count
#   1  at least one check failed
#   2  usage error
#   3  nothing failed, but at least one check was SKIPPED
#      (pass --allow-skip to exit 0 in that case instead)
set -u

usage() { echo "usage: bash verify.sh [--allow-skip] <path-to-vexia-root>" >&2; }

ALLOW_SKIP=0
ROOT=""
for arg in "$@"; do
  case "$arg" in
    --allow-skip) ALLOW_SKIP=1 ;;
    --strict) ALLOW_SKIP=0 ;;
    -h|--help) usage; exit 0 ;;
    -*) usage; exit 2 ;;
    *)
      if [ -n "$ROOT" ]; then usage; exit 2; fi
      ROOT=$arg
      ;;
  esac
done
if [ -z "$ROOT" ] || [ ! -f "$ROOT/package.json" ] || [ ! -f "$ROOT/server/go.mod" ]; then
  usage
  exit 2
fi
ROOT=$(cd "$ROOT" && pwd)
# Logs go in verify-logs/ at the repo root — never inside test-results/,
# because `npx playwright test` wipes its default output dir
# (test-results/) at the start of a run, which would delete them.
LOGDIR="$ROOT/verify-logs"
mkdir -p "$LOGDIR"

# Expected counts on a clean tree of this package.
EXP_UNIT=264
EXP_E2E=40
EXP_GO=52
EXP_RUST=79
EXP_PYTHON=58
EXP_CPP=36
EXP_C=63
EXP_ZIG=15

ROWS=()
ANY_FAILED=0
ANY_SKIPPED=0

# record <component> <result> <count> <detail> — append one table row.
record() { ROWS+=("$(printf '%-13s %-5s %-16s %s' "$1" "$2" "$3" "$4")"); }

# Count extractors: each reads a log file and prints one number.
# Vitest colourises its summary even when redirected, so its
# extractor strips ANSI colour codes before matching.
count_vitest()     { sed 's/\x1b\[[0-9;]*m//g' "$1" | grep -oE 'Tests +[0-9]+ passed' | grep -oE '[0-9]+' | tail -n 1; }
count_playwright() { grep -oE '^ *[0-9]+ passed' "$1" | grep -oE '[0-9]+' | tail -n 1; }
count_go()         { grep -cE '^--- PASS' "$1"; }
count_cargo()      { grep -oE 'test result: ok\. [0-9]+ passed' "$1" | grep -oE '[0-9]+' | awk '{s+=$1} END {print s+0}'; }
count_pytest()     { grep -oE '[0-9]+ passed' "$1" | grep -oE '[0-9]+' | tail -n 1; }
count_checks()     { grep -oE '[0-9]+ checks, 0 failures' "$1" | grep -oE '^[0-9]+' | tail -n 1; }
count_zig()        { grep -oE '[0-9]+/[0-9]+ tests passed' "$1" | grep -oE '^[0-9]+' | tail -n 1; }
statements_pct()   { grep -E '^All files' "$1" | awk -F'|' '{gsub(/ /, "", $2); print $2 "%"}' | head -n 1; }

# run_check <component> <tool-that-must-exist> <expected-count|-> <counter|-> <dir> <command...>
# Runs the command from <ROOT>/<dir> directly (no shell string).
run_check() {
  local name=$1 tool=$2 expected=$3 counter=$4 dir=$5
  shift 5
  local log
  log="$LOGDIR/$(echo "$name" | tr ' /:+' '____').log"
  if ! command -v "$tool" >/dev/null 2>&1; then
    record "$name" "SKIP" "-" "$tool not installed"
    ANY_SKIPPED=1
    return
  fi
  echo ">> $name: (cd $dir && $*)"
  if ! (cd "$ROOT/$dir" && "$@") >"$log" 2>&1; then
    record "$name" "FAIL" "-" "$*  (log: ${log#"$ROOT"/})"
    ANY_FAILED=1
    return
  fi
  if [ "$counter" = "-" ]; then
    record "$name" "PASS" "-" "$*"
    return
  fi
  local got
  got=$("$counter" "$log")
  if [ "$expected" = "-" ]; then
    record "$name" "PASS" "${got:-?}" "$*"
  elif [ "${got:-}" = "$expected" ]; then
    record "$name" "PASS" "$got/$expected" "$*"
  else
    record "$name" "FAIL" "${got:-?}/$expected" "passed, but the count differs from the expected $expected  (log: ${log#"$ROOT"/})"
    ANY_FAILED=1
  fi
}

if [ -d "$ROOT/node_modules" ]; then
  run_check "web build"    npm -  -                 . npm run build
  run_check "web lint"     npm -  -                 . npm run lint
  run_check "web unit"     npm "$EXP_UNIT" count_vitest . npm test
  run_check "web coverage" npm -  statements_pct    . npm run test:coverage
  run_check "web e2e"      npx "$EXP_E2E" count_playwright . npx playwright test
else
  for c in "web build" "web lint" "web unit" "web coverage" "web e2e"; do
    record "$c" "SKIP" "-" "run 'npm ci' in $ROOT first"
  done
  ANY_SKIPPED=1
fi

run_check "go server" go    "$EXP_GO"   count_go    server go test -v ./...
run_check "rust cli"  cargo "$EXP_RUST" count_cargo cli    cargo test
if command -v pytest >/dev/null 2>&1; then
  run_check "python"  pytest  "$EXP_PYTHON" count_pytest . pytest scripts/
else
  run_check "python"  python3 "$EXP_PYTHON" count_pytest . python3 -m pytest scripts/
fi
run_check "c++ rank"  g++ "$EXP_CPP" count_checks . make -C cpp test
run_check "c guard"   gcc "$EXP_C"   count_checks . make -C c test
# zig build test also builds the vexia-trace CLI and runs it on both
# example traces, so a CLI that does not compile fails this check.
run_check "zig trace" zig "$EXP_ZIG" count_zig    zig zig build test --summary all

echo
printf '%-13s %-5s %-16s %s\n' "COMPONENT" "RESULT" "COUNT/EXPECTED" "COMMAND / DETAIL"
for r in "${ROWS[@]}"; do echo "$r"; done
echo
echo "Logs: $LOGDIR"
if [ "$ANY_FAILED" -ne 0 ]; then
  echo "Result: FAIL — at least one check failed."
  exit 1
fi
if [ "$ANY_SKIPPED" -ne 0 ]; then
  if [ "$ALLOW_SKIP" -eq 1 ]; then
    echo "Result: no failures, but some checks were SKIPPED (--allow-skip given, exit 0). This is not a full verification."
    exit 0
  fi
  echo "Result: INCOMPLETE — no failures, but some checks were SKIPPED (exit 3). Install the missing toolchains, or pass --allow-skip."
  exit 3
fi
echo "Result: PASS — every check ran and matched its expected count."
exit 0
