"""Tests for the seed-data generator (scripts/seed.py).

The generator is the single source of truth for the polyglot data,
so these tests pin its behaviour: the canonical data matches the
TypeScript workspace, the generated JSON files agree with the
generator, and the validation catches malformed data.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import seed
from seed import (
    ARTICLES,
    CONVERSATIONS,
    CUSTOMERS,
    ORDERS,
    PLAYBOOKS,
    SEED_ROWS,
    TRANSCRIPTS,
    build_datasets,
    build_turns,
    check_datasets,
    cross_check_all,
    cross_check_analytics,
    cross_check_articles,
    cross_check_conversations,
    cross_check_playbooks,
    cross_check_transcripts,
    validate_datasets,
    write_datasets,
)

REPO = Path(__file__).resolve().parent.parent


# --- Canonical data shape -------------------------------------------------

def test_seed_rows_count_is_thirty():
    assert len(SEED_ROWS) == 30


def test_build_turns_assigns_sequential_ids():
    turns = build_turns()
    assert [t["id"] for t in turns] == [f"turn-{i}" for i in range(1, 31)]
    assert turns[0]["conversationId"] == "CONV-271"
    assert turns[-1]["conversationId"] == "CONV-297"


def test_build_turns_preserves_row_fields():
    turns = build_turns()
    first = turns[0]
    assert first == {
        "id": "turn-1",
        "conversationId": "CONV-271",
        "date": "2026-11-27",
        "channel": "Chat",
        "worker": "tracking",
        "grounded": True,
        "escalated": False,
        "resolved": True,
        "firstReplyMs": 900,
    }
    # The escalated-and-unresolved turn from 1 Dec (CONV-289).
    escalated = [t for t in turns if t["conversationId"] == "CONV-289"][0]
    assert escalated["escalated"] is True and escalated["resolved"] is False


def test_turn_counts_match_analytics_comment():
    turns = build_turns()
    workers = {w: sum(1 for t in turns if t["worker"] == w) for w in seed.WORKERS}
    assert workers == {
        "refund": 8,
        "tracking": 10,
        "subscription": 6,
        "escalation": 3,
        "fallback": 3,
    }
    assert sum(1 for t in turns if t["escalated"]) == 6
    assert sum(1 for t in turns if t["resolved"]) == 27
    assert sum(1 for t in turns if t["grounded"]) == 27
    assert sum(1 for t in turns if t["resolved"] and not t["escalated"]) == 24


def test_median_first_reply_is_1200():
    replies = sorted(t["firstReplyMs"] for t in build_turns())
    assert (replies[14] + replies[15]) / 2 == 1200


def test_articles_are_the_three_knowledge_base_entries():
    assert [a["id"] for a in ARTICLES] == ["KB-1", "KB-2", "KB-3"]
    assert ARTICLES[0]["title"] == "Refund policy"
    assert ARTICLES[1]["title"] == "Order tracking"
    assert ARTICLES[2]["title"] == "Cancelling a subscription"
    for article in ARTICLES:
        assert article["body"]
        assert article["updatedAt"] <= seed.SAMPLE_END


def test_playbooks_have_matching_version_history():
    assert [p["id"] for p in PLAYBOOKS] == ["PB-1", "PB-2", "PB-3"]
    for playbook in PLAYBOOKS:
        assert playbook["version"] == 1
        assert len(playbook["versions"]) == 1
        version = playbook["versions"][0]
        assert version["title"] == playbook["title"]
        assert version["steps"] == playbook["steps"]
        assert version["changeSummary"] == "Initial version."


def test_conversations_customers_orders_link_up():
    assert [c["id"] for c in CONVERSATIONS] == ["CONV-301", "CONV-302", "CONV-303"]
    customer_ids = {c["id"] for c in CUSTOMERS}
    for conv in CONVERSATIONS:
        assert conv["customerId"] in customer_ids
    order_customers = {o["customerId"] for o in ORDERS}
    assert order_customers <= customer_ids
    assert {o["id"] for o in ORDERS} == {"ORD-1042", "ORD-1043", "ORD-1044"}
    refunded = [o for o in ORDERS if o["status"] == "refunded"]
    assert len(refunded) == 1 and refunded[0]["id"] == "ORD-1044"


def test_transcripts_cover_all_conversations_and_start_with_user():
    assert set(TRANSCRIPTS) == {"CONV-301", "CONV-302", "CONV-303"}
    assert len(TRANSCRIPTS["CONV-301"]) == 2
    assert len(TRANSCRIPTS["CONV-302"]) == 4
    assert len(TRANSCRIPTS["CONV-303"]) == 2
    for messages in TRANSCRIPTS.values():
        assert messages[0]["role"] == "user"
        for message in messages:
            if message["role"] == "agent":
                assert "turn" in message
                assert message["turn"]["worker"] in seed.WORKERS


def test_transcript_turns_match_the_recorded_behaviour():
    conv302 = TRANSCRIPTS["CONV-302"]
    # The refund refusal, then the explicit handoff.
    assert conv302[1]["turn"]["escalated"] is False
    assert conv302[3]["turn"]["escalated"] is True
    assert conv302[3]["turn"]["worker"] == "escalation"
    # The subscription cancellation waits in the approval gate.
    conv303 = TRANSCRIPTS["CONV-303"][1]["turn"]
    assert conv303["requiresApproval"] is True
    assert conv303["pendingAction"]["kind"] == "cancel-subscription"
    assert conv303["pendingAction"]["status"] == "pending"


def test_build_datasets_returns_every_dataset():
    datasets = build_datasets()
    assert set(datasets) == {
        "turns",
        "articles",
        "playbooks",
        "conversations",
        "customers",
        "orders",
        "transcripts",
    }
    assert len(datasets["turns"]) == 30


# --- Validation -----------------------------------------------------------

def test_validate_datasets_passes_for_canonical_data():
    assert validate_datasets() == []


def test_validate_datasets_catches_wrong_turn_count():
    datasets = build_datasets()
    datasets["turns"] = datasets["turns"][:29]
    problems = validate_datasets(datasets)
    assert any("30 turns" in p for p in problems)


def test_validate_datasets_catches_unknown_worker():
    datasets = build_datasets()
    datasets["turns"][0]["worker"] = "billing"
    problems = validate_datasets(datasets)
    assert any("unknown worker" in p for p in problems)


def test_validate_datasets_catches_date_outside_window():
    datasets = build_datasets()
    datasets["turns"][0]["date"] = "2026-11-01"
    problems = validate_datasets(datasets)
    assert any("outside the sample window" in p for p in problems)


def test_validate_datasets_catches_playbook_version_mismatch():
    datasets = build_datasets()
    datasets["playbooks"][0]["version"] = 2
    problems = validate_datasets(datasets)
    assert any("version does not match" in p for p in problems)


# --- Cross-checks against TypeScript --------------------------------------

def test_cross_check_analytics_matches_typescript():
    assert cross_check_analytics(REPO) == []


def test_cross_check_articles_matches_typescript():
    assert cross_check_articles(REPO) == []


def test_cross_check_playbooks_matches_typescript():
    assert cross_check_playbooks(REPO) == []


def test_cross_check_conversations_matches_typescript():
    assert cross_check_conversations(REPO) == []


def test_cross_check_transcripts_matches_typescript():
    assert cross_check_transcripts(REPO) == []


def test_cross_check_all_matches_typescript():
    assert cross_check_all(REPO) == []


# --- Generation -----------------------------------------------------------

def test_generated_files_are_up_to_date(tmp_path):
    # Copy the repo layout into a temp dir is heavy; instead verify
    # the real generated files agree with the generator.
    assert check_datasets(REPO) == []


def test_write_datasets_round_trips(tmp_path):
    written = write_datasets(tmp_path)
    assert len(written) == 15  # 7 cli + 7 server + 1 cpp
    assert check_datasets(tmp_path) == []
    turns = json.loads((tmp_path / "cli/data/turns.json").read_text())
    assert len(turns) == 30
    articles = json.loads((tmp_path / "cpp/data/articles.json").read_text())
    assert [a["id"] for a in articles] == ["KB-1", "KB-2", "KB-3"]


def test_check_datasets_reports_missing_file(tmp_path):
    write_datasets(tmp_path)
    (tmp_path / "server/data/turns.json").unlink()
    problems = check_datasets(tmp_path)
    assert any("missing" in p and "turns.json" in p for p in problems)


def test_check_datasets_reports_stale_file(tmp_path):
    write_datasets(tmp_path)
    path = tmp_path / "cli/data/turns.json"
    data = json.loads(path.read_text())
    data[0]["firstReplyMs"] = 999
    path.write_text(json.dumps(data))
    problems = check_datasets(tmp_path)
    assert any("out of date" in p for p in problems)


def test_main_check_mode_returns_zero(capsys):
    assert seed.main(["--repo", str(REPO), "--check"]) == 0


def test_main_out_mode_writes_one_directory(tmp_path):
    assert seed.main(["--repo", str(REPO), "--out", str(tmp_path)]) == 0
    assert len(list(tmp_path.glob("*.json"))) == 7


# ---------------------------------------------------------------------------
# SQL seed rows (db/schema.sql) agree with the canonical data.
# ---------------------------------------------------------------------------

def test_cross_check_sql_matches_schema():
    assert seed.cross_check_sql(REPO) == []


def test_sql_inserts_parses_every_seed_table():
    rows = seed.sql_inserts((REPO / "db" / "schema.sql").read_text(encoding="utf-8"))
    assert len(rows["turn_records"]) == 30
    assert len(rows["messages"]) == 8
    assert len(rows["trace_steps"]) == 18
    assert rows["orders"][0]["amount_cents"] == 12900
    assert rows["turn_records"][0]["grounded"] is True


def test_sql_inserts_handles_escaped_quotes_and_null():
    rows = seed.sql_inserts("INSERT INTO t (a, b, c) VALUES ('it''s', NULL, -5), ('x', TRUE, 0);")
    assert rows["t"] == [{"a": "it's", "b": None, "c": -5}, {"a": "x", "b": True, "c": 0}]


def test_cross_check_sql_detects_drift(tmp_path):
    schema = (REPO / "db" / "schema.sql").read_text(encoding="utf-8")
    (tmp_path / "db").mkdir()
    (tmp_path / "db" / "schema.sql").write_text(
        schema.replace("'Nimbus Keyboard', 8900", "'Nimbus Keyboard', 8999").replace(
            "'CONV-271', '2026-11-27', 'Chat', 'tracking', TRUE, FALSE, TRUE, 900)",
            "'CONV-271', '2026-11-27', 'Chat', 'tracking', TRUE, FALSE, TRUE, 901)",
        ),
        encoding="utf-8",
    )
    problems = seed.cross_check_sql(tmp_path)
    assert any("orders row 2" in p for p in problems)
    assert any("turn_records row 1" in p for p in problems)
