# VEXIA 🤖✨

> **VEXIA — an AI-native agentic assistant workspace.** The brand is
> the text **VEXIA** in Press Start 2P — gold pixel letters on a
> near-black field, real text, never an image.

**An AI agent that does the work — not a chatbot that talks about it.** 💬🔧

Vexia is a conversational AI assistant workspace, built **from scratch**
in React + TypeScript + Tailwind CSS, where an AI agent resolves
customer issues end to end: it understands intent, calls tools, answers
with citations, explains itself, and hands off to a human when it
should — across chat 🎙️ and voice, with a human approval gate 🛡️
before any mutating action.

## ⚠️ Read this first — what the built-in agent is (and is not)

- **The default engine is scripted, not a language model.** With no
  setup at all, every answer comes from a fixed keyword matcher
  (`src/agent/supervisor.ts`) over a tiny demo dataset: 3 orders
  (`ORD-1042`, `ORD-1043`, `ORD-1044`), 3 customers, 3 knowledge
  articles. It cannot understand free-form language.
- **It only reacts to set phrasings.** A message is routed by trigger
  words: `refund` / `money back` / `reimburse` → refund; `order` /
  `track` / `where is` / `package` / `parcel` / `shipping` /
  `delivery` / `status` → tracking; `cancel` → subscription; `human` /
  `agent` / `escalate` → handoff to a person. Order IDs match in any
  case (`ORD-1042`, `ord-1042`, `ord 1042`) or as a bare known number
  (`1042`, `#1042`). A message with no trigger word and no known order
  is refused ("I do not have workspace data on that…"). Works:
  `Where is order ORD-1042?`, `Refund order ORD-1043`,
  `Cancel Maya's subscription`. Refused:
  `Can you help me with my purchase?`, `I want to return my headphones`.
- **No real-model backend ships in this repo.** The remote engine
  calls `POST {VITE_VEXIA_MODEL_BASE_URL}/turn` with
  `{ prompt, model }` and expects a JSON `AgentTurn` in return.
  **Nothing here implements `/turn`** — the bundled Go server only
  serves `/api/health`, `/api/analytics`, `/api/conversations`,
  `/api/playbooks`, and `/api/articles`. A real LLM needs a backend
  you write and host yourself.
- **Never put a real provider key in a `VITE_` variable.** Every
  `VITE_*` value is baked into the public JavaScript bundle. A real
  key lives only in your own server-side `/turn` proxy.
- The numbers below (containment, resolution, and so on) come from a
  fixed 30-turn **demo sample**, not from production traffic.

---

## 🌍 Polyglot — seven languages, each genuinely used

Every language is at least **+30% bigger** than the same language in
Vantage, and every module works on the real demo data (the same
30-turn sample, the same knowledge articles, the same playbooks) —
no dead files. (GitHub's language sidebar names only the top six
languages and groups the rest under "Other" — Zig and SQL live
there; the full breakdown is this table.)

| Language | What it does | Bytes (target) | Tests |
| --- | --- | --- | --- |
| 🦀 Rust `cli/` | `vexia-cli` — report containment/resolution/handoff, replay a conversation trace, rank articles | 115,612 (≥ 68,500) | 79 |
| 🐹 Go `server/` | JSON API — analytics, conversations, playbooks, ranked articles | 59,945 (≥ 47,900) | 38 |
| 🐍 Python `scripts/` | Seed generator (one source of truth) + evaluation harness | 69,441 incl. tests (≥ 40,600) | 54 |
| ⚙️ C++ `cpp/` | Retrieval/ranking library — hybrid keyword scoring | 38,184 incl. headers (≥ 19,500) | 36 |
| 🗄️ SQL `db/` | Schema mirroring the real data model, verified in live PostgreSQL 16 | 30,939 (≥ 13,900) | load + views |
| 🔩 C `c/` | Native guardrail/policy evaluator — ALLOW / NEEDS_APPROVAL / REFUSE | 50,783 (≥ 8,000) | 63 |
| ⚡ Zig `zig/` | `vexia-trace` — trace inspector that flags ungrounded turns and handoffs | 34,822 (≥ 6,000) | 15 |

Ranking scores agree across Rust, Go, and C++ (e.g. "refund policy"
→ KB-1, 7.67), and the SQL `analytics_summary` view reproduces the
web app's numbers exactly (30 turns, 0.8000 / 0.9000 / 0.2000 /
0.9000, median 1,200 ms).

---

## 🌟 What makes Vexia different

- 🧠 **A brain, not a chatbot** — an agent loop (intent → retrieve →
  tool → guardrail → answer) with a supervisor delegating to
  specialised workers, each with restricted tools.
- 📚 **Grounded or refused** — every answer cites the records it used.
  When a question has no grounding, the agent says so honestly and
  offers a human handoff — it never invents an answer.
- 🔍 **Traceability is the product** — every turn shows its reasoning
  steps, the tools it used, its sources, and "Why this answer".
- 🛡️ **Approval gates before mutating actions** — a refund above the
  threshold pauses the conversation until a human approves, edits
  (partial refunds allowed), or rejects it — and resumes from the
  exact spot. Checkpoints persist across reloads.
- 📝 **Procedures in plain language** — Playbooks are written,
  versioned, and dry-run in a simulator that shows the exact trace
  before anything goes live. CX teams own the logic; engineers own
  the guardrails.
- 🎙️ **Voice in, voice out** — speech input with a visible listening
  state and a graceful fallback, and every reply can be read aloud.
- 🪄 **Generative UI** — the agent renders cards, tables, and action
  buttons inline in the conversation (an order card with a Refund
  action, right where the customer is).
- 🤝 **Agent Assist co-pilot** — human agents get grounded reply
  drafts and context summaries they accept, edit, or reject. Nothing
  is ever sent by the agent.
- 📊 **Measured, not asserted** — containment, resolution, handoff,
  and grounded-answer rates are computed from the same rows the
  Analytics page summarises, and A/B experiments only declare a
  winner on a real gap.
- ♿ **Accessible by construction** — WCAG 2.2 AA, 0 axe violations in
  a real browser, keyboard-first components, AA contrast everywhere.

---

## 📈 Measured outcomes

Every number is computed from the same 30-turn demo sample
(27 Nov – 3 Dec 2026) — nothing is a hard-coded percentage.

| Metric | Result |
| --- | --- |
| 🎯 Containment (resolved by the agent, no human) | **80%** (24 / 30) |
| ✅ Resolution (ended resolved) | **90%** (27 / 30) |
| 🔀 Handoff rate | **20%** (6 / 30) |
| 📖 Grounded answers (backed by citations) | **90%** (27 / 30) |
| ⏱️ Median first reply | **1.2s** |

The 3 ungrounded turns are honest refusals — the agent refused rather
than hallucinated. A refusal is a success, not a failure.

**Quality:** 218 / 218 unit tests (98.74% statement coverage, measured
over `src/agent` + `src/data` only — UI components and pages are
outside the coverage scope) ·
38 / 38 Playwright E2E scenarios · Lighthouse 96–100 across all
categories · 0 axe violations in a real browser · 7 languages, each
≥30% bigger than the same language in Vantage.

Full story with discovery, architecture, and lessons:
[`docs/CASE_STUDY.md`](docs/CASE_STUDY.md) 📖

---

## 💡 Why this project

A 3 December 2026 extraction of uiuxjobsboard.com (571 active jobs)
found employers asking, in 9 postings opened in detail, for: end-to-end
ownership in **9/9**, AI in **8/9** (AI now appears in job titles
themselves — AI Product Designer, Agentic UX Designer, Conversational
AI), design systems in **6/9**, prototyping in **7/9**, and measurable
outcomes in **6/9**. The newest specific demands are voice /
conversational AI and generative UI. Flutter appears in **0** jobs on
the board. This project is the direct answer: an AI-native agentic
product, end to end, presented as a case study with measured outcomes.

## 🧼 Clean-room rule

This codebase is written from scratch by Ali Berrehail. Reference
products were studied for **architecture only** (see
`docs/RESEARCH.md`): no code was cloned, forked, or copied from any
existing project, and there are no third-party copyright lines or
GPL/AGPL code in this repository. Licence: MIT, Copyright (c) 2026
Ali Berrehail.

## 🎨 Brand rule

The brand is **text, not an image**. The wordmark is real text in
Press Start 2P — one gold tone per letter (bright yellow-gold down
to orange-brown) on a near-black field, like a gold pixel banner but
rendered as text, never a picture. The gold letters need the dark
field to be legible (bright gold on white is unreadable), so the
field is part of the lockup in the app — sidebar and agent workspace
header. The font is loaded from
`public/fonts/PressStart2P-Regular.ttf` with `@font-face` in
`src/index.css`. The README title is plain text VEXIA: GitHub strips
custom fonts from README text, so no banner image is used anywhere
in this project. The tagline stays "AI-native agentic assistant".

## 🛠️ Stack

- React 19 + TypeScript (strict) + Vite
- Tailwind CSS v4 (design tokens in `src/index.css` / `src/design/tokens.ts`)
- React Router v7 (client-side routing)
- Vitest + Testing Library + Playwright for testing

## 🏗️ Architecture (summary)

```
src/
  App.tsx            App shell: skip link, sidebar with text wordmark, routes
  components/        Wordmark, ChatPanel, TraceView, …
  pages/             Agent workspace, Conversations, Playbooks, Analytics, Settings
  agent/             Agent loop: types, demo dataset, deterministic demo engine
  design/            Design tokens (single source of truth)
```

Key architectural ideas (borrowed as **ideas**, not code — see
`docs/RESEARCH.md`):

- **Agent loop as a state machine** (from LangGraph): intent → retrieve
  → tool → guardrail → answer, with typed state and a recorded trace
  for every turn.
- **Operating procedures in plain language** (from Decagon): support
  teams write the business logic; engineers own integrations and
  guardrails.
- **Supervisor + workers** (from LangGraph): one router delegates to
  specialised agents, each with restricted tools, behind a human
  approval guard for sensitive actions.
- **Grounding + explainability** (from Decagon): every answer cites
  the records it used; ungrounded questions are refused, never
  answered from invented facts; a trace view shows why the agent
  answered the way it did.

## ✅ Phased plan

| Phase | Builds | Status |
| --- | --- | --- |
| 1 | Research, plan, design tokens, scaffold, agent workspace slice | **Done** |
| 2 | Design-system components, data layer, playbooks, tests, a11y baseline | **Done** (3 Dec 2026 — 75 tests, 98.63% stmt coverage, axe 0 violations) |
| 3 | Voice input/output, generative UI, supervisor + workers, human approval | **Done** (3 Dec 2026 — 151 tests, 98.93% stmt coverage, axe 0 violations) |
| 4 | Analytics, conversations, experiments (A/B), settings, guardrails | **Done** (3 Dec 2026 — 214 tests, 98.75% stmt coverage on src/agent, axe 0 violations) |
| 5 | Polyglot (+30% per language, C + Zig added), E2E, WCAG AA audit, publish | **Done** (4 Dec 2026 — 214 unit + 38 E2E + 79 Rust + 38 Go + 54 Python + 36 C++ + 63 C + 15 Zig tests, Lighthouse 96–100, browser axe 0) |

Full detail, verification steps, and done-criteria per phase:
`docs/PLAN.md`.

## 🎙️ Voice & model provider

- **Voice** (Phase 3): the Voice button dictates a message through
  the browser Web Speech API, with a visible "Listening…" state and
  a graceful fallback when the browser has no speech support. Every
  agent reply has a Listen button that reads it aloud, with a Stop
  control. No audio is recorded or sent anywhere.
- **Model engine** (Phase 3): the app talks to a `ModelEngine`, never
  to a concrete model. The default is the local demo engine — a
  scripted keyword matcher, deterministic, offline, no keys (see
  "Read this first" above for the exact phrasings it understands).
  A remote engine plugs in through environment variables (copy
  `.env.example` to `.env`; `.env` is git-ignored):
  `VITE_VEXIA_MODEL_PROVIDER=remote`,
  `VITE_VEXIA_MODEL_API_KEY=…`,
  `VITE_VEXIA_MODEL_BASE_URL=…` (default `http://localhost:8787`),
  `VITE_VEXIA_MODEL_NAME=…`. The remote endpoint is `POST /turn`
  with `{ prompt, model }`, returning a JSON `AgentTurn` that is
  validated before use. **No `/turn` backend is included here — you
  provide it.** Every `VITE_*` value ends up in the public JS bundle,
  so a real provider key belongs in your server-side proxy, never in
  `VITE_VEXIA_MODEL_API_KEY`. **Phase 4:** the workspace settings
  fill in the provider, base URL, and model name when no environment
  variable sets them; the API key only ever comes from the
  environment and is never stored in settings.

## 🎨 Design system

Tokens, type scale, and component inventory: `docs/DESIGN_SYSTEM.md`.
The wordmark is real text in Press Start 2P — one gold tone per letter
on a near-black field. Every component ships with keyboard support,
visible focus, and AA contrast.

## 🚀 Getting started

Only Node.js is needed for the web app itself; the other toolchains
are for the polyglot modules.

**What you need:**

- Node.js 24 (the version CI runs; npm 10+)
- Go ≥ 1.22 (for `server/`)
- Rust / Cargo, stable, edition 2021 (for `cli/` — the first build
  downloads `serde` / `serde_json` from crates.io)
- Python 3 (tested with 3.12) plus `pip install pytest` (for `scripts/`)
- GCC / G++ + make, any recent version, C11 / C++17 (for `c/` and `cpp/`)
- Zig ≥ 0.15 (tested with 0.15.2 and 0.17.1, for `zig/`)
- PostgreSQL 16, optional (only for `db/schema.sql`)

**Web app** — every command runs from the repo root:

```
npm ci                           # install the exact locked dependencies
npx playwright install chromium  # one time: the browser for E2E tests
npm run build                    # type-check + production build
npm run lint                     # oxlint
npm test                         # unit tests (Vitest)
npm run test:coverage            # unit tests + coverage (src/agent + src/data)
npx playwright test              # end-to-end tests (build first)
npm run dev                      # local dev server (Ctrl+C to stop)
npm run preview                  # serve the production build (Ctrl+C to stop)
```

On Linux, when Chromium will not launch because system libraries are
missing, run `npx playwright install --with-deps chromium` once
(needs sudo). To run the E2E suite against your own Chromium or
Chrome instead, set `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`.

**Polyglot modules** — also from the repo root:

```
(cd cli && cargo test)        # Rust CLI (79 tests)
(cd server && go test ./...)  # Go API (38 tests)
pytest scripts/               # Python seed + eval (54 tests)
make -C cpp test              # C++ ranking (36 checks)
make -C c test                # C guardrails (63 checks)
(cd zig && zig build test)    # Zig trace inspector (15 tests)
```

**SQL** — needs a running PostgreSQL 16 and a `vexia` database
(`createdb vexia` first):

```
psql -d vexia -f db/schema.sql
```

## 🧩 Agent skill package

The skill lives in `skill/`: `SKILL.md` (instructions + frontmatter),
`scripts/` (`check-prereqs.sh`, `verify.sh`), and `references/`
(`engine-limits.md`, `turn-contract.md`). It walks a coding agent
through scaffolding Vexia, running it locally, and running the whole
verification suite — and it states the scripted-engine limits from
the section above before anything else. Build the distributable zip
from the repo root:

```
python3 skill/build-package.py   # writes vexia-skill.zip (git-ignored)
```

Inside the zip: `SKILL.md`, `scripts/`, and `references/` at the
root, plus a snapshot of this repo's source under `assets/vexia/`.

## 👤 Author

Ali Berrehail — https://github.com/ali-berrehali

## 📄 Licence

MIT — see `LICENSE`.
