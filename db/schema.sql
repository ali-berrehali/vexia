-- Vexia — PostgreSQL schema (Phase 5, polyglot step).
--
-- The relational twin of the TypeScript workspace's in-memory demo
-- store (src/data/store.ts + src/agent/analytics.ts). Every table
-- mirrors a type in src/agent/types.ts or a setting in
-- src/agent/settings.ts, and the seed data at the bottom is the
-- exact demo dataset: the 3 customers, 3 orders, 3 knowledge
-- articles, 3 conversations with their recorded transcripts and
-- traces, 3 playbooks with versions, and the 30-turn analytics
-- sample (27 Nov – 3 Dec 2026).
--
-- Analytics are views, not stored numbers: containment 80%,
-- resolution 90%, handoff 20%, grounded 90%, median first reply
-- 1,200 ms are all computed from turn_records, so the database can
-- never disagree with the web analytics page about the same rows.
--
-- Load it into a DEDICATED, throwaway database:
--
--   createdb vexia
--   psql -v ON_ERROR_STOP=1 -d vexia -f db/schema.sql
--   psql -d vexia -c 'SELECT * FROM vexia.analytics_summary;'
--
-- WARNING — this script DROPS TABLES. Everything it creates lives in
-- its own PostgreSQL schema named "vexia" (search_path is set to it
-- for this transaction only), and every DROP ... CASCADE below runs
-- inside that schema: re-running the script rebuilds the demo data
-- instead of failing on duplicate keys. Tables with the same generic
-- names in other schemas (say public.orders, public.customers) are
-- not touched — but any existing "vexia" schema's tables of these
-- names ARE dropped, along with everything that depends on them. Never
-- point it at a database whose "vexia" schema holds real data.
--
-- SPDX-License-Identifier: MIT
-- Copyright (c) 2026 Ali Berrehail

BEGIN;

-- Every object goes into the "vexia" schema; SET LOCAL ends at COMMIT.
CREATE SCHEMA IF NOT EXISTS vexia;
SET LOCAL search_path TO vexia;

-- ---------------------------------------------------------------------------
-- Clean slate (Vexia tables in the vexia schema only).
-- ---------------------------------------------------------------------------

DROP TABLE IF EXISTS trace_steps CASCADE;
DROP TABLE IF EXISTS messages CASCADE;
DROP TABLE IF EXISTS turn_records CASCADE;
DROP TABLE IF EXISTS experiment_results CASCADE;
DROP TABLE IF EXISTS experiments CASCADE;
DROP TABLE IF EXISTS playbook_version_steps CASCADE;
DROP TABLE IF EXISTS playbook_versions CASCADE;
DROP TABLE IF EXISTS playbooks CASCADE;
DROP TABLE IF EXISTS articles CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS conversations CASCADE;
DROP TABLE IF EXISTS settings CASCADE;
DROP TABLE IF EXISTS workspaces CASCADE;

DROP VIEW IF EXISTS analytics_per_day;
DROP VIEW IF EXISTS analytics_per_worker;
DROP VIEW IF EXISTS analytics_summary;

-- ---------------------------------------------------------------------------
-- Workspaces and settings.
-- ---------------------------------------------------------------------------

-- A workspace is one Vexia demo installation. The seed has exactly
-- one: the demo workspace the web app ships with.
CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    -- Display name, e.g. 'Vexia demo workspace'.
    name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Workspace settings (src/agent/settings.ts). One row per
-- workspace; the values are validated the same way the TypeScript
-- validateSettings() validates them:
--   - refund_approval_limit_cents: refunds at or below this amount
--     (cents) skip the approval gate. 0 = every refund needs
--     approval. Capped at 100,000 ($1,000).
--   - require_approval_for_cancellation: when false, the agent
--     cancels a subscription without the approval gate.
--   - escalate_on_ungrounded: when true, a question with no
--     grounding is handed to a human instead of ending with a
--     refusal.
-- The model API key is NEVER stored here — it only comes from the
-- environment (see src/agent/model.ts).
CREATE TABLE settings (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
    workspace_name TEXT NOT NULL CHECK (char_length(btrim(workspace_name)) <= 80),
    model_provider TEXT NOT NULL CHECK (model_provider IN ('local', 'remote')),
    model_base_url TEXT NOT NULL,
    model_name TEXT NOT NULL CHECK (char_length(btrim(model_name)) > 0),
    refund_approval_limit_cents INTEGER NOT NULL
        CHECK (refund_approval_limit_cents >= 0 AND refund_approval_limit_cents <= 100000),
    require_approval_for_cancellation BOOLEAN NOT NULL,
    escalate_on_ungrounded BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Customers, orders, articles.
-- ---------------------------------------------------------------------------

-- Demo customers (src/agent/demo.ts). Plans are free text in the
-- demo data: Growth, Starter, Scale.
CREATE TABLE customers (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    plan TEXT NOT NULL
);

-- Demo orders (src/agent/demo.ts). amount_cents is the order total
-- in cents; status is one of shipped / processing / delivered /
-- refunded. An order already marked refunded cannot be refunded
-- again — the refund worker enforces that, and the seeded ORD-1044
-- is the example of it.
CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
    item TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    status TEXT NOT NULL
        CHECK (status IN ('shipped', 'processing', 'delivered', 'refunded')),
    tracking TEXT NOT NULL
);

-- Knowledge-base articles (src/agent/demo.ts). The agent may only
-- cite records from this table (or an order / customer record);
-- anything outside it is ungrounded and must be refused.
-- updated_at is the last revision date; the ranking libraries use
-- it for their recency term.
CREATE TABLE articles (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at DATE NOT NULL
);

-- ---------------------------------------------------------------------------
-- Conversations, messages, traces.
-- ---------------------------------------------------------------------------

-- Seeded conversations (src/data/store.ts). Status is the recorded
-- outcome: 'Resolved by agent' or 'Handed off'.
CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL,
    topic TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('Resolved by agent', 'Handed off')),
    channel TEXT NOT NULL CHECK (channel IN ('Chat', 'Voice')),
    started_at DATE NOT NULL
);

-- Messages of the recorded transcripts (src/data/history.ts).
-- role is 'user' or 'agent'. Agent messages carry the turn's
-- denormalised facts so the transcript is readable without joining
-- traces: whether the answer was grounded, which worker handled it,
-- whether it escalated, and the reply text itself. The full turn
-- (citations, tools, explanation, generative block, pending
-- action) lives in the application layer; the database records the
-- facts the history page and the replay need.
CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'agent')),
    text TEXT NOT NULL,
    -- Present on agent messages only; NULL on customer messages.
    grounded BOOLEAN,
    worker TEXT CHECK (worker IS NULL OR worker IN
        ('refund', 'tracking', 'subscription', 'escalation', 'fallback')),
    escalated BOOLEAN,
    -- The reply text again, for agent messages, so the turn's answer
    -- is queryable without parsing the transcript.
    answer TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (role = 'user' OR (grounded IS NOT NULL AND worker IS NOT NULL AND escalated IS NOT NULL))
);

-- Trace steps of the recorded agent turns (src/data/history.ts).
-- One row per step, in order (step_order starts at 1 per message):
-- intent, supervisor, retrieve, tool, guardrail, answer, handoff.
-- A guardrail step records a decision that blocked an action (for
-- example, the second refund of already-refunded ORD-1044).
CREATE TABLE trace_steps (
    id SERIAL PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL CHECK (step_order >= 1),
    kind TEXT NOT NULL CHECK (kind IN
        ('intent', 'supervisor', 'retrieve', 'tool', 'guardrail', 'answer', 'handoff')),
    label TEXT NOT NULL,
    detail TEXT NOT NULL,
    UNIQUE (message_id, step_order)
);

-- ---------------------------------------------------------------------------
-- Playbooks and versions.
-- ---------------------------------------------------------------------------

-- Playbooks (src/data/store.ts). status is 'draft' or 'live'.
-- version is the current version number; every save creates a new
-- row in playbook_versions, so no edit is ever lost.
CREATE TABLE playbooks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'live')),
    version INTEGER NOT NULL CHECK (version >= 1),
    updated_at TIMESTAMPTZ NOT NULL
);

-- One row per saved version of a playbook. change_summary is the
-- plain-language summary of what changed (see
-- describePlaybookChange in src/data/playbooks.ts); the first
-- version always says 'Initial version.'.
CREATE TABLE playbook_versions (
    id SERIAL PRIMARY KEY,
    playbook_id TEXT NOT NULL REFERENCES playbooks (id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version >= 1),
    title TEXT NOT NULL,
    change_summary TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    UNIQUE (playbook_id, version)
);

-- The steps of one playbook version, in order. Stored apart from
-- the version row so a step can be added, removed, or reworded
-- without rewriting the version's history.
CREATE TABLE playbook_version_steps (
    id SERIAL PRIMARY KEY,
    playbook_version_id INTEGER NOT NULL REFERENCES playbook_versions (id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL CHECK (step_order >= 1),
    step TEXT NOT NULL,
    UNIQUE (playbook_version_id, step_order)
);

-- ---------------------------------------------------------------------------
-- Experiments.
-- ---------------------------------------------------------------------------

-- A/B experiments (src/agent/experiments.ts). Two versions of one
-- playbook run against the same sample of customer messages, and
-- the results are compared side by side. The verdict rules are
-- enforced by the application, not the database, but they are
-- recorded here so a reader can see them:
--   - a winner needs a containment gap of at least 10 points AND at
--     least 20 samples per variant; anything smaller is noise.
--   - verdict is 'a', 'b', or 'none' (NULL while the experiment is
--     still running).
CREATE TABLE experiments (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    playbook_id TEXT NOT NULL REFERENCES playbooks (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    -- Version keys, e.g. 'pb-1-v1' and 'pb-1-v2'.
    variant_a_key TEXT NOT NULL,
    variant_b_key TEXT NOT NULL,
    samples INTEGER NOT NULL CHECK (samples >= 0),
    min_samples_for_verdict INTEGER NOT NULL DEFAULT 20 CHECK (min_samples_for_verdict >= 1),
    -- Minimum containment gap (as a rate, 0.10 = 10 points).
    min_gap_for_verdict NUMERIC(5, 4) NOT NULL DEFAULT 0.1000
        CHECK (min_gap_for_verdict >= 0 AND min_gap_for_verdict <= 1),
    status TEXT NOT NULL CHECK (status IN ('running', 'finished')) DEFAULT 'running',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The outcome of one experiment variant: how many of the fixed
-- sample it contained and resolved. The verdict itself lives on
-- the experiment row's companion view (see below); this table holds
-- only the measured numbers, never an asserted winner.
CREATE TABLE experiment_results (
    id SERIAL PRIMARY KEY,
    experiment_id TEXT NOT NULL REFERENCES experiments (id) ON DELETE CASCADE,
    variant TEXT NOT NULL CHECK (variant IN ('a', 'b')),
    samples INTEGER NOT NULL CHECK (samples >= 0),
    contained INTEGER NOT NULL CHECK (contained >= 0),
    resolved INTEGER NOT NULL CHECK (resolved >= 0),
    CHECK (contained <= samples AND resolved <= samples),
    UNIQUE (experiment_id, variant)
);

-- ---------------------------------------------------------------------------
-- Turn records: the analytics sample.
-- ---------------------------------------------------------------------------

-- One row per agent turn in the analytics sample
-- (src/agent/analytics.ts, SEED_TURN_RECORDS): 30 turns, 27 Nov –
-- 3 Dec 2026. The columns are exactly the TurnRecord fields, so
-- the views below can compute the same summary the TypeScript
-- computeAnalytics() computes.
CREATE TABLE turn_records (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL,
    turn_date DATE NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('Chat', 'Voice')),
    worker TEXT NOT NULL CHECK (worker IN
        ('refund', 'tracking', 'subscription', 'escalation', 'fallback')),
    grounded BOOLEAN NOT NULL,
    escalated BOOLEAN NOT NULL,
    resolved BOOLEAN NOT NULL,
    first_reply_ms INTEGER NOT NULL CHECK (first_reply_ms > 0)
);

CREATE INDEX turn_records_date_idx ON turn_records (turn_date);
CREATE INDEX turn_records_worker_idx ON turn_records (worker);
CREATE INDEX turn_records_conversation_idx ON turn_records (conversation_id);

-- ---------------------------------------------------------------------------
-- Views: analytics, computed from turn_records.
-- ---------------------------------------------------------------------------

-- Headline summary. Definitions (src/agent/analytics.ts):
--   containment = resolved AND NOT escalated / all turns
--   resolution  = resolved / all turns
--   handoff     = escalated / all turns
--   grounded    = grounded / all turns
--   median first reply = percentile_cont(0.5) over first_reply_ms
-- For the seed the view returns: 30 turns, 6 escalated, 0.80,
-- 0.90, 0.20, 0.90, 1200.
CREATE VIEW analytics_summary AS
SELECT
    count(*)::INTEGER AS total,
    count(*) FILTER (WHERE escalated)::INTEGER AS escalated,
    round(
        (count(*) FILTER (WHERE resolved AND NOT escalated))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS containment_rate,
    round(
        (count(*) FILTER (WHERE resolved))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS resolution_rate,
    round(
        (count(*) FILTER (WHERE escalated))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS handoff_rate,
    round(
        (count(*) FILTER (WHERE grounded))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS grounded_rate,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY first_reply_ms)::NUMERIC AS median_first_reply_ms
FROM turn_records;

-- Per-worker breakdown, in the order the analytics page lists the
-- workers: refund, tracking, subscription, escalation, fallback.
CREATE VIEW analytics_per_worker AS
SELECT
    worker,
    count(*)::INTEGER AS turns,
    round(
        (count(*) FILTER (WHERE resolved AND NOT escalated))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS containment_rate,
    round(
        (count(*) FILTER (WHERE resolved))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS resolution_rate,
    round(
        (count(*) FILTER (WHERE grounded))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS grounded_rate,
    count(*) FILTER (WHERE escalated)::INTEGER AS escalated
FROM turn_records
GROUP BY worker
ORDER BY CASE worker
    WHEN 'refund' THEN 1
    WHEN 'tracking' THEN 2
    WHEN 'subscription' THEN 3
    WHEN 'escalation' THEN 4
    WHEN 'fallback' THEN 5
END;

-- Per-day breakdown: one row per day in the sample, in date order.
CREATE VIEW analytics_per_day AS
SELECT
    turn_date AS date,
    count(*)::INTEGER AS turns,
    round(
        (count(*) FILTER (WHERE resolved AND NOT escalated))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS containment_rate,
    round(
        (count(*) FILTER (WHERE resolved))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS resolution_rate,
    round(
        (count(*) FILTER (WHERE grounded))::NUMERIC
        / NULLIF(count(*), 0), 4
    ) AS grounded_rate
FROM turn_records
GROUP BY turn_date
ORDER BY turn_date;

-- Experiment verdicts, computed from the measured results with the
-- honesty rules: a winner needs a containment gap of at least
-- min_gap_for_verdict AND at least min_samples_for_verdict samples
-- per variant; anything smaller is 'none'.
CREATE VIEW experiment_verdicts AS
SELECT
    e.id AS experiment_id,
    e.name,
    a.contained::NUMERIC / NULLIF(a.samples, 0) AS containment_a,
    b.contained::NUMERIC / NULLIF(b.samples, 0) AS containment_b,
    (b.contained::NUMERIC / NULLIF(b.samples, 0))
        - (a.contained::NUMERIC / NULLIF(a.samples, 0)) AS containment_gap,
    CASE
        WHEN a.samples < e.min_samples_for_verdict OR b.samples < e.min_samples_for_verdict THEN 'none'
        WHEN (b.contained::NUMERIC / NULLIF(b.samples, 0))
             - (a.contained::NUMERIC / NULLIF(a.samples, 0)) >= e.min_gap_for_verdict THEN 'b'
        WHEN (a.contained::NUMERIC / NULLIF(a.samples, 0))
             - (b.contained::NUMERIC / NULLIF(b.samples, 0)) >= e.min_gap_for_verdict THEN 'a'
        ELSE 'none'
    END AS verdict
FROM experiments e
LEFT JOIN experiment_results a
    ON a.experiment_id = e.id AND a.variant = 'a'
LEFT JOIN experiment_results b
    ON b.experiment_id = e.id AND b.variant = 'b';

-- ---------------------------------------------------------------------------
-- Seed data: the demo workspace.
-- ---------------------------------------------------------------------------

INSERT INTO workspaces (id, name) VALUES
    ('ws-demo', 'Vexia demo workspace');

-- Settings defaults (src/agent/settings.ts, DEFAULT_SETTINGS).
INSERT INTO settings (
    workspace_id, workspace_name, model_provider, model_base_url,
    model_name, refund_approval_limit_cents,
    require_approval_for_cancellation, escalate_on_ungrounded
) VALUES (
    'ws-demo', 'Vexia demo workspace', 'local', 'http://localhost:8787',
    'vexia-remote-1', 0, TRUE, FALSE
);

INSERT INTO customers (id, workspace_id, name, email, plan) VALUES
    ('CUS-101', 'ws-demo', 'Maya Chen', 'maya.chen@example.com', 'Growth'),
    ('CUS-102', 'ws-demo', 'Jonas Weber', 'jonas.weber@example.com', 'Starter'),
    ('CUS-103', 'ws-demo', 'Priya Nair', 'priya.nair@example.com', 'Scale');

INSERT INTO orders (id, workspace_id, customer_id, item, amount_cents, status, tracking) VALUES
    ('ORD-1042', 'ws-demo', 'CUS-101', 'Aurora Headphones', 12900, 'shipped', 'TRK-884120'),
    ('ORD-1043', 'ws-demo', 'CUS-102', 'Nimbus Keyboard', 8900, 'delivered', 'TRK-884121'),
    ('ORD-1044', 'ws-demo', 'CUS-103', 'Aurora Headphones', 12900, 'refunded', 'TRK-884122');

INSERT INTO articles (id, workspace_id, title, body, updated_at) VALUES
    ('KB-1', 'ws-demo', 'Refund policy',
     'Orders can be refunded within 30 days of delivery. Refunds are issued to the original payment method and take 3–5 business days. Orders already marked refunded cannot be refunded again.',
     '2026-11-28'),
    ('KB-2', 'ws-demo', 'Order tracking',
     'Every shipped order has a tracking number. Tracking updates appear within 24 hours of the parcel leaving the warehouse. Delivered orders show the delivery date and the name of the person who signed for the parcel.',
     '2026-12-02'),
    ('KB-3', 'ws-demo', 'Cancelling a subscription',
     'A subscription can be cancelled at any time from Settings → Billing. Cancellation takes effect at the end of the current billing period; no partial-period refunds are issued.',
     '2026-12-01');

INSERT INTO conversations (id, workspace_id, customer_id, customer_name, topic, status, channel, started_at) VALUES
    ('CONV-301', 'ws-demo', 'CUS-101', 'Maya Chen', 'Order ORD-1042 tracking', 'Resolved by agent', 'Chat', '2026-12-02'),
    ('CONV-302', 'ws-demo', 'CUS-102', 'Jonas Weber', 'Refund for ORD-1044', 'Handed off', 'Chat', '2026-12-03'),
    ('CONV-303', 'ws-demo', 'CUS-103', 'Priya Nair', 'Cancel subscription', 'Resolved by agent', 'Voice', '2026-12-01');

-- Recorded transcripts (src/data/history.ts). Agent messages carry
-- the turn facts; the trace steps below carry the reasoning.
INSERT INTO messages (id, conversation_id, role, text, grounded, worker, escalated, answer) VALUES
    ('CONV-301-u1', 'CONV-301', 'user', 'Where is my order ORD-1042?', NULL, NULL, NULL, NULL),
    ('CONV-301-a1', 'CONV-301', 'agent',
     'Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.',
     TRUE, 'tracking', FALSE,
     'Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.'),
    ('CONV-302-u1', 'CONV-302', 'user', 'I want a refund for ORD-1044', NULL, NULL, NULL, NULL),
    ('CONV-302-a1', 'CONV-302', 'agent',
     'Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?',
     TRUE, 'refund', FALSE,
     'Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?'),
    ('CONV-302-u2', 'CONV-302', 'user', 'Yes, connect me to a human', NULL, NULL, NULL, NULL),
    ('CONV-302-a2', 'CONV-302', 'agent',
     'Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.',
     TRUE, 'escalation', TRUE,
     'Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.'),
    ('CONV-303-u1', 'CONV-303', 'user', 'Please cancel my subscription, I am Priya Nair', NULL, NULL, NULL, NULL),
    ('CONV-303-a1', 'CONV-303', 'agent',
     'Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.',
     TRUE, 'subscription', FALSE,
     'Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.');

-- Trace steps for the recorded agent turns (src/data/history.ts).
INSERT INTO trace_steps (message_id, step_order, kind, label, detail) VALUES
    ('CONV-301-a1', 1, 'intent', 'Understand intent', 'Classified the message: "Where is my order ORD-1042?"'),
    ('CONV-301-a1', 2, 'supervisor', 'Supervisor: Order tracking worker', 'Delegated to the Order tracking worker. Restricted tools: lookupOrder.'),
    ('CONV-301-a1', 3, 'retrieve', 'Retrieve tracking article', 'Fetched KB-2 Order tracking from the knowledge base.'),
    ('CONV-301-a1', 4, 'tool', 'lookupOrder', 'Called lookupOrder with orderId=ORD-1042.'),
    ('CONV-301-a1', 5, 'answer', 'Draft answer', 'Composed the status from the order record and KB-2.'),
    ('CONV-302-a1', 1, 'intent', 'Understand intent', 'Classified the message: "I want a refund for ORD-1044"'),
    ('CONV-302-a1', 2, 'supervisor', 'Supervisor: Refund worker', 'Delegated to the Refund worker. Restricted tools: lookupOrder, getPolicy.'),
    ('CONV-302-a1', 3, 'retrieve', 'Retrieve policy', 'Fetched KB-1 Refund policy from the knowledge base.'),
    ('CONV-302-a1', 4, 'tool', 'lookupOrder', 'Called lookupOrder with orderId=ORD-1044.'),
    ('CONV-302-a1', 5, 'guardrail', 'Guardrail: already refunded', 'The order is already refunded; a second refund is not allowed.'),
    ('CONV-302-a2', 1, 'intent', 'Understand intent', 'Classified the message: "Yes, connect me to a human"'),
    ('CONV-302-a2', 2, 'supervisor', 'Supervisor: Escalation worker', 'Delegated to the Escalation worker. Restricted tools: escalate.'),
    ('CONV-302-a2', 3, 'handoff', 'Escalate to human', 'Customer asked for a human. Handing off with the full trace attached.'),
    ('CONV-303-a1', 1, 'intent', 'Understand intent', 'Classified the message: "Please cancel my subscription, I am Priya Nair"'),
    ('CONV-303-a1', 2, 'supervisor', 'Supervisor: Subscription worker', 'Delegated to the Subscription worker. Restricted tools: lookupCustomer, getPolicy.'),
    ('CONV-303-a1', 3, 'retrieve', 'Retrieve policy', 'Fetched KB-3 Cancelling a subscription from the knowledge base.'),
    ('CONV-303-a1', 4, 'tool', 'lookupCustomer', 'Called lookupCustomer with customerId=CUS-103.'),
    ('CONV-303-a1', 5, 'answer', 'Draft answer', 'Composed the cancellation answer from KB-3 and the customer record.');

-- Playbooks (src/data/store.ts, SEED_PLAYBOOKS).
INSERT INTO playbooks (id, workspace_id, title, status, version, updated_at) VALUES
    ('PB-1', 'ws-demo', 'Refund within 30 days', 'live', 1, '2026-12-03T10:00:00Z'),
    ('PB-2', 'ws-demo', 'Order tracking', 'live', 1, '2026-12-03T10:00:00Z'),
    ('PB-3', 'ws-demo', 'Cancel a subscription', 'live', 1, '2026-12-03T10:00:00Z');

INSERT INTO playbook_versions (id, playbook_id, version, title, change_summary, updated_at) VALUES
    (1, 'PB-1', 1, 'Refund within 30 days', 'Initial version.', '2026-12-03T10:00:00Z'),
    (2, 'PB-2', 1, 'Order tracking', 'Initial version.', '2026-12-03T10:00:00Z'),
    (3, 'PB-3', 1, 'Cancel a subscription', 'Initial version.', '2026-12-03T10:00:00Z');

INSERT INTO playbook_version_steps (playbook_version_id, step_order, step) VALUES
    (1, 1, 'Look up the order by its order number.'),
    (1, 2, 'If the order is already refunded, refuse a second refund and offer a handoff to a human.'),
    (1, 3, 'Otherwise confirm the amount and the 3–5 business day window, then ask the customer before issuing the refund.'),
    (2, 1, 'Ask for the order number when it is missing.'),
    (2, 2, 'Report the status and tracking number from the order record only.'),
    (2, 3, 'Never guess a delivery date.'),
    (3, 1, 'Confirm the customer and plan first.'),
    (3, 2, 'Cancellation takes effect at the end of the billing period; say so plainly.'),
    (3, 3, 'No partial-period refund is issued.');

-- One experiment definition (src/agent/experiments.ts): the refund
-- playbook v1 against v2 on the fixed 20-message sample. No results
-- are seeded — the simulation decides them, and the verdict view
-- reports 'none' until both variants have run.
INSERT INTO experiments (
    id, workspace_id, playbook_id, name,
    variant_a_key, variant_b_key, samples,
    min_samples_for_verdict, min_gap_for_verdict, status
) VALUES (
    'EXP-1', 'ws-demo', 'PB-1', 'Refund playbook v1 vs v2',
    'pb-1-v1', 'pb-1-v2', 20, 20, 0.1000, 'running'
);

-- The 30-turn analytics sample (src/agent/analytics.ts, SEED_ROWS):
-- [date, conversation, channel, worker, grounded, escalated,
--  resolved, first_reply_ms]. Counts: refund 8, tracking 10,
--  subscription 6, escalation 3, fallback 3; escalated 6 (20%);
--  resolved 27 (90%); contained 24 (80%); grounded 27 (90%);
--  median first reply 1,200 ms.
INSERT INTO turn_records (
    id, workspace_id, conversation_id, turn_date, channel, worker,
    grounded, escalated, resolved, first_reply_ms
) VALUES
    ('turn-1', 'ws-demo', 'CONV-271', '2026-11-27', 'Chat', 'tracking', TRUE, FALSE, TRUE, 900),
    ('turn-2', 'ws-demo', 'CONV-272', '2026-11-27', 'Chat', 'refund', TRUE, FALSE, TRUE, 1100),
    ('turn-3', 'ws-demo', 'CONV-273', '2026-11-27', 'Voice', 'tracking', TRUE, FALSE, TRUE, 1350),
    ('turn-4', 'ws-demo', 'CONV-274', '2026-11-27', 'Chat', 'subscription', TRUE, FALSE, TRUE, 800),
    ('turn-5', 'ws-demo', 'CONV-275', '2026-11-28', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1000),
    ('turn-6', 'ws-demo', 'CONV-276', '2026-11-28', 'Chat', 'refund', TRUE, TRUE, TRUE, 2100),
    ('turn-7', 'ws-demo', 'CONV-277', '2026-11-28', 'Voice', 'fallback', FALSE, FALSE, TRUE, 750),
    ('turn-8', 'ws-demo', 'CONV-278', '2026-11-28', 'Chat', 'subscription', TRUE, FALSE, TRUE, 1450),
    ('turn-9', 'ws-demo', 'CONV-279', '2026-11-29', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1150),
    ('turn-10', 'ws-demo', 'CONV-280', '2026-11-29', 'Chat', 'refund', TRUE, FALSE, TRUE, 1300),
    ('turn-11', 'ws-demo', 'CONV-281', '2026-11-29', 'Voice', 'tracking', TRUE, FALSE, TRUE, 1750),
    ('turn-12', 'ws-demo', 'CONV-282', '2026-11-29', 'Chat', 'escalation', TRUE, TRUE, TRUE, 2500),
    ('turn-13', 'ws-demo', 'CONV-283', '2026-11-30', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1050),
    ('turn-14', 'ws-demo', 'CONV-284', '2026-11-30', 'Chat', 'subscription', TRUE, FALSE, TRUE, 950),
    ('turn-15', 'ws-demo', 'CONV-285', '2026-11-30', 'Voice', 'refund', TRUE, FALSE, TRUE, 1600),
    ('turn-16', 'ws-demo', 'CONV-286', '2026-11-30', 'Chat', 'fallback', FALSE, TRUE, FALSE, 3200),
    ('turn-17', 'ws-demo', 'CONV-303', '2026-12-01', 'Voice', 'subscription', TRUE, FALSE, TRUE, 1250),
    ('turn-18', 'ws-demo', 'CONV-287', '2026-12-01', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1080),
    ('turn-19', 'ws-demo', 'CONV-288', '2026-12-01', 'Chat', 'refund', TRUE, FALSE, TRUE, 1120),
    ('turn-20', 'ws-demo', 'CONV-289', '2026-12-01', 'Voice', 'escalation', TRUE, TRUE, FALSE, 2800),
    ('turn-21', 'ws-demo', 'CONV-290', '2026-12-01', 'Chat', 'tracking', TRUE, FALSE, TRUE, 980),
    ('turn-22', 'ws-demo', 'CONV-301', '2026-12-02', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1150),
    ('turn-23', 'ws-demo', 'CONV-291', '2026-12-02', 'Chat', 'subscription', TRUE, FALSE, TRUE, 850),
    ('turn-24', 'ws-demo', 'CONV-292', '2026-12-02', 'Voice', 'refund', TRUE, FALSE, TRUE, 1900),
    ('turn-25', 'ws-demo', 'CONV-293', '2026-12-02', 'Chat', 'fallback', FALSE, FALSE, TRUE, 700),
    ('turn-26', 'ws-demo', 'CONV-302', '2026-12-03', 'Chat', 'refund', TRUE, TRUE, FALSE, 1400),
    ('turn-27', 'ws-demo', 'CONV-294', '2026-12-03', 'Chat', 'tracking', TRUE, FALSE, TRUE, 1140),
    ('turn-28', 'ws-demo', 'CONV-295', '2026-12-03', 'Voice', 'subscription', TRUE, FALSE, TRUE, 1500),
    ('turn-29', 'ws-demo', 'CONV-296', '2026-12-03', 'Chat', 'escalation', TRUE, TRUE, TRUE, 2300),
    ('turn-30', 'ws-demo', 'CONV-297', '2026-12-03', 'Chat', 'refund', TRUE, FALSE, TRUE, 1280);

COMMIT;

-- Verification queries (run after loading):
--   SELECT * FROM vexia.analytics_summary;
--     -> 30 | 6 | 0.8000 | 0.9000 | 0.2000 | 0.9000 | 1200
--   SELECT * FROM vexia.analytics_per_worker;
--     -> refund 8, tracking 10, subscription 6, escalation 3, fallback 3
--   SELECT * FROM vexia.analytics_per_day;
--     -> 7 days: 4, 4, 4, 4, 5, 4, 5 turns
--   SELECT count(*) FROM vexia.messages;    -> 8
--   SELECT count(*) FROM vexia.trace_steps; -> 18
