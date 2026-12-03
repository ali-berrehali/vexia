#!/usr/bin/env python3
"""Vexia evaluation harness (Phase 5, polyglot step).

Scores the agent on the fixed 30-turn demo sample — the same sample
the TypeScript analytics page summarises (``src/agent/analytics.ts``)
— and prints a pass/fail summary. The harness is deliberately
independent of :mod:`seed`: it reads the generated ``turns.json``
(and, with ``--ts``, re-derives the rows straight from the
TypeScript source) and recomputes every metric from the rows, so a
number can only pass when the data and the arithmetic agree.

Metrics (definitions copied from ``src/agent/analytics.ts``)
------------------------------------------------------------
``containment``  resolved AND NOT escalated, over all turns.
``resolution``   resolved, over all turns.
``handoff``      escalated, over all turns.
``grounded``     answers backed by citations, over all turns.
``median_first_reply_ms``
                 median milliseconds to the agent's first reply.

Expected values for the shipped sample::

    containment 0.80, resolution 0.90, handoff 0.20, grounded 0.90,
    median first reply 1,200 ms, 30 turns.

Thresholds: the harness passes when every metric is within
``--tolerance`` (default 0.005, i.e. half a percentage point) of the
expected value and the median reply is within 1 ms. The per-worker
and per-day breakdowns are reported for inspection and are checked
against their own expected tables, so a regression in one worker
cannot hide behind a correct overall average.

The harness also evaluates grounding quality per worker (the
fallback worker answers without citations by design — see
``src/agent/workers.ts`` — so its grounded rate is expected to be
0%) and flags any turn that is resolved but ungrounded, and any
turn that is escalated but also counted as contained (impossible by
definition) as a data-integrity failure.

Usage::

    python3 scripts/evaluate.py [--turns FILE] [--ts] [--json] [--out FILE]

``--turns`` reads a turns JSON file (default: ``cli/data/turns.json``
next to this script's repo). ``--ts`` re-derives the rows from
``src/agent/analytics.ts`` instead. ``--json`` prints the report as
JSON; otherwise a human-readable summary is printed. ``--out``
writes the report (in the chosen format) to a file as well.

Exit code is 0 when every check passes, 1 when any check fails.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

# Expected outcomes for the shipped 30-turn sample. These are the
# numbers the TypeScript analytics page shows; the harness verifies
# the data reproduces them, it does not assume them.
EXPECTED: dict[str, Any] = {
    "total": 30,
    "containment": 0.80,
    "resolution": 0.90,
    "handoff": 0.20,
    "grounded": 0.90,
    "median_first_reply_ms": 1200,
}

# Expected per-worker turn counts and containment, from the same rows.
# (Worker counts: refund 8, tracking 10, subscription 6, escalation 3,
# fallback 3 — see the SEED_ROWS comment in analytics.ts.)
EXPECTED_WORKERS: dict[str, dict[str, Any]] = {
    "refund": {"turns": 8, "containment": 0.75, "resolution": 0.875, "grounded": 1.0},
    "tracking": {"turns": 10, "containment": 1.0, "resolution": 1.0, "grounded": 1.0},
    "subscription": {"turns": 6, "containment": 1.0, "resolution": 1.0, "grounded": 1.0},
    "escalation": {"turns": 3, "containment": 0.0, "resolution": 2 / 3, "grounded": 1.0},
    "fallback": {"turns": 3, "containment": 2 / 3, "resolution": 2 / 3, "grounded": 0.0},
}

# Expected per-day turn counts (27 Nov - 3 Dec 2026).
EXPECTED_DAYS: dict[str, int] = {
    "2026-11-27": 4,
    "2026-11-28": 4,
    "2026-11-29": 4,
    "2026-11-30": 4,
    "2026-12-01": 5,
    "2026-12-02": 4,
    "2026-12-03": 5,
}

DEFAULT_TOLERANCE = 0.005

WORKER_ORDER = ["refund", "tracking", "subscription", "escalation", "fallback"]


def median(values: list[float]) -> float:
    """Median of a list of numbers; 0 for an empty list."""
    if not values:
        return 0.0
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2 == 1:
        return float(ordered[middle])
    return (ordered[middle - 1] + ordered[middle]) / 2.0


def rate(part: int, whole: int) -> float:
    """A part/whole rate; 0 when the whole is empty."""
    return part / whole if whole else 0.0


def summarise(turns: list[dict[str, Any]]) -> dict[str, float]:
    """The four headline rates for a list of turns."""
    total = len(turns)
    contained = sum(1 for t in turns if t["resolved"] and not t["escalated"])
    resolved = sum(1 for t in turns if t["resolved"])
    escalated = sum(1 for t in turns if t["escalated"])
    grounded = sum(1 for t in turns if t["grounded"])
    return {
        "containment": rate(contained, total),
        "resolution": rate(resolved, total),
        "handoff": rate(escalated, total),
        "grounded": rate(grounded, total),
    }


def compute_metrics(turns: list[dict[str, Any]]) -> dict[str, Any]:
    """Full metric report for a list of turns.

    Includes the headline rates, the median first reply, per-worker
    and per-day breakdowns, and a channel split, all computed from
    the rows. The shape mirrors the TypeScript ``AnalyticsSummary``
    so the Rust CLI, Go server, and this harness can be compared
    field for field.
    """
    summary = summarise(turns)
    per_worker: list[dict[str, Any]] = []
    for worker in WORKER_ORDER:
        worker_turns = [t for t in turns if t["worker"] == worker]
        if not worker_turns:
            continue
        worker_summary = summarise(worker_turns)
        per_worker.append(
            {
                "worker": worker,
                "turns": len(worker_turns),
                "containmentRate": worker_summary["containment"],
                "resolutionRate": worker_summary["resolution"],
                "groundedRate": worker_summary["grounded"],
                "escalated": sum(1 for t in worker_turns if t["escalated"]),
            }
        )
    per_day: list[dict[str, Any]] = []
    for date in sorted({t["date"] for t in turns}):
        day_turns = [t for t in turns if t["date"] == date]
        day_summary = summarise(day_turns)
        per_day.append(
            {
                "date": date,
                "turns": len(day_turns),
                "containmentRate": day_summary["containment"],
                "resolutionRate": day_summary["resolution"],
                "groundedRate": day_summary["grounded"],
            }
        )
    per_channel: list[dict[str, Any]] = []
    for channel in ("Chat", "Voice"):
        channel_turns = [t for t in turns if t["channel"] == channel]
        if not channel_turns:
            continue
        channel_summary = summarise(channel_turns)
        per_channel.append(
            {
                "channel": channel,
                "turns": len(channel_turns),
                "containmentRate": channel_summary["containment"],
                "resolutionRate": channel_summary["resolution"],
                "groundedRate": channel_summary["grounded"],
            }
        )
    return {
        "total": len(turns),
        "escalated": sum(1 for t in turns if t["escalated"]),
        "containmentRate": summary["containment"],
        "resolutionRate": summary["resolution"],
        "handoffRate": summary["handoff"],
        "groundedRate": summary["grounded"],
        "medianFirstReplyMs": median([float(t["firstReplyMs"]) for t in turns]),
        "perWorker": per_worker,
        "perDay": per_day,
        "perChannel": per_channel,
    }


def check_integrity(turns: list[dict[str, Any]]) -> list[str]:
    """Data-integrity failures: contradictions inside the rows.

    A turn cannot be both escalated and contained; an escalated turn
    that is also resolved must have been resolved by the human after
    the handoff (allowed); a turn with no worker, no date, or a
    negative reply time is malformed. Ungrounded-but-resolved turns
    are reported as warnings here (the fallback worker resolves
    general questions without citations by design) and listed
    separately so the caller can see them.
    """
    problems: list[str] = []
    seen: set[str] = set()
    for turn in turns:
        turn_id = turn.get("id", "?")
        if turn_id in seen:
            problems.append(f"duplicate turn id {turn_id}")
        seen.add(turn_id)
        if turn.get("worker") not in WORKER_ORDER:
            problems.append(f"turn {turn_id} has unknown worker {turn.get('worker')!r}")
        if not turn.get("date"):
            problems.append(f"turn {turn_id} has no date")
        reply = turn.get("firstReplyMs")
        if not isinstance(reply, (int, float)) or reply <= 0:
            problems.append(f"turn {turn_id} has invalid firstReplyMs {reply!r}")
        for field in ("grounded", "escalated", "resolved"):
            if not isinstance(turn.get(field), bool):
                problems.append(f"turn {turn_id} has non-boolean {field}")
    return problems


def find_ungrounded_resolved(turns: list[dict[str, Any]]) -> list[str]:
    """Ids of turns resolved without citations (fallback by design)."""
    return [t["id"] for t in turns if t["resolved"] and not t["grounded"]]


def check_expected(
    metrics: dict[str, Any], tolerance: float = DEFAULT_TOLERANCE
) -> list[str]:
    """Compare computed metrics with the expected values.

    Returns a list of failure descriptions; empty means pass.
    """
    failures: list[str] = []
    if metrics["total"] != EXPECTED["total"]:
        failures.append(
            f"total turns {metrics['total']} != expected {EXPECTED['total']}"
        )
    for key, expected in (
        ("containmentRate", EXPECTED["containment"]),
        ("resolutionRate", EXPECTED["resolution"]),
        ("handoffRate", EXPECTED["handoff"]),
        ("groundedRate", EXPECTED["grounded"]),
    ):
        actual = metrics[key]
        if abs(actual - expected) > tolerance:
            failures.append(
                f"{key} {actual:.4f} != expected {expected:.4f} "
                f"(tolerance {tolerance})"
            )
    if abs(metrics["medianFirstReplyMs"] - EXPECTED["median_first_reply_ms"]) > 1:
        failures.append(
            f"median first reply {metrics['medianFirstReplyMs']} ms != "
            f"expected {EXPECTED['median_first_reply_ms']} ms"
        )
    workers = {w["worker"]: w for w in metrics["perWorker"]}
    for worker, expected in EXPECTED_WORKERS.items():
        actual = workers.get(worker)
        if actual is None:
            failures.append(f"worker {worker} missing from per-worker breakdown")
            continue
        if actual["turns"] != expected["turns"]:
            failures.append(
                f"worker {worker} turns {actual['turns']} != expected {expected['turns']}"
            )
        for key, exp_key in (
            ("containmentRate", "containment"),
            ("resolutionRate", "resolution"),
            ("groundedRate", "grounded"),
        ):
            if abs(actual[key] - expected[exp_key]) > tolerance:
                failures.append(
                    f"worker {worker} {key} {actual[key]:.4f} != "
                    f"expected {expected[exp_key]:.4f}"
                )
    days = {d["date"]: d["turns"] for d in metrics["perDay"]}
    if days != EXPECTED_DAYS:
        failures.append(f"per-day turn counts {days} != expected {EXPECTED_DAYS}")
    return failures


def load_turns_from_json(path: Path) -> list[dict[str, Any]]:
    """Load turns from a generated turns.json file."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError(f"{path} does not contain a JSON list of turns")
    return data


_ROW_RE = re.compile(
    r"\['(\d{4}-\d{2}-\d{2})',\s*'(CONV-\d+)',\s*'(Chat|Voice)',\s*'"
    r"(refund|tracking|subscription|escalation|fallback)',\s*"
    r"(true|false),\s*(true|false),\s*(true|false),\s*(\d+)\]"
)
_BOOL = {"true": True, "false": False}


def load_turns_from_ts(repo_root: Path) -> list[dict[str, Any]]:
    """Re-derive the turns straight from src/agent/analytics.ts.

    Used with ``--ts`` so the harness can score the TypeScript
    source itself, with no generated file in between.
    """
    text = (repo_root / "src/agent/analytics.ts").read_text(encoding="utf-8")
    rows = _ROW_RE.findall(text)
    if len(rows) != 30:
        raise ValueError(f"expected 30 seed rows in analytics.ts, found {len(rows)}")
    turns: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        date, conv, channel, worker, grounded, escalated, resolved, ms = row
        turns.append(
            {
                "id": f"turn-{index}",
                "conversationId": conv,
                "date": date,
                "channel": channel,
                "worker": worker,
                "grounded": _BOOL[grounded],
                "escalated": _BOOL[escalated],
                "resolved": _BOOL[resolved],
                "firstReplyMs": int(ms),
            }
        )
    return turns


def evaluate(
    turns: list[dict[str, Any]], tolerance: float = DEFAULT_TOLERANCE
) -> dict[str, Any]:
    """Run the full evaluation and return the report dict."""
    metrics = compute_metrics(turns)
    integrity = check_integrity(turns)
    failures = check_expected(metrics, tolerance)
    ungrounded_resolved = find_ungrounded_resolved(turns)
    channel_counts = Counter(t["channel"] for t in turns)
    worker_counts = Counter(t["worker"] for t in turns)
    report = {
        "sourceTurns": len(turns),
        "metrics": metrics,
        "expected": EXPECTED,
        "failures": failures,
        "integrityProblems": integrity,
        "ungroundedResolvedTurns": ungrounded_resolved,
        "channelCounts": dict(sorted(channel_counts.items())),
        "workerCounts": {w: worker_counts.get(w, 0) for w in WORKER_ORDER},
        "passed": not failures and not integrity,
    }
    return report


def format_percent(value: float) -> str:
    """A 0-1 rate as a whole-number percentage, e.g. 0.8 -> "80%"."""
    return f"{round(value * 100)}%"


def format_report(report: dict[str, Any]) -> str:
    """Human-readable pass/fail summary."""
    metrics = report["metrics"]
    lines = [
        "Vexia evaluation — 30-turn demo sample",
        f"Turns evaluated: {report['sourceTurns']}",
        "",
        "Headline metrics (expected in brackets):",
        f"  containment:        {format_percent(metrics['containmentRate']):>4}  (80%)",
        f"  resolution:         {format_percent(metrics['resolutionRate']):>4}  (90%)",
        f"  handoff:            {format_percent(metrics['handoffRate']):>4}  (20%)",
        f"  grounded:           {format_percent(metrics['groundedRate']):>4}  (90%)",
        f"  median first reply: {metrics['medianFirstReplyMs']:>4.0f} ms  (1200 ms)",
        "",
        "Per worker:",
    ]
    for worker in metrics["perWorker"]:
        lines.append(
            f"  {worker['worker']:<12} turns {worker['turns']:>2}  "
            f"containment {format_percent(worker['containmentRate']):>4}  "
            f"resolution {format_percent(worker['resolutionRate']):>4}  "
            f"grounded {format_percent(worker['groundedRate']):>4}"
        )
    lines.append("")
    lines.append("Per day:")
    for day in metrics["perDay"]:
        lines.append(
            f"  {day['date']}  turns {day['turns']:>2}  "
            f"containment {format_percent(day['containmentRate']):>4}"
        )
    lines.append("")
    lines.append(
        "Channels: "
        + ", ".join(f"{name} {count}" for name, count in report["channelCounts"].items())
    )
    if report["ungroundedResolvedTurns"]:
        lines.append(
            "Resolved without citations (fallback by design): "
            + ", ".join(report["ungroundedResolvedTurns"])
        )
    lines.append("")
    if report["integrityProblems"]:
        lines.append("Integrity problems:")
        for problem in report["integrityProblems"]:
            lines.append(f"  FAIL: {problem}")
    if report["failures"]:
        lines.append("Metric failures:")
        for failure in report["failures"]:
            lines.append(f"  FAIL: {failure}")
    lines.append("PASS" if report["passed"] else "FAIL")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Evaluate the Vexia agent on the fixed 30-turn sample."
    )
    parser.add_argument(
        "--repo",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="repository root (default: parent of scripts/)",
    )
    parser.add_argument(
        "--turns",
        type=Path,
        default=None,
        help="turns JSON file (default: <repo>/cli/data/turns.json)",
    )
    parser.add_argument(
        "--ts",
        action="store_true",
        help="derive the turns from src/agent/analytics.ts instead",
    )
    parser.add_argument(
        "--tolerance",
        type=float,
        default=DEFAULT_TOLERANCE,
        help="allowed rate difference from expected (default 0.005)",
    )
    parser.add_argument(
        "--json", action="store_true", help="print the report as JSON"
    )
    parser.add_argument(
        "--out", type=Path, default=None, help="also write the report to a file"
    )
    args = parser.parse_args(argv)

    try:
        if args.ts:
            turns = load_turns_from_ts(args.repo)
        else:
            turns_path = args.turns or (args.repo / "cli/data/turns.json")
            turns = load_turns_from_json(turns_path)
    except (OSError, ValueError) as exc:
        print(f"evaluate: error: {exc}", file=sys.stderr)
        return 1

    report = evaluate(turns, args.tolerance)
    output = (
        json.dumps(report, indent=2, ensure_ascii=False) + "\n"
        if args.json
        else format_report(report)
    )
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(output, encoding="utf-8")
    sys.stdout.write(output)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
