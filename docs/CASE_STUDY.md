# Case Study — Vexia: a scripted customer-support agent workspace, end to end

> How a demo agent workspace was designed and built from scratch in
> five phases — discovery, architecture, shipping, and the measured
> outcomes of the quality loop. The built-in agent is a scripted
> keyword router over demo data, not a language model; a real model
> can be plugged in through the `POST /turn` contract.

## The problem

Customer support is the first place software agents are expected to
do real work, not just answer questions: look up an order, issue a
refund, cancel a subscription — and know when to hand off to a human.
The hard part for a team adopting one is trust: seeing why an answer
was given, stopping a refund before it happens, and measuring whether
the agent actually helps. Vexia is a demo of the workspace around such
an agent — trace, citations, approval gate, handoff, analytics, and
experiments — with a deterministic scripted engine standing in for the
model, so every behaviour is reproducible and every number is computed
rather than asserted.

## Discovery

Two reference architectures were studied for **concepts only**
(see `docs/RESEARCH.md` — no code was copied):

- **Decagon's AI Agent Engine** (enterprise customer-support agents):
  one "brain" per enterprise loaded with knowledge, actions, and
  workflows; **Agent Operating Procedures (AOPs)** written in plain
  English and compiled into executable agent logic; tool calling with
  per-case guardrails on sensitive actions; configurable human handoff;
  Agent Assist as a co-pilot for human agents; a quality loop of
  simulated-conversation QA, live A/B experiments, continuous
  monitoring, and containment/resolution analytics; grounded
  retrieval-augmented answers with source citations.
- **LangGraph's multi-agent patterns**: the agent loop as a state
  machine (reason → tool → reason); a supervisor–worker pattern with
  restricted tools per worker; human-in-the-loop approval gates
  before irreversible actions; checkpointed state.

The design decisions that followed from that research:

1. **The agent is a brain + procedures + tools + guardrails, not a
   chatbot.** The product is the workspace where procedures live, are
   tested, and are measured.
2. **Procedures in plain language are a product feature.** Playbooks
   are written, versioned, and dry-run in a simulator. In this demo
   they are a documentation and simulation surface only: the scripted
   engine does not read them, so they do not change any answer, and
   edits are not persisted across a reload. An engine that compiles
   playbooks into behaviour is the intended next step, not something
   Vexia ships.
3. **Traceability is the product.** Every answer shows its reasoning
   steps, the tools it used, its sources, and "Why this answer".
4. **Approval gates before mutating actions.** A refund above the
   threshold pauses the conversation until a human approves, edits,
   or rejects it — and resumes from the exact spot.
5. **The quality loop is the measurable outcome.** Containment,
   resolution, handoff, and grounded-answer rates are computed from
   the same rows the Analytics page summarises, and A/B experiments
   only declare a winner on a real gap.

## What was built

Five phases, each verified before the next started (see
`docs/PLAN.md`):

| Phase | What landed |
| --- | --- |
| 1 — Research, plan, tokens, scaffold | Design tokens, the text wordmark in Press Start 2P, Vite + React + TypeScript + Tailwind scaffold, agent workspace slice with a deterministic demo engine (grounded answers, citations, refusal, trace, handoff). |
| 2 — Design system, data layer, playbooks | Component library (Button, Input, Badge, Table, Modal, Toast, Tabs, Card; an unused Progress bar was later removed), typed data-provider interface, Playbooks with create/edit/version and a dry-run simulator, Vitest + Testing Library, axe baseline. |
| 3 — Voice, generative UI, supervisor + workers, approval | Web Speech voice input/output with a graceful fallback, generative UI (an order card with a Refund action rendered inline), supervisor + specialised workers with restricted tools, human approval gate with pause/resume, checkpointed state across reloads, pluggable model layer (local demo engine by default, remote engine behind an env key that is never committed). |
| 4 — Analytics, conversations, experiments, settings | Analytics computed from the demo sample, conversation history with trace replay, Agent Assist co-pilot, deterministic A/B experiments, settings wired into the workers (refund auto-approval limit, escalation rules). |
| 5 — Polyglot, E2E, audit, publish | Seven languages besides TypeScript, including C and Zig — all genuinely used (Rust CLI, Go API, C++ ranking, Python seeding/evaluation, SQL schema verified against live PostgreSQL, C guardrail evaluator, Zig trace inspector). Playwright E2E 40/40, Lighthouse 100 (latest run), real-browser WCAG audit 0 violations, case study, publish. |

The agent's knowledge is three real articles — Refund policy,
Order tracking, Cancelling a subscription — and three playbooks
built on them. The demo engine answers only from those sources:
when a question has no grounding, it says so honestly and offers a
human handoff instead of inventing an answer.

## Measured outcomes

Every number below is computed from the same 30-turn demo sample
(27 Nov – 3 Dec 2026) that the Analytics page summarises — nothing
is a hard-coded percentage. The sample is 30 agent turns: refund 8,
tracking 10, subscription 6, escalation 3, fallback 3.

| Metric | Result | Definition |
| --- | --- | --- |
| Containment | **80%** (24 / 30) | Resolved by the agent without a human. |
| Resolution | **90%** (27 / 30) | Ended resolved, by the agent or by a human after handoff. |
| Handoff rate | **20%** (6 / 30) | Escalated to a human. |
| Grounded answers | **90%** (27 / 30) | Answer backed by citations. |
| Median first reply | **1.2s** | Time to the agent's first reply. |

The 3 ungrounded turns are the fallback worker's honest refusals —
the agent refused rather than hallucinated, and 2 of those 3 were
still resolved (one by a human after handoff, one by the fallback
itself). That is the behaviour the guardrails are designed to
produce: a refusal is a success, not a failure.

The A/B experiment harness is deliberately honest: on a fixed
20-message sample, a winner needs a 10-point gap on 20+ samples —
anything smaller is reported as "no clear winner". No experiment in
the demo declares a winner it has not earned.

### Quality

- **Unit tests:** 264 / 264 passing (current tree); coverage
  **98.91% statements** and 96.32% branches over `src/agent` +
  `src/data` (UI components and pages are outside the coverage scope).
- **Accessibility:** 0 axe violations on every page in the jsdom
  baseline, and 0 violations in the real-browser audit (see
  `docs/A11Y.md`).
- **End-to-end:** **40 / 40** Playwright scenarios passing —
  agent chat with citations and trace, the approval gate (approve /
  reject / partial refund / already-refunded refusal), handoff →
  reload → New conversation, 5-digit order IDs never remapped, voice
  fallback, checkpoint persistence across reload, settings honoured
  by the workers, conversation replay, co-pilot accept-and-send,
  playbook dry-run, analytics CSV export (exactly the 30 rows the
  page summarises), and experiments.
- **Lighthouse (production build, 4 Dec 2026):** Agent page
  **100 / 100 / 100 / 100**, Analytics page **100 / 100 / 100 / 100**
  (Performance / Accessibility / Best practices / SEO; latest run, see
  `docs/LIGHTHOUSE.md` — performance varies a few points run to run).
  SEO reached 100 after adding a one-line `public/robots.txt`.
- **Polyglot (byte counts of the tracked sources):** Rust
  **115,610**, Go **59,945**, Python **75,866** including tests,
  C++ **38,184** including headers, SQL **31,576**, C
  **50,783**, and Zig **38,348**. Test totals: Rust 79, Go 38,
  Python 58, C++ 36, C 63, Zig 15 (plus the Zig CLI built and run
  on both example traces) — all passing.
  The SQL schema loads into live PostgreSQL 16 and its
  `vexia.analytics_summary` view reproduces the exact same numbers as the
  web app (30 turns, 0.8000 / 0.9000 / 0.2000 / 0.9000, median
  1,200 ms).

## What was learned

1. **Grounding is a design decision, not a model property.** The
   engine's contract — cite sources or refuse — is enforced in code,
   in the workers, and in the guardrail evaluator, so no layer can
   quietly drop it.
2. **The approval gate is where trust is built.** Pausing before a
   mutating action, letting a human edit the amount (partial refunds
   allowed), and re-checking guardrails at execution time turned the
   riskiest feature into the most demonstrable one.
3. **Dry-run before live.** Letting a playbook author preview what a
   procedure would trigger before it touches a customer is what would
   make plain-language procedures safe to ship. Vexia's dry-run is a
   preview of that idea: it maps step wording to tools by keyword and
   shows the scripted engine's answer, which playbooks do not alter.
4. **Honest metrics beat flattering ones.** Reporting "no clear
   winner" on a small experiment sample and counting refusals as
   designed behaviour keeps the analytics credible.
5. **Clean-room is slower, and worth it.** Every line was written
   from scratch; the architecture was studied, the code was not
   copied. The code is MIT-licensed. The one third-party asset is the
   Press Start 2P font, redistributed unmodified under the SIL Open
   Font License 1.1 (notice and licence text in
   `public/fonts/OFL.txt`, also listed in `LICENSE`).

## Stack

React 19 + TypeScript (strict) + Tailwind CSS v4 + React Router 7 +
Vitest + Testing Library + Playwright. Polyglot: Rust, Go, C++,
Python, SQL, C, and Zig — each genuinely used by the project (CLI,
API, ranking, seeding/evaluation, schema, guardrails, trace
inspection). See the README for the language breakdown.

— Ali Berrehail, December 2026
