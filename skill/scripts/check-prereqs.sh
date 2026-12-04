#!/usr/bin/env bash
# List which toolchains Vexia needs are installed, with versions.
# Local only: no network access, nothing is installed or changed.
set -u

line() { printf '%-10s %-9s %s\n' "$1" "$2" "$3"; }

# probe <tool> <what-is-needed> <command...> — one table row.
probe() {
  local name=$1 need=$2
  shift 2
  if command -v "$1" >/dev/null 2>&1; then
    line "$name" "found" "$("$@" 2>&1 | head -n 1)  (need: $need)"
  else
    line "$name" "MISSING" "(need: $need)"
  fi
}

line "TOOL" "STATUS" "VERSION"
probe node   "24 (CI); required for the web app" node --version
probe npm    "10+"                                npm --version
probe go     ">= 1.22 (server/)"                  go version
probe cargo  "stable Rust (cli/)"                 cargo --version
probe python "3, tested with 3.12 (scripts/)"     python3 --version
if command -v python3 >/dev/null 2>&1 && python3 -m pytest --version >/dev/null 2>&1; then
  line "pytest" "found" "$(python3 -m pytest --version 2>&1 | head -n 1)"
elif command -v pytest >/dev/null 2>&1; then
  line "pytest" "found" "$(pytest --version 2>&1 | head -n 1)"
else
  line "pytest" "MISSING" "(need: pip install pytest)"
fi
probe gcc  "C11 (c/)"                      gcc --version
probe g++  "C++17 (cpp/)"                  g++ --version
probe make "any (c/, cpp/)"                make --version
probe zig  ">= 0.15 (zig/)"                zig version
probe psql "PostgreSQL 16, optional (db/)" psql --version
