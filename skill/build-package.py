#!/usr/bin/env python3
"""Build the Agensi skill package.

This is a maintainer tool — it is not shipped inside the zip.

Usage (from the Vexia repo root):  python3 skill/build-package.py
It writes vexia-skill.zip at the repo root (git-ignored).

What goes in the zip:
  SKILL.md
  scripts/check-prereqs.sh, scripts/verify.sh
  references/engine-limits.md, references/turn-contract.md
  assets/vexia/...   a snapshot of the source: every tracked or
                     untracked, non-ignored file in the working
                     tree, except skill/ itself, verification
                     reports, and zip files.

Local only: it reads the git file list and the files, then writes
one zip.
"""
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


def collect_source() -> list[str]:
    """Working-tree files to snapshot under assets/vexia/."""
    listed = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "-z"],
        cwd=ROOT, check=True, capture_output=True,
    ).stdout.decode().split("\0")
    snapshot = []
    for rel in listed:
        if not rel or rel.startswith("skill/") or rel.endswith(".zip"):
            continue
        if Path(rel).name.startswith("VERIFY-REPORT"):
            continue
        if (ROOT / rel).is_file():
            snapshot.append(rel)
    return sorted(snapshot)


def write_entry(zf: zipfile.ZipFile, src: Path, name: str) -> None:
    """Add one file with a fixed timestamp and its real exec bit."""
    info = zipfile.ZipInfo(name, date_time=(2026, 12, 4, 0, 0, 0))
    executable = src.suffix == ".sh" or bool(src.stat().st_mode & 0o111)
    info.external_attr = (0o100000 | (0o755 if executable else 0o644)) << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    zf.writestr(info, src.read_bytes())


def main() -> int:
    for rel in SKILL_PARTS:
        if not (SKILL_DIR / rel).is_file():
            print(f"missing skill file: skill/{rel}", file=sys.stderr)
            return 1
    source = collect_source()
    with zipfile.ZipFile(OUTPUT, "w") as zf:
        for rel in SKILL_PARTS:
            write_entry(zf, SKILL_DIR / rel, rel)
        for rel in source:
            write_entry(zf, ROOT / rel, f"assets/vexia/{rel}")
    print(f"wrote {OUTPUT.name}: {len(SKILL_PARTS)} skill files + "
          f"{len(source)} source files, {OUTPUT.stat().st_size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
