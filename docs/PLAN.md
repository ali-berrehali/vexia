# Plan — Vexia

Clean-room rebuild, from scratch, in phases. Every phase is verified
before the next starts.

## Name — chosen: Vexia

Ali picked **Vexia** (`vexia`) on 3 Dec 2026 — for the vexing problems
the agent untangles. It was verified available live against the
GitHub API (`GET /repos/ali-berrehali/vexia` → HTTP 404) before
Phase 1. The other options were Sentia and Agenor; backups
`cognia`, `lumina`.

## Brand rule (text wordmark, not an image)

The brand is **text, not an image**. The wordmark is real text in
Press Start 2P — colourful (one colour per letter), beautiful, clear —
in the app UI (`src/components/Wordmark.tsx`), loaded from
`public/fonts/PressStart2P-Regular.ttf` with `@font-face`. The README
title is plain text. **No banner image anywhere in this project.**
The wordmark renders **VEXIA**.

## Language scope

Seven languages besides TypeScript, each doing a real job on the same
demo data: Rust, Go, Python, C++, SQL, plus **C** and **Zig** as the
two systems languages. The polyglot step runs in Phase 5, after the
core phases.

## Phase 1 — Research, plan, tokens, scaffold, agent slice (DONE, this run)

- Research Decagon + LangGraph architecture (concepts only).
- This plan, design tokens, the text wordmark in Press Start 2P.
- Scaffold: Vite + React + TypeScript + Tailwind v4 + React Router.
- Agent workspace slice: deterministic demo engine (grounded answers,
  citations, refusal, trace, handoff), conversations list, playbooks
  (read-only), analytics + settings placeholders.

Done when: `npm run build` passes, `npm run lint` is 0, the preview
serves HTTP 200, the wordmark renders in Press Start 2P, and the font
file is served locally (no hotlink).

## Phase 2 — Design-system components, data layer, playbooks, tests (DONE, 3 Dec 2026)

- Component library (Button, Input, Badge, Table, Modal, Toast, Tabs,
  Progress, Card) — each keyboard-accessible with documented usage.
  (Progress was removed later because no page used it.)
- Typed data-provider interface replacing the demo dataset; providers
  for conversations, customers, orders, articles, playbooks.
- Playbooks: create/edit/version/test a procedure, with a dry-run
  simulator that shows the trace before it goes live.
- Vitest + Testing Library (≥80% on the agent/data layers), axe
  accessibility baseline.

Done 3 Dec 2026, verified: `npm run build` passes (48 modules),
`npm run lint` 0 warnings/errors, `npm test` 75/75 pass,
`npm run test:coverage` — **98.63% statements, 96.66% branches,
100% functions, 100% lines** on src/agent + src/data (target was
≥80%). Axe baseline: **0 violations** on the agent, conversations,
and playbooks pages (see `docs/A11Y.md`). Component usage is
documented in `docs/COMPONENTS.md`. The engine now reads through the
data provider with its public `runAgentTurn` contract and all answers,
citations, traces, and refusal behaviour unchanged. Voice stays
Phase 3 — the ChatPanel comment that said Phase 2 was corrected.

Done when: build + lint clean, tests pass with the coverage figure,
axe 0 violations on the agent page, wordmark swapped to the chosen
name.

## Phase 3 — Voice, generative UI, supervisor + workers, approval (DONE, 3 Dec 2026)

- Voice input/output UI (Web Speech API in the browser; provider
  engine stays pluggable).
- Generative UI: the agent renders cards, tables, and action buttons
  inline in the conversation (e.g. an order card with a Refund
  action).
- Supervisor + specialised workers (retrieval, actions, drafting)
  behind one router, each with restricted tools.
- Human approval gate before mutating actions (refund above a
  threshold, cancellation): pause, approve, resume from the exact
  spot. Checkpoints persist conversation state across reloads.
- Provider-agnostic model layer (`src/agent/`): local demo engine
  first, pluggable remote engine behind an environment key, never
  committed.

Done 3 Dec 2026, verified: `npm run build` passes (59 modules),
`npm run lint` 0 warnings/errors, `npm test` 151/151 pass,
`npm run test:coverage` — **98.93% statements, 96.87% branches,
100% functions, 100% lines** on src/agent + src/data (target was
≥80%; Phase 2 was 98.63% statements — no regression). Axe: **0
violations** on the agent page and on the approval-card state (see
`docs/A11Y.md`). What landed: `src/agent/voice.ts` + `useVoice`
(SpeechRecognition input with a visible listening state and a
graceful fallback, speechSynthesis output with a stop control, both
mocked in tests — no real microphone); `OrderCard` rendered inline
on order turns, its Refund action going through the approval gate,
never executing silently; `src/agent/supervisor.ts` +
`src/agent/workers.ts` (refund / tracking / subscription /
escalation / fallback, each with restricted tools, shown in the
TraceView); `src/agent/approval.ts` (approve / reject / edit the
amount — partial refunds allowed, execution re-checks guardrails,
a second refund is refused); `src/agent/checkpoints.ts`
(localStorage checkpoint: messages, pending action, escalation,
executed actions — a reload resumes mid-approval and a refunded
order stays refunded); `src/agent/model.ts` (local demo engine by
default, `RemoteModelEngine` behind `VITE_VEXIA_MODEL_PROVIDER` +
`VITE_VEXIA_MODEL_API_KEY`, key never logged or committed, remote
responses validated before use). The engine's public contract
`runAgentTurn` is unchanged — all Phase 1–2 answers, citations,
and refusals behave exactly as before.

Done when: voice flow works end to end in the browser, generative-UI
cards render from agent turns, approval pauses and resumes correctly,
tests + axe clean.

## Phase 4 — Analytics, conversations, experiments, settings (DONE, 3 Dec 2026)

- Analytics: containment, resolution rate, median first reply,
  handoff rate, grounded-answer rate; CSV export.
- Conversations: full history with filters, trace replay, human
  co-pilot view (Agent Assist: suggested replies + knowledge).
- Experiments: A/B test two playbook versions on live traffic
  (demo), with a results view.
- Settings: workspace settings, model provider config, guardrail
  thresholds (refund limit, escalation rules).

Done 3 Dec 2026, verified: `npm run build` passes (65 modules),
`npm run lint` 0 warnings/errors, `npm test` 214/214 pass (the
count at the end of Phase 4; see Phase 5 for the current total),
`npm run test:coverage` — **98.75% statements, 95.37% branches,
100% functions, 100% lines** on src/agent (98.63% statements on
src/data; Phase 3 was 98.93% statements on agent+data — no
material regression; the remaining gaps are unreachable defensive
branches). Axe: **0 violations** on the analytics and settings
pages and on the conversations page with a replay open (see
`docs/A11Y.md`). What landed: `src/agent/analytics.ts` (30-turn
demo sample, 27 Nov – 3 Dec 2026 — containment 80%, resolution
90%, median first reply 1.2s, handoff 20%, grounded 90% — every
number computed from the rows, CSV export of exactly those rows);
`src/data/history.ts` (static transcripts captured from the real
engine, so the history cannot drift); `src/agent/copilot.ts` +
`src/components/CoPilotPanel.tsx` (grounded reply drafts + context
summaries the human accepts, edits, or rejects — nothing is sent
by the agent); `src/agent/experiments.ts` (deterministic A/B on a
fixed 20-message sample; a winner needs a 10-point gap on 20+
samples, anything smaller is honestly "no clear winner"; a
candidate version can be added inline); `src/agent/settings.ts`
(workspace name, model provider, refund auto-approval limit,
cancellation approval, escalate-on-ungrounded — all wired into
the workers and the model layer, never decorative; the API key is
never stored); the Agent page stats now show the same computed
sample instead of the Phase 1 placeholders. Guardrail wiring
keeps the engine pure: a dry-run or a co-pilot draft can never
issue a refund — only the chat executes an auto-approved action.

Done when: analytics match the demo data, experiments show a
winner/loser honestly, tests + axe clean.

## Phase 5 — Polyglot, E2E, audit, publish (DONE, 4 Dec 2026)

- Polyglot: Rust (agent CLI + trace replay), Go (API server for
  conversations/tools), C++ (retrieval/ranking math), Python (seed
  generator + evaluation harness), SQL (schema for conversations,
  traces, playbooks), **C** (native guardrail/policy evaluator),
  **Zig** (CLI tool) — each tested, documented, and genuinely used.
- Playwright E2E (ask → trace → approve/reject → escalate → reset →
  CSV export; Vexia has no sign-in), Lighthouse ≥90, WCAG 2.2 AA
  browser audit.
- Portfolio case study with measurable outcomes; README rework
  (long, elegant, emoji-rich description); publish to GitHub under
  the approved name.

Done 4 Dec 2026, verified: **polyglot byte counts** (current tree,
`git ls-files … | xargs cat | wc -c`) — Rust 115,610, Go 59,945,
Python 75,826 incl. tests, C++ 38,184 incl. headers, SQL
31,576, C 50,783, Zig 38,348. Tests: Rust 79/79, Go 38/38,
Python 58/58, C++ 36/36, C 63/63, Zig 15/15 (plus the
`vexia-trace` CLI built and run on both example traces) — all
passing.
Ranking scores agree across Rust/Go/C++ (e.g. "refund policy" →
KB-1, 7.67). SQL verified in live PostgreSQL 16 (database `vexia`):
`vexia.analytics_summary` reproduces the web app exactly (30 turns,
0.8000 / 0.9000 / 0.2000 / 0.9000, median 1,200 ms); schema reload
is idempotent. Real bugs found and fixed during the polyglot step:
`updated_at` vs `updatedAt` key mismatch (silent recency default),
C++ dangling reference in the JSON reader, SQL drop list missing
`playbook_version_steps`, Python shared-list mutation across tests,
two wrong Rust tests. Toolchains used: Go 1.22, Rust stable, Zig
0.15.2, PostgreSQL 16, Python 3.12 + pytest. **E2E: 40/40
Playwright scenarios pass** (32 real flows + 8 axe checks).
**Lighthouse (production build, 4 Dec 2026):** Agent 100 / 100 / 100 / 100,
Analytics 100 / 100 / 100 / 100 (see `docs/LIGHTHOUSE.md`) — SEO reached
100 after adding `public/robots.txt` (first run was 91 on the missing
robots file). **Browser WCAG audit: 0 violations** — the first run
found 6 real ones (violet/rose/amber contrast, 2 label-in-name
issues), all fixed in `src/` (see `docs/A11Y.md`). Unit tests
264/264, coverage 98.91% statements over `src/agent` +
`src/data`. Case study `docs/CASE_STUDY.md` published with the
measured outcomes; README reworked (long, emoji-rich, plain-text
title); CI workflow `.github/workflows/ci.yml` is configured to run
on every branch and pull request: lint, build, unit tests with coverage, Playwright
E2E, Go, Rust (+ clippy), Python (+ `seed.py --check`), C, C++, Zig
0.15.2, and the SQL schema on PostgreSQL 16.

Done when: every language module is tested and used, E2E green, Lighthouse ≥90, axe 0 violations in a real
browser, case study published, repo live.
