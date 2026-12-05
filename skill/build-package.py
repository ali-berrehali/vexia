#!/usr/bin/env python3
"""Build the Agensi skill package.

A maintainer-only tool — it is not shipped inside the zip.

Usage (from the Vexia repo root):

    python3 skill/build-package.py               # clean tree required
    python3 skill/build-package.py --allow-dirty # see below

It writes vexia-skill.zip at the repo root (git-ignored).

What goes in the zip:
  SKILL.md
  scripts/check-prereqs.sh, scripts/verify.sh
  references/engine-limits.md, references/turn-contract.md
  assets/vexia/...   a snapshot of the source: TRACKED files only
                     (`git ls-files`), except skill/ itself, zip
                     files, and verification / audit reports
                     (INVESTIGATION-REPORT*, VERIFY-REPORT*, and
                     any *REPORT*.md).
                     Untracked files are never shipped, whether or
                     not .gitignore covers them.

The shipped copy of README.md has its "Agent skill package" section
(between the `skill-package:start` / `skill-package:end` markers)
replaced by a short note, because skill/ is not under assets/vexia/:
the skill files sit at the package root instead.

Clean-tree rule: by default the build refuses to run when
`git status` shows untracked (non-ignored) or modified files, so a
package always matches a commit. `--allow-dirty` builds anyway: it
still ships tracked files only (modified ones with their working-tree
content), and it lists what was left out.

Local only: it reads the git file list and the files, then writes
one zip.
"""
import argparse
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL_DIR = ROOT / "skill"
OUTPUT = ROOT / "vexia-skill.zip"

SKILL_PARTS = [
    "SKILL.md",
    "scripts/check-prereqs.sh",
    "scripts/verify.sh",
    "references/engine-limits.md",
    "references/turn-contract.md",
]

README_SKILL_SECTION = re.compile(
    r"<!-- skill-package:start -->.*?<!-- skill-package:end -->\n?",
    re.DOTALL,
)
README_SKILL_NOTE = (
    "## 🧩 Agent skill package\n\n"
    "This copy of Vexia ships inside the Agensi skill package. The skill\n"
    "files (`SKILL.md`, `scripts/`, `references/`) are at the package\n"
    "root, two levels above this directory; the maintainer-only package\n"
    "builder is not included.\n"
)


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=ROOT, check=True, capture_output=True,
    ).stdout.decode()


def skip_from_snapshot(rel: str) -> bool:
    name = Path(rel).name.upper()
    return (
        rel.startswith("skill/")
        or rel.endswith(".zip")
        or name.startswith(("INVESTIGATION-REPORT", "VERIFY-REPORT"))
        or ("REPORT" in name and name.endswith(".MD"))
    )


def gather_snapshot() -> list[str]:
    """Tracked files to snapshot under assets/vexia/."""
    snapshot = []
    for rel in git("ls-files", "-z").split("\0"):
        if not rel or skip_from_snapshot(rel):
            continue
        if (ROOT / rel).is_file():
            snapshot.append(rel)
    return sorted(snapshot)


def dirty_lines() -> list[str]:
    """`git status --porcelain` lines: untracked or modified files."""
    out = git("status", "--porcelain", "--untracked-files=all")
    return [line for line in out.splitlines() if line.strip()]


def read_for_zip(rel: str) -> bytes:
    data = (ROOT / rel).read_bytes()
    if rel == "README.md":
        text = data.decode("utf-8")
        text, n = README_SKILL_SECTION.subn(README_SKILL_NOTE, text)
        if n != 1:
            raise SystemExit("README.md: skill-package markers not found")
        data = text.encode("utf-8")
    return data


def add_file(zf: zipfile.ZipFile, src: Path, name: str, data: bytes) -> None:
    """Add one file with a fixed timestamp and its real exec bit."""
    info = zipfile.ZipInfo(name, date_time=(2026, 12, 4, 0, 0, 0))
    executable = src.suffix == ".sh" or bool(src.stat().st_mode & 0o111)
    info.external_attr = (0o100000 | (0o755 if executable else 0o644)) << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    zf.writestr(info, data)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build vexia-skill.zip")
    parser.add_argument(
        "--allow-dirty", action="store_true",
        help="build even with untracked or modified files (tracked files "
             "are still the only ones shipped)",
    )
    args = parser.parse_args()

    for rel in SKILL_PARTS:
        if not (SKILL_DIR / rel).is_file():
            print(f"missing skill file: skill/{rel}", file=sys.stderr)
            return 1

    dirty = dirty_lines()
    if dirty and not args.allow_dirty:
        print("refusing to build: the working tree is not clean.",
              file=sys.stderr)
        for line in dirty:
            print(f"  {line}", file=sys.stderr)
        print("Commit or remove these files (audit reports included), "
              "or pass --allow-dirty.", file=sys.stderr)
        return 1

    source = gather_snapshot()
    with zipfile.ZipFile(OUTPUT, "w") as zf:
        for rel in SKILL_PARTS:
            src = SKILL_DIR / rel
            add_file(zf, src, rel, src.read_bytes())
        for rel in source:
            add_file(zf, ROOT / rel, f"assets/vexia/{rel}", read_for_zip(rel))

    if dirty:
        untracked = [line[3:] for line in dirty if line.startswith("??")]
        modified = [line[3:] for line in dirty if not line.startswith("??")]
        print("warning: built from a dirty tree (--allow-dirty).")
        if untracked:
            print(f"  left out ({len(untracked)} untracked): "
                  + ", ".join(untracked))
        if modified:
            print(f"  shipped with working-tree changes ({len(modified)} "
                  "modified tracked files)")
    print(f"wrote {OUTPUT.name}: {len(SKILL_PARTS)} skill files + "
          f"{len(source)} source files, {OUTPUT.stat().st_size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
