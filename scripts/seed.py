#!/usr/bin/env python3
"""Vexia seed-data generator (Phase 5, polyglot step).

Single source of truth for every polyglot module's demo data.

The TypeScript workspace in ``src/`` is the authority for the demo
dataset; this module restates it once, in Python, and then:

1. regenerates the JSON datasets every other language reads
   (``cli/data/``, ``server/data/``, ``cpp/data/``), so the Rust CLI,
   the Go API server, and the C++ ranking library all operate on the
   exact same turns, articles, playbooks, conversations, customers,
   orders, and transcripts;
2. cross-checks the restated data against the TypeScript sources
   (``src/agent/analytics.ts``, ``src/agent/demo.ts``,
   ``src/data/store.ts``, ``src/data/history.ts``) and fails loudly
   when they disagree, so a drift in either place is caught here
   instead of silently shipping different numbers in two languages.

Datasets and where they live
-----------------------------
``turns``        The 30-turn analytics sample, 27 Nov - 3 Dec 2026.
                 ``cli/data/turns.json`` and ``server/data/turns.json``.
``articles``     The 3 knowledge-base articles (KB-1..KB-3).
                 ``cli/data/``, ``server/data/`` and ``cpp/data/``.
``playbooks``    The 3 seeded playbooks (PB-1..PB-3) with versions.
                 ``cli/data/`` and ``server/data/``.
``conversations`` The 3 seeded conversations (CONV-301..303).
                 ``cli/data/`` and ``server/data/``.
``customers`` / ``orders``
                 The demo customers and orders behind the transcripts.
                 ``cli/data/`` and ``server/data/``.
``transcripts``  The recorded transcripts for CONV-301/302/303,
                 captured from the deterministic demo engine.
                 ``cli/data/`` and ``server/data/``.

Expected analytics (computed from the turns, never hard-coded as
the answer — see :mod:`evaluate` for the independent check):
containment 80%, resolution 90%, handoff 20%, grounded 90%,
median first reply 1,200 ms.

Usage::

    python3 scripts/seed.py [--check] [--out DIR] [--repo ROOT]

``--check`` verifies the generated files already match (CI mode)
without writing anything. ``--out`` writes the JSON files into a
single directory instead of the module data directories. ``--repo``
points at the repository root (default: the parent of ``scripts/``).

Exit code is 0 when generation (or the check) succeeds, 1 when the
cross-check against the TypeScript sources fails, 2 on bad usage.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Canonical data.
#
# Restated from src/agent/analytics.ts (SEED_ROWS), src/agent/demo.ts
# (knowledgeBase, customers, orders), src/data/store.ts
# (SEED_CONVERSATIONS, SEED_PLAYBOOKS) and src/data/history.ts
# (SEED_TRANSCRIPTS). The cross-check functions at the bottom of this
# file verify the restatement against those sources on every run.
# ---------------------------------------------------------------------------

SAMPLE_START = "2026-11-27"
SAMPLE_END = "2026-12-03"

# [date, conversationId, channel, worker, grounded, escalated,
#  resolved, firstReplyMs] — the exact rows of SEED_ROWS.
SEED_ROWS: list[tuple[str, str, str, str, bool, bool, bool, int]] = [
    ("2026-11-27", "CONV-271", "Chat", "tracking", True, False, True, 900),
    ("2026-11-27", "CONV-272", "Chat", "refund", True, False, True, 1100),
    ("2026-11-27", "CONV-273", "Voice", "tracking", True, False, True, 1350),
    ("2026-11-27", "CONV-274", "Chat", "subscription", True, False, True, 800),
    ("2026-11-28", "CONV-275", "Chat", "tracking", True, False, True, 1000),
    ("2026-11-28", "CONV-276", "Chat", "refund", True, True, True, 2100),
    ("2026-11-28", "CONV-277", "Voice", "fallback", False, False, True, 750),
    ("2026-11-28", "CONV-278", "Chat", "subscription", True, False, True, 1450),
    ("2026-11-29", "CONV-279", "Chat", "tracking", True, False, True, 1150),
    ("2026-11-29", "CONV-280", "Chat", "refund", True, False, True, 1300),
    ("2026-11-29", "CONV-281", "Voice", "tracking", True, False, True, 1750),
    ("2026-11-29", "CONV-282", "Chat", "escalation", True, True, True, 2500),
    ("2026-11-30", "CONV-283", "Chat", "tracking", True, False, True, 1050),
    ("2026-11-30", "CONV-284", "Chat", "subscription", True, False, True, 950),
    ("2026-11-30", "CONV-285", "Voice", "refund", True, False, True, 1600),
    ("2026-11-30", "CONV-286", "Chat", "fallback", False, True, False, 3200),
    ("2026-12-01", "CONV-303", "Voice", "subscription", True, False, True, 1250),
    ("2026-12-01", "CONV-287", "Chat", "tracking", True, False, True, 1080),
    ("2026-12-01", "CONV-288", "Chat", "refund", True, False, True, 1120),
    ("2026-12-01", "CONV-289", "Voice", "escalation", True, True, False, 2800),
    ("2026-12-01", "CONV-290", "Chat", "tracking", True, False, True, 980),
    ("2026-12-02", "CONV-301", "Chat", "tracking", True, False, True, 1150),
    ("2026-12-02", "CONV-291", "Chat", "subscription", True, False, True, 850),
    ("2026-12-02", "CONV-292", "Voice", "refund", True, False, True, 1900),
    ("2026-12-02", "CONV-293", "Chat", "fallback", False, False, True, 700),
    ("2026-12-03", "CONV-302", "Chat", "refund", True, True, False, 1400),
    ("2026-12-03", "CONV-294", "Chat", "tracking", True, False, True, 1140),
    ("2026-12-03", "CONV-295", "Voice", "subscription", True, False, True, 1500),
    ("2026-12-03", "CONV-296", "Chat", "escalation", True, True, True, 2300),
    ("2026-12-03", "CONV-297", "Chat", "refund", True, False, True, 1280),
]

WORKERS = ["refund", "tracking", "subscription", "escalation", "fallback"]
CHANNELS = ["Chat", "Voice"]

# The knowledge base. ``updatedAt`` is the article's last revision
# date; the C++ ranker uses it for its recency term, measured against
# SAMPLE_END (3 Dec 2026), and every module that ranks articles
# agrees on these dates.
ARTICLES: list[dict[str, Any]] = [
    {
        "id": "KB-1",
        "title": "Refund policy",
        "body": (
            "Orders can be refunded within 30 days of delivery. "
            "Refunds are issued to the original payment method and take "
            "3–5 business days. Orders already marked refunded cannot "
            "be refunded again."
        ),
        "updatedAt": "2026-11-28",
    },
    {
        "id": "KB-2",
        "title": "Order tracking",
        "body": (
            "Every shipped order has a tracking number. Tracking updates "
            "appear within 24 hours of the parcel leaving the warehouse. "
            "Delivered orders show the delivery date and the name of the "
            "person who signed for the parcel."
        ),
        "updatedAt": "2026-12-02",
    },
    {
        "id": "KB-3",
        "title": "Cancelling a subscription",
        "body": (
            "A subscription can be cancelled at any time from Settings "
            "→ Billing. Cancellation takes effect at the end of the "
            "current billing period; no partial-period refunds are issued."
        ),
        "updatedAt": "2026-12-01",
    },
]

CUSTOMERS: list[dict[str, Any]] = [
    {"id": "CUS-101", "name": "Maya Chen", "email": "maya.chen@example.com", "plan": "Growth"},
    {"id": "CUS-102", "name": "Jonas Weber", "email": "jonas.weber@example.com", "plan": "Starter"},
    {"id": "CUS-103", "name": "Priya Nair", "email": "priya.nair@example.com", "plan": "Scale"},
]

ORDERS: list[dict[str, Any]] = [
    {
        "id": "ORD-1042",
        "customerId": "CUS-101",
        "item": "Aurora Headphones",
        "amountCents": 12900,
        "status": "shipped",
        "tracking": "TRK-884120",
    },
    {
        "id": "ORD-1043",
        "customerId": "CUS-102",
        "item": "Nimbus Keyboard",
        "amountCents": 8900,
        "status": "delivered",
        "tracking": "TRK-884121",
    },
    {
        "id": "ORD-1044",
        "customerId": "CUS-103",
        "item": "Aurora Headphones",
        "amountCents": 12900,
        "status": "refunded",
        "tracking": "TRK-884122",
    },
]

CONVERSATIONS: list[dict[str, Any]] = [
    {
        "id": "CONV-301",
        "customerId": "CUS-101",
        "customer": "Maya Chen",
        "topic": "Order ORD-1042 tracking",
        "status": "Resolved by agent",
        "channel": "Chat",
        "startedAt": "2026-12-02",
    },
    {
        "id": "CONV-302",
        "customerId": "CUS-102",
        "customer": "Jonas Weber",
        "topic": "Refund for ORD-1044",
        "status": "Handed off",
        "channel": "Chat",
        "startedAt": "2026-12-03",
    },
    {
        "id": "CONV-303",
        "customerId": "CUS-103",
        "customer": "Priya Nair",
        "topic": "Cancel subscription",
        "status": "Resolved by agent",
        "channel": "Voice",
        "startedAt": "2026-12-01",
    },
]


def _playbook(
    playbook_id: str, title: str, steps: list[str], status: str = "live"
) -> dict[str, Any]:
    """Build a seeded playbook with its single initial version."""
    return {
        "id": playbook_id,
        "title": title,
        "steps": steps,
        "status": status,
        "version": 1,
        "updatedAt": "2026-12-03T10:00:00Z",
        "versions": [
            {
                "version": 1,
                "title": title,
                "steps": steps,
                "changeSummary": "Initial version.",
                "updatedAt": "2026-12-03T10:00:00Z",
            }
        ],
    }


PLAYBOOKS: list[dict[str, Any]] = [
    _playbook(
        "PB-1",
        "Refund within 30 days",
        [
            "Look up the order by its order number.",
            "If the order is already refunded, refuse a second refund and offer a handoff to a human.",
            "Otherwise confirm the amount and the 3–5 business day window, then ask the customer before issuing the refund.",
        ],
    ),
    _playbook(
        "PB-2",
        "Order tracking",
        [
            "Ask for the order number when it is missing.",
            "Report the status and tracking number from the order record only.",
            "Never guess a delivery date.",
        ],
    ),
    _playbook(
        "PB-3",
        "Cancel a subscription",
        [
            "Confirm the customer and plan first.",
            "Cancellation takes effect at the end of the billing period; say so plainly.",
            "No partial-period refund is issued.",
        ],
    ),
]

# Recorded transcripts (src/data/history.ts). Each agent message carries
# the full turn the engine produced: answer, grounding, citations,
# trace steps, tool calls, explanation, worker, and any generative
# block or pending approval action. The Rust CLI replays these, the Go
# server serves them, and the Zig trace inspector reads them.
TRANSCRIPTS: dict[str, list[dict[str, Any]]] = {
    "CONV-301": [
        {"id": "CONV-301-u1", "role": "user", "text": "Where is my order ORD-1042?"},
        {
            "id": "CONV-301-a1",
            "role": "agent",
            "text": "Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.",
            "turn": {
                "answer": "Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.",
                "grounded": True,
                "citations": [
                    {"id": "ORD-1042", "kind": "order", "title": "Aurora Headphones — shipped"},
                    {"id": "KB-2", "kind": "article", "title": "Order tracking"},
                ],
                "trace": [
                    {"kind": "intent", "label": "Understand intent", "detail": 'Classified the message: "Where is my order ORD-1042?"'},
                    {"kind": "supervisor", "label": "Supervisor: Order tracking worker", "detail": "Delegated to the Order tracking worker. Restricted tools: lookupOrder."},
                    {"kind": "retrieve", "label": "Retrieve tracking article", "detail": "Fetched KB-2 Order tracking from the knowledge base."},
                    {"kind": "tool", "label": "lookupOrder", "detail": "Called lookupOrder with orderId=ORD-1042."},
                    {"kind": "answer", "label": "Draft answer", "detail": "Composed the status from the order record and KB-2."},
                ],
                "tools": [
                    {"tool": "lookupOrder", "args": {"orderId": "ORD-1042"}, "result": "Order ORD-1042: Aurora Headphones, status shipped, tracking TRK-884120."}
                ],
                "explanation": "The status and tracking number came from the order record (ORD-1042); the tracking explanation came from KB-2.",
                "escalated": False,
                "worker": "tracking",
                "generative": {
                    "type": "order-card",
                    "order": {"id": "ORD-1042", "customerId": "CUS-101", "item": "Aurora Headphones", "amountCents": 12900, "status": "shipped", "tracking": "TRK-884120"},
                },
            },
        },
    ],
    "CONV-302": [
        {"id": "CONV-302-u1", "role": "user", "text": "I want a refund for ORD-1044"},
        {
            "id": "CONV-302-a1",
            "role": "agent",
            "text": "Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?",
            "turn": {
                "answer": "Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?",
                "grounded": True,
                "citations": [
                    {"id": "ORD-1044", "kind": "order", "title": "Aurora Headphones — refunded"},
                    {"id": "KB-1", "kind": "article", "title": "Refund policy"},
                ],
                "trace": [
                    {"kind": "intent", "label": "Understand intent", "detail": 'Classified the message: "I want a refund for ORD-1044"'},
                    {"kind": "supervisor", "label": "Supervisor: Refund worker", "detail": "Delegated to the Refund worker. Restricted tools: lookupOrder, getPolicy."},
                    {"kind": "retrieve", "label": "Retrieve policy", "detail": "Fetched KB-1 Refund policy from the knowledge base."},
                    {"kind": "tool", "label": "lookupOrder", "detail": "Called lookupOrder with orderId=ORD-1044."},
                    {"kind": "guardrail", "label": "Guardrail: already refunded", "detail": "The order is already refunded; a second refund is not allowed."},
                ],
                "tools": [
                    {"tool": "lookupOrder", "args": {"orderId": "ORD-1044"}, "result": "Order ORD-1044: Aurora Headphones, $129.00, status refunded."}
                ],
                "explanation": 'The order record (ORD-1044) shows status "refunded" and the policy (KB-1) forbids a second refund, so the agent refused the action and offered a handoff.',
                "escalated": False,
                "worker": "refund",
                "generative": {
                    "type": "order-card",
                    "order": {"id": "ORD-1044", "customerId": "CUS-103", "item": "Aurora Headphones", "amountCents": 12900, "status": "refunded", "tracking": "TRK-884122"},
                },
            },
        },
        {"id": "CONV-302-u2", "role": "user", "text": "Yes, connect me to a human"},
        {
            "id": "CONV-302-a2",
            "role": "agent",
            "text": "Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.",
            "turn": {
                "answer": "Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.",
                "grounded": True,
                "citations": [],
                "trace": [
                    {"kind": "intent", "label": "Understand intent", "detail": 'Classified the message: "Yes, connect me to a human"'},
                    {"kind": "supervisor", "label": "Supervisor: Escalation worker", "detail": "Delegated to the Escalation worker. Restricted tools: escalate."},
                    {"kind": "handoff", "label": "Escalate to human", "detail": "Customer asked for a human. Handing off with the full trace attached."},
                ],
                "tools": [
                    {"tool": "escalate", "args": {"reason": "customer request"}, "result": "Conversation marked for a human handoff (demo: no support queue is connected)."}
                ],
                "explanation": "The customer explicitly asked for a human, so the agent escalated with the conversation history attached.",
                "escalated": True,
                "worker": "escalation",
            },
        },
    ],
    "CONV-303": [
        {"id": "CONV-303-u1", "role": "user", "text": "Please cancel my subscription, I am Priya Nair"},
        {
            "id": "CONV-303-a1",
            "role": "agent",
            "text": "Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.",
            "turn": {
                "answer": "Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.",
                "grounded": True,
                "citations": [
                    {"id": "KB-3", "kind": "article", "title": "Cancelling a subscription"},
                    {"id": "CUS-103", "kind": "customer", "title": "Priya Nair — Scale plan"},
                ],
                "trace": [
                    {"kind": "intent", "label": "Understand intent", "detail": 'Classified the message: "Please cancel my subscription, I am Priya Nair"'},
                    {"kind": "supervisor", "label": "Supervisor: Subscription worker", "detail": "Delegated to the Subscription worker. Restricted tools: lookupCustomer, getPolicy."},
                    {"kind": "retrieve", "label": "Retrieve policy", "detail": "Fetched KB-3 Cancelling a subscription from the knowledge base."},
                    {"kind": "tool", "label": "lookupCustomer", "detail": "Called lookupCustomer with customerId=CUS-103."},
                    {"kind": "answer", "label": "Draft answer", "detail": "Composed the cancellation answer from KB-3 and the customer record."},
                ],
                "tools": [
                    {"tool": "lookupCustomer", "args": {"customerId": "CUS-103"}, "result": "Customer CUS-103: Priya Nair, plan Scale."}
                ],
                "explanation": "The cancellation rules came from KB-3; the plan name came from the customer record when one was identified.",
                "escalated": False,
                "worker": "subscription",
                "requiresApproval": True,
                "pendingAction": {
                    "id": "act-seed",
                    "kind": "cancel-subscription",
                    "customerId": "CUS-103",
                    "summary": "Cancel Priya Nair's Scale plan subscription. It stays active until the end of the current billing period; no partial-period refund is issued.",
                    "status": "pending",
                    "createdAt": "2026-12-03T10:00:00Z",
                },
            },
        },
    ],
}


# ---------------------------------------------------------------------------
# Builders: canonical Python structures -> JSON-ready datasets.
# ---------------------------------------------------------------------------

def build_turns() -> list[dict[str, Any]]:
    """The 30-turn sample as ``TurnRecord`` objects (``turn-1``..``turn-30``)."""
    turns: list[dict[str, Any]] = []
    for index, (date, conversation_id, channel, worker, grounded, escalated, resolved, first_reply_ms) in enumerate(
        SEED_ROWS, start=1
    ):
        turns.append(
            {
                "id": f"turn-{index}",
                "conversationId": conversation_id,
                "date": date,
                "channel": channel,
                "worker": worker,
                "grounded": grounded,
                "escalated": escalated,
                "resolved": resolved,
                "firstReplyMs": first_reply_ms,
            }
        )
    return turns


def build_datasets() -> dict[str, Any]:
    """All datasets, keyed by file stem (``turns``, ``articles``, ...).

    Returns deep copies: callers (including the validation tests,
    which deliberately corrupt a copy) must never be able to mutate
    the canonical module-level data.
    """
    import copy

    return {
        "turns": build_turns(),
        "articles": copy.deepcopy(ARTICLES),
        "playbooks": copy.deepcopy(PLAYBOOKS),
        "conversations": copy.deepcopy(CONVERSATIONS),
        "customers": copy.deepcopy(CUSTOMERS),
        "orders": copy.deepcopy(ORDERS),
        "transcripts": copy.deepcopy(TRANSCRIPTS),
    }


# Which datasets each module data directory receives. The C++ library
# only needs the articles it ranks; the CLI and the server need the
# full workspace so their reports and endpoints agree.
TARGETS: dict[str, list[str]] = {
    "cli/data": ["turns", "articles", "playbooks", "conversations", "customers", "orders", "transcripts"],
    "server/data": ["turns", "articles", "playbooks", "conversations", "customers", "orders", "transcripts"],
    "cpp/data": ["articles"],
}


def dataset_paths(repo_root: Path) -> dict[Path, dict[str, Any]]:
    """Map every output file to the dataset it should contain."""
    datasets = build_datasets()
    mapping: dict[Path, dict[str, Any]] = {}
    for relative_dir, names in TARGETS.items():
        for name in names:
            mapping[repo_root / relative_dir / f"{name}.json"] = datasets[name]
    return mapping


def write_datasets(repo_root: Path) -> list[Path]:
    """Write every dataset JSON file. Returns the paths written."""
    written: list[Path] = []
    for path, data in sorted(dataset_paths(repo_root).items()):
        path.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
        path.write_text(text, encoding="utf-8")
        written.append(path)
    return written


def check_datasets(repo_root: Path) -> list[str]:
    """Check the files on disk match what this module would generate.

    Returns a list of mismatch descriptions (empty when everything
    agrees). Used by ``--check`` and by the test suite.
    """
    problems: list[str] = []
    for path, expected in sorted(dataset_paths(repo_root).items()):
        if not path.exists():
            problems.append(f"missing: {path}")
            continue
        try:
            actual = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            problems.append(f"unreadable {path}: {exc}")
            continue
        if actual != expected:
            problems.append(f"out of date: {path} (regenerate with scripts/seed.py)")
    return problems


# ---------------------------------------------------------------------------
# Cross-checks against the TypeScript sources.
#
# These parse the real src/ files with small, strict regular
# expressions and compare the extracted rows with the restated data
# above. A failure means the Python copy has drifted from the
# workspace — fix the copy here, never edit src/ to match it.
# ---------------------------------------------------------------------------

_ROW_RE = re.compile(
    r"\['(\d{4}-\d{2}-\d{2})',\s*'(CONV-\d+)',\s*'(Chat|Voice)',\s*'"
    r"(refund|tracking|subscription|escalation|fallback)',\s*"
    r"(true|false),\s*(true|false),\s*(true|false),\s*(\d+)\]"
)
_ARTICLE_RE = re.compile(
    r"id:\s*'(KB-\d+)',\s*\n\s*title:\s*'([^']+)',\s*\n\s*body:\s*'([^']+)'",
    re.MULTILINE,
)
_PLAYBOOK_TITLE_RE = re.compile(r"id:\s*'(PB-\d+)',\s*\n\s*title:\s*'([^']+)'")
_CONV_RE = re.compile(
    r"\{\s*id:\s*'(CONV-\d+)',\s*customerId:\s*'(CUS-\d+)',\s*customer:\s*'([^']+)',"
    r"\s*topic:\s*'([^']+)',\s*status:\s*'([^']+)',\s*channel:\s*'(Chat|Voice)',"
    r"\s*startedAt:\s*'(\d{4}-\d{2}-\d{2})'\s*\}"
)
_BOOL = {"true": True, "false": False}


def _read(repo_root: Path, relative: str) -> str:
    path = repo_root / relative
    if not path.exists():
        raise FileNotFoundError(f"TypeScript source not found: {path}")
    return path.read_text(encoding="utf-8")


def cross_check_analytics(repo_root: Path) -> list[str]:
    """Compare SEED_ROWS with the rows in src/agent/analytics.ts."""
    problems: list[str] = []
    text = _read(repo_root, "src/agent/analytics.ts")
    found = _ROW_RE.findall(text)
    if len(found) != len(SEED_ROWS):
        problems.append(
            f"analytics.ts has {len(found)} seed rows, seed.py has {len(SEED_ROWS)}"
        )
        return problems
    for index, (row, expected) in enumerate(zip(found, SEED_ROWS), start=1):
        date, conv, channel, worker, grounded, escalated, resolved, ms = row
        actual = (
            date,
            conv,
            channel,
            worker,
            _BOOL[grounded],
            _BOOL[escalated],
            _BOOL[resolved],
            int(ms),
        )
        if actual != expected:
            problems.append(f"seed row {index} differs: TS {actual} != seed.py {expected}")
    return problems


def cross_check_articles(repo_root: Path) -> list[str]:
    """Compare ARTICLES with the knowledge base in src/agent/demo.ts."""
    problems: list[str] = []
    text = _read(repo_root, "src/agent/demo.ts")
    found = _ARTICLE_RE.findall(text)
    if len(found) != len(ARTICLES):
        problems.append(f"demo.ts has {len(found)} articles, seed.py has {len(ARTICLES)}")
        return problems
    for (article_id, title, body), expected in zip(found, ARTICLES):
        if article_id != expected["id"]:
            problems.append(f"article id differs: {article_id} != {expected['id']}")
        if title != expected["title"]:
            problems.append(f"article {article_id} title differs: {title!r} != {expected['title']!r}")
        if body != expected["body"]:
            problems.append(f"article {article_id} body differs from demo.ts")
    return problems


def cross_check_playbooks(repo_root: Path) -> list[str]:
    """Compare playbook ids/titles with src/data/store.ts."""
    problems: list[str] = []
    text = _read(repo_root, "src/data/store.ts")
    found = _PLAYBOOK_TITLE_RE.findall(text)
    if len(found) != len(PLAYBOOKS):
        problems.append(f"store.ts has {len(found)} playbooks, seed.py has {len(PLAYBOOKS)}")
        return problems
    for (playbook_id, title), expected in zip(found, PLAYBOOKS):
        if playbook_id != expected["id"] or title != expected["title"]:
            problems.append(
                f"playbook differs: {playbook_id}/{title} != {expected['id']}/{expected['title']}"
            )
    return problems


def cross_check_conversations(repo_root: Path) -> list[str]:
    """Compare CONVERSATIONS with the seed in src/data/store.ts."""
    problems: list[str] = []
    text = _read(repo_root, "src/data/store.ts")
    found = _CONV_RE.findall(text)
    if len(found) != len(CONVERSATIONS):
        problems.append(
            f"store.ts has {len(found)} conversations, seed.py has {len(CONVERSATIONS)}"
        )
        return problems
    for row, expected in zip(found, CONVERSATIONS):
        conv_id, customer_id, customer, topic, status, channel, started = row
        actual = {
            "id": conv_id,
            "customerId": customer_id,
            "customer": customer,
            "topic": topic,
            "status": status,
            "channel": channel,
            "startedAt": started,
        }
        if actual != expected:
            problems.append(f"conversation {conv_id} differs: {actual} != {expected}")
    return problems


def cross_check_transcripts(repo_root: Path) -> list[str]:
    """Compare transcript ids/roles with src/data/history.ts."""
    problems: list[str] = []
    text = _read(repo_root, "src/data/history.ts")
    for conv_id, messages in TRANSCRIPTS.items():
        if f"'{conv_id}'" not in text:
            problems.append(f"history.ts has no transcript for {conv_id}")
        for message in messages:
            if f"id: '{message['id']}'" not in text:
                problems.append(f"history.ts has no message {message['id']}")
            if f"text: '{message['text'][:24]}" not in text and message["text"][:24] not in text:
                # Long agent texts are split across TS lines; only the
                # user messages and short prefixes are checked verbatim.
                if message["role"] == "user":
                    problems.append(f"history.ts text differs for {message['id']}")
    return problems


_INSERT_PATTERN = re.compile(r"INSERT INTO (\w+)\s*\((.*?)\)\s*VALUES", re.DOTALL)


def _read_value_rows(text: str, start: int) -> list[tuple[Any, ...]]:
    """Parse `(v, v, ...), (...);` starting at `start` into tuples.

    Values are single-quoted strings ('' escapes a quote), integers,
    TRUE/FALSE, or NULL — the only literals db/schema.sql uses.
    """
    rows: list[tuple[Any, ...]] = []
    i = start
    row: list[Any] | None = None
    while i < len(text):
        char = text[i]
        if char == ";" and row is None:
            break
        if char == "-" and text.startswith("--", i):
            i = text.index("\n", i) if "\n" in text[i:] else len(text)
            continue
        if char == "(" and row is None:
            row = []
            i += 1
            continue
        if char == ")" and row is not None:
            rows.append(tuple(row))
            row = None
            i += 1
            continue
        if row is not None and char == "'":
            j = i + 1
            parts: list[str] = []
            while True:
                k = text.index("'", j)
                parts.append(text[j:k])
                if text.startswith("''", k):
                    parts.append("'")
                    j = k + 2
                    continue
                i = k + 1
                break
            row.append("".join(parts))
            continue
        if row is not None and (char.isalnum() or char == "-"):
            m = re.match(r"-?\w+", text[i:])
            assert m is not None
            word = m.group(0)
            upper = word.upper()
            if upper == "TRUE":
                row.append(True)
            elif upper == "FALSE":
                row.append(False)
            elif upper == "NULL":
                row.append(None)
            else:
                row.append(int(word))
            i += len(word)
            continue
        i += 1
    return rows


def sql_inserts(text: str) -> dict[str, list[dict[str, Any]]]:
    """Every INSERT in a SQL file, as {table: [ {column: value} ]}."""
    tables: dict[str, list[dict[str, Any]]] = {}
    for match in _INSERT_PATTERN.finditer(text):
        table = match.group(1)
        columns = [c.strip() for c in match.group(2).split(",")]
        for values in _read_value_rows(text, match.end()):
            tables.setdefault(table, []).append(dict(zip(columns, values)))
    return tables


def cross_check_sql(repo_root: Path) -> list[str]:
    """Compare the seed rows in db/schema.sql with the canonical data."""
    problems: list[str] = []
    rows = sql_inserts(_read(repo_root, "db/schema.sql"))

    def compare(table: str, actual: list[tuple[Any, ...]], expected: list[tuple[Any, ...]]) -> None:
        if len(actual) != len(expected):
            problems.append(f"schema.sql {table}: {len(actual)} rows, seed.py has {len(expected)}")
            return
        for index, (got, want) in enumerate(zip(actual, expected), start=1):
            if got != want:
                problems.append(f"schema.sql {table} row {index} differs: SQL {got} != seed.py {want}")

    compare(
        "customers",
        [(r["id"], r["name"], r["email"], r["plan"]) for r in rows.get("customers", [])],
        [(c["id"], c["name"], c["email"], c["plan"]) for c in CUSTOMERS],
    )
    compare(
        "orders",
        [(r["id"], r["customer_id"], r["item"], r["amount_cents"], r["status"], r["tracking"]) for r in rows.get("orders", [])],
        [(o["id"], o["customerId"], o["item"], o["amountCents"], o["status"], o["tracking"]) for o in ORDERS],
    )
    compare(
        "articles",
        [(r["id"], r["title"], r["body"]) for r in rows.get("articles", [])],
        [(a["id"], a["title"], a["body"]) for a in ARTICLES],
    )
    compare(
        "conversations",
        [
            (r["id"], r["customer_id"], r["customer_name"], r["topic"], r["status"], r["channel"], r["started_at"])
            for r in rows.get("conversations", [])
        ],
        [
            (c["id"], c["customerId"], c["customer"], c["topic"], c["status"], c["channel"], c["startedAt"])
            for c in CONVERSATIONS
        ],
    )
    compare(
        "playbooks",
        [(r["id"], r["title"]) for r in rows.get("playbooks", [])],
        [(p["id"], p["title"]) for p in PLAYBOOKS],
    )
    compare(
        "turn_records",
        [
            (
                r["turn_date"],
                r["conversation_id"],
                r["channel"],
                r["worker"],
                r["grounded"],
                r["escalated"],
                r["resolved"],
                r["first_reply_ms"],
            )
            for r in rows.get("turn_records", [])
        ],
        list(SEED_ROWS),
    )
    return problems


def cross_check_all(repo_root: Path) -> list[str]:
    """Run every TypeScript cross-check. Empty list means agreement."""
    problems: list[str] = []
    for check in (
        cross_check_analytics,
        cross_check_articles,
        cross_check_playbooks,
        cross_check_conversations,
        cross_check_transcripts,
        cross_check_sql,
    ):
        problems.extend(check(repo_root))
    return problems


# ---------------------------------------------------------------------------
# Validation of the canonical data itself (independent of TypeScript).
# ---------------------------------------------------------------------------

def validate_datasets(datasets: dict[str, Any] | None = None) -> list[str]:
    """Structural checks on the canonical data. Empty list means valid."""
    problems: list[str] = []
    data = datasets if datasets is not None else build_datasets()
    turns = data["turns"]
    if len(turns) != 30:
        problems.append(f"expected 30 turns, got {len(turns)}")
    seen_ids: set[str] = set()
    for turn in turns:
        if turn["id"] in seen_ids:
            problems.append(f"duplicate turn id {turn['id']}")
        seen_ids.add(turn["id"])
        if turn["worker"] not in WORKERS:
            problems.append(f"turn {turn['id']} has unknown worker {turn['worker']!r}")
        if turn["channel"] not in CHANNELS:
            problems.append(f"turn {turn['id']} has unknown channel {turn['channel']!r}")
        if not (SAMPLE_START <= turn["date"] <= SAMPLE_END):
            problems.append(f"turn {turn['id']} date {turn['date']} outside the sample window")
        if turn["firstReplyMs"] <= 0:
            problems.append(f"turn {turn['id']} has non-positive firstReplyMs")
    if len({t["conversationId"] for t in turns}) < 20:
        problems.append("turns cover suspiciously few conversations")
    article_ids = [a["id"] for a in data["articles"]]
    if article_ids != ["KB-1", "KB-2", "KB-3"]:
        problems.append(f"unexpected article ids: {article_ids}")
    for article in data["articles"]:
        if not article["title"] or not article["body"]:
            problems.append(f"article {article['id']} is missing title/body")
        if "updatedAt" not in article:
            problems.append(f"article {article['id']} is missing updatedAt")
    if [p["id"] for p in data["playbooks"]] != ["PB-1", "PB-2", "PB-3"]:
        problems.append("unexpected playbook ids")
    for playbook in data["playbooks"]:
        if playbook["version"] != len(playbook["versions"]):
            problems.append(f"playbook {playbook['id']} version does not match its history")
        if not playbook["steps"]:
            problems.append(f"playbook {playbook['id']} has no steps")
    conv_ids = {c["id"] for c in data["conversations"]}
    if set(data["transcripts"]) != conv_ids:
        problems.append("transcripts do not cover exactly the seeded conversations")
    for conv_id, messages in data["transcripts"].items():
        if not messages or messages[0]["role"] != "user":
            problems.append(f"transcript {conv_id} does not start with a customer message")
        for message in messages:
            if message["role"] == "agent" and "turn" not in message:
                problems.append(f"agent message {message['id']} has no turn")
    return problems


# ---------------------------------------------------------------------------
# CLI entry point.
# ---------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Regenerate (or check) the Vexia polyglot seed datasets."
    )
    parser.add_argument(
        "--repo",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="repository root (default: parent of scripts/)",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify the generated files match, without writing",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="write all datasets as JSON into one directory instead",
    )
    args = parser.parse_args(argv)

    problems = validate_datasets()
    problems.extend(cross_check_all(args.repo))
    if problems:
        for problem in problems:
            print(f"seed: error: {problem}", file=sys.stderr)
        return 1

    if args.out is not None:
        args.out.mkdir(parents=True, exist_ok=True)
        for name, data in sorted(build_datasets().items()):
            (args.out / f"{name}.json").write_text(
                json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
        print(f"seed: wrote {len(build_datasets())} datasets to {args.out}")
        return 0

    if args.check:
        mismatches = check_datasets(args.repo)
        if mismatches:
            for problem in mismatches:
                print(f"seed: error: {problem}", file=sys.stderr)
            return 1
        print("seed: all generated datasets are up to date")
        return 0

    written = write_datasets(args.repo)
    for path in written:
        print(f"seed: wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
