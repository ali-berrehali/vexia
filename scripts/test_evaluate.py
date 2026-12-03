"""Tests for the evaluation harness (scripts/evaluate.py).

The harness scores the agent on the fixed 30-turn sample, so these
tests pin the arithmetic (rates, median, per-worker and per-day
breakdowns), the expected-value comparison, the integrity checks,
and the report formats — including that a deliberately broken sample
fails instead of passing silently.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import evaluate
from evaluate import (
    check_expected,
    check_integrity,
    compute_metrics,
    evaluate as run_evaluation,
    find_ungrounded_resolved,
    format_report,
    load_turns_from_json,
    load_turns_from_ts,
    median,
    rate,
    summarise,
)

REPO = Path(__file__).resolve().parent.parent
TURNS_PATH = REPO / "cli/data/turns.json"


@pytest.fixture(scope="module")
def turns():
    return load_turns_from_json(TURNS_PATH)


@pytest.fixture(scope="module")
def metrics(turns):
    return compute_metrics(turns)


# --- Small arithmetic helpers ---------------------------------------------

def test_rate_handles_empty_whole():
    assert rate(0, 0) == 0
    assert rate(3, 6) == 0.5


def test_median_odd_and_even():
    assert median([3, 1, 2]) == 2
    assert median([1, 2, 3, 4]) == 2.5
    assert median([]) == 0


def test_summarise_counts_containment_correctly():
    sample = [
        {"resolved": True, "escalated": False, "grounded": True},
        {"resolved": True, "escalated": True, "grounded": True},
        {"resolved": False, "escalated": True, "grounded": False},
        {"resolved": True, "escalated": False, "grounded": False},
    ]
    summary = summarise(sample)
    assert summary["containment"] == 0.5  # 2 of 4 contained
    assert summary["resolution"] == 0.75
    assert summary["handoff"] == 0.5
    assert summary["grounded"] == 0.5


# --- Metrics on the real sample -------------------------------------------

def test_headline_metrics_match_the_analytics_page(metrics):
    assert metrics["total"] == 30
    assert metrics["escalated"] == 6
    assert metrics["containmentRate"] == pytest.approx(0.80)
    assert metrics["resolutionRate"] == pytest.approx(0.90)
    assert metrics["handoffRate"] == pytest.approx(0.20)
    assert metrics["groundedRate"] == pytest.approx(0.90)
    assert metrics["medianFirstReplyMs"] == 1200


def test_per_worker_breakdown(metrics):
    workers = {w["worker"]: w for w in metrics["perWorker"]}
    assert workers["tracking"]["turns"] == 10
    assert workers["tracking"]["containmentRate"] == pytest.approx(1.0)
    assert workers["refund"]["turns"] == 8
    assert workers["refund"]["containmentRate"] == pytest.approx(0.75)
    assert workers["escalation"]["containmentRate"] == pytest.approx(0.0)
    assert workers["fallback"]["groundedRate"] == pytest.approx(0.0)
    assert workers["fallback"]["resolutionRate"] == pytest.approx(2 / 3)


def test_per_day_breakdown(metrics):
    days = {d["date"]: d for d in metrics["perDay"]}
    assert days["2026-11-27"]["turns"] == 4
    assert days["2026-12-01"]["turns"] == 5
    assert days["2026-12-03"]["turns"] == 5
    assert days["2026-12-03"]["containmentRate"] == pytest.approx(0.6)
    assert len(days) == 7


def test_per_channel_breakdown(metrics):
    channels = {c["channel"]: c for c in metrics["perChannel"]}
    assert channels["Chat"]["turns"] == 22
    assert channels["Voice"]["turns"] == 8


def test_metrics_from_typescript_agree_with_json(turns):
    ts_turns = load_turns_from_ts(REPO)
    assert compute_metrics(ts_turns) == compute_metrics(turns)


# --- Expected-value comparison --------------------------------------------

def test_check_expected_passes_for_real_sample(metrics):
    assert check_expected(metrics) == []


def test_check_expected_fails_when_containment_drops(turns):
    broken = [dict(t) for t in turns]
    broken[0]["resolved"] = False  # containment 24 -> 23 of 30
    failures = check_expected(compute_metrics(broken))
    assert any("containmentRate" in f for f in failures)


def test_check_expected_fails_on_wrong_total(turns):
    failures = check_expected(compute_metrics(turns[:29]))
    assert any("total turns" in f for f in failures)


def test_check_expected_fails_on_wrong_median(turns):
    broken = [dict(t) for t in turns]
    for turn in broken:
        turn["firstReplyMs"] = 500
    failures = check_expected(compute_metrics(broken))
    assert any("median first reply" in f for f in failures)


def test_check_expected_fails_on_wrong_per_day_counts(turns):
    broken = [dict(t) for t in turns]
    broken[0]["date"] = "2026-12-03"
    failures = check_expected(compute_metrics(broken))
    assert any("per-day" in f for f in failures)


# --- Integrity ------------------------------------------------------------

def test_check_integrity_passes_for_real_sample(turns):
    assert check_integrity(turns) == []


def test_check_integrity_catches_duplicate_ids(turns):
    broken = [dict(t) for t in turns]
    broken[1]["id"] = broken[0]["id"]
    assert any("duplicate turn id" in p for p in check_integrity(broken))


def test_check_integrity_catches_bad_reply_time(turns):
    broken = [dict(t) for t in turns]
    broken[0]["firstReplyMs"] = -5
    assert any("invalid firstReplyMs" in p for p in check_integrity(broken))


def test_check_integrity_catches_non_boolean_flag(turns):
    broken = [dict(t) for t in turns]
    broken[0]["grounded"] = "yes"
    assert any("non-boolean grounded" in p for p in check_integrity(broken))


def test_ungrounded_resolved_turns_are_the_fallback_pair(turns):
    assert find_ungrounded_resolved(turns) == ["turn-7", "turn-25"]


# --- Full evaluation and reporting ----------------------------------------

def test_full_evaluation_passes(turns):
    report = run_evaluation(turns)
    assert report["passed"] is True
    assert report["failures"] == []
    assert report["integrityProblems"] == []
    assert report["workerCounts"] == {
        "refund": 8,
        "tracking": 10,
        "subscription": 6,
        "escalation": 3,
        "fallback": 3,
    }
    assert report["channelCounts"] == {"Chat": 22, "Voice": 8}


def test_full_evaluation_fails_on_broken_sample(turns):
    broken = [dict(t) for t in turns]
    broken[0]["grounded"] = False
    broken[1]["grounded"] = False  # grounded 27 -> 25 of 30 = 83%
    report = run_evaluation(broken)
    assert report["passed"] is False
    assert any("groundedRate" in f for f in report["failures"])


def test_format_report_contains_pass_and_numbers(turns):
    text = format_report(run_evaluation(turns))
    assert "80%" in text and "90%" in text and "1200 ms" in text
    assert text.strip().endswith("PASS")


def test_format_report_ends_with_fail_on_broken_sample(turns):
    broken = [dict(t) for t in turns]
    broken[0]["resolved"] = False
    text = format_report(run_evaluation(broken))
    assert text.strip().endswith("FAIL")
    assert "FAIL:" in text


def test_main_json_mode_writes_report_file(tmp_path, capsys):
    out = tmp_path / "report.json"
    code = evaluate.main(
        ["--repo", str(REPO), "--json", "--out", str(out)]
    )
    assert code == 0
    report = json.loads(out.read_text())
    assert report["passed"] is True
    assert report["metrics"]["total"] == 30


def test_main_returns_one_on_broken_sample(tmp_path):
    broken_path = tmp_path / "turns.json"
    turns = load_turns_from_json(TURNS_PATH)
    turns[0]["resolved"] = False
    broken_path.write_text(json.dumps(turns))
    assert evaluate.main(["--turns", str(broken_path)]) == 1


def test_main_ts_mode_passes():
    assert evaluate.main(["--repo", str(REPO), "--ts"]) == 0


def test_main_missing_file_returns_one(capsys):
    assert evaluate.main(["--turns", "/nonexistent/turns.json"]) == 1
