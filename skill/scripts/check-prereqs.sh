#!/usr/bin/env bash
# List which toolchains Vexia needs are installed, compare each with
# its minimum version, and say what is missing or too old.
# Local only: no network access, nothing is installed or changed.
#
# Exit code: 0 when Node.js and npm (the only REQUIRED tools — the web
# app needs nothing else) are present and new enough; 1 when either is
# missing or too old. Optional toolchains that are missing or too old
# are listed, and verify.sh will report their checks as SKIP or FAIL,
# but they do not change this script's exit code.
set -u

REQUIRED_PROBLEMS=0
OPTIONAL_PROBLEMS=0

row() { printf '%-8s %-9s %-10s %-9s %s\n' "$1" "$2" "$3" "$4" "$5"; }

# at_least <have> <need> — true when have >= need (dotted numbers).
at_least() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]
}

# check_tool <name> <required|optional> <minimum> <what-for> <command...>
# The first dotted number in the command's first output line is the
# version compared with <minimum>.
check_tool() {
  local name=$1 kind=$2 min=$3 what=$4
  shift 4
  local status version raw
  if ! command -v "$1" >/dev/null 2>&1; then
    status="MISSING"
    version="-"
  else
    raw=$("$@" 2>&1 | head -n 1)
    version=$(printf '%s' "$raw" | grep -oE '[0-9]+(\.[0-9]+)+' | head -n 1)
    if [ -z "$version" ]; then
      status="UNKNOWN"
      version="?"
    elif at_least "$version" "$min"; then
      status="ok"
    else
      status="TOO OLD"
    fi
  fi
  if [ "$status" != "ok" ]; then
    if [ "$kind" = "required" ]; then
      REQUIRED_PROBLEMS=$((REQUIRED_PROBLEMS + 1))
    else
      OPTIONAL_PROBLEMS=$((OPTIONAL_PROBLEMS + 1))
    fi
  fi
  row "$name" "$status" "$version" ">= $min" "$kind: $what"
}

row "TOOL" "STATUS" "VERSION" "MINIMUM" "NEEDED FOR"
check_tool node   required 22.12  "the web app (CI uses Node 24)" node --version
check_tool npm    required 10.0   "the web app"                   npm --version
check_tool go     optional 1.22   "server/"                       go version
check_tool cargo  optional 1.82   "cli/ (rust-version 1.82)"      cargo --version
check_tool python optional 3.10   "scripts/ (tested with 3.12)"   python3 --version
if command -v python3 >/dev/null 2>&1 && python3 -m pytest --version >/dev/null 2>&1; then
  check_tool pytest optional 7.0 "scripts/ tests" python3 -m pytest --version
else
  check_tool pytest optional 7.0 "scripts/ tests (pip install pytest)" pytest --version
fi
check_tool gcc    optional 9.0    "c/ (C11)"                      gcc --version
check_tool g++    optional 9.0    "cpp/ (C++17)"                  g++ --version
check_tool make   optional 3.81   "c/, cpp/"                      make --version
check_tool zig    optional 0.15.0 "zig/ (verified on 0.15.2)"     zig version
check_tool psql   optional 16.0   "db/schema.sql (optional)"      psql --version

echo
if [ "$REQUIRED_PROBLEMS" -gt 0 ]; then
  echo "Node.js and npm are required: install Node.js >= 22.12 (24 recommended) with npm >= 10."
  exit 1
fi
if [ "$OPTIONAL_PROBLEMS" -gt 0 ]; then
  echo "$OPTIONAL_PROBLEMS optional toolchain(s) missing or too old: their checks will not PASS in verify.sh."
else
  echo "All toolchains found at their minimum versions or newer."
fi
exit 0
