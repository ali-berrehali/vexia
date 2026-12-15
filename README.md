# VEXIA 🤖✨

Available as a skill on Agensi for $19 (one-time): https://www.agensi.io/skills/vexia
> **VEXIA — a scripted demo of a customer-support agent workspace.**
> The brand is the text **VEXIA** in Press Start 2P — gold pixel
> letters on a near-black field, real text, never an image.

**What an agent workspace looks like when every step is visible — tools, citations, traces, approvals, handoffs.** 💬🔧

Vexia is a demo of a customer-support agent workspace, built **from
scratch** in React + TypeScript + Tailwind CSS. Its built-in agent is
a deterministic, scripted keyword router over a small demo dataset —
not a language model, and it does not understand free text. For the
set phrasings it recognises, it routes the message to a worker, calls
tools, answers with citations, explains itself, and hands off to a
human — across chat 🎙️ and voice, with a human approval gate 🛡️
before any mutating action. A real model can be plugged in through
the included server-side `POST /turn` backend when the operator
provides their own provider key.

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
  `escalate` / `real person`, or "agent" with a qualifier (`a real
  agent`, `an agent`, `live agent`) → handoff to a person. "Agent"
  on its own (`Is this agent any good?`) is not a handoff. Order IDs match in any
  case (`ORD-1042`, `ord-1042`, `ord 1042`) or as a bare known number
  (`1042`, `#1042`). A message with no trigger word and no known order
  is refused ("I do not have workspace data on that…"). Works:
  `Where is order ORD-1042?`, `Refund order ORD-1043`,
  `Cancel Maya's subscription`. Refused:
  `Can you help me with my purchase?`, `I want to return my headphones`.
- **Real-model mode is included, but off by default.** The bundled Go
  server implements `POST /turn` for Anthropic or an
  OpenAI-compatible provider. It activates only when the operator
  sets a server-side provider key, model, and separate browser token.
  It answers from the demo dataset, from an operator JSON file, or
  from a Shopify store (recent orders, customers, and policies). It
  remembers the conversation (the last 12 messages), shows the model
  only the orders and customers the conversation names, and caps
  spend per minute and per day. See
  `skill/references/turn-contract.md` for the security model.
- **Never put a real provider key in a `VITE_` variable.** Every
  `VITE_*` value is baked into the public JavaScript bundle. A real
  key lives only in your own server-side `/turn` proxy.
- The numbers below (containment, resolution, and so on) come from a
  fixed 30-turn **demo sample**, not from production traffic.

---

## 🌍 Polyglot — seven languages, each genuinely used

Every module works on the real demo data (the same 30-turn sample,
the same knowledge articles, the same playbooks) — no dead files. (GitHub's language sidebar names only the top six
languages and groups the rest under "Other" — Zig and SQL live
there; the full breakdown is this table.)

| Language | What it does | Bytes | Tests |
| --- | --- | --- | --- |
| 🦀 Rust `cli/` | `vexia-cli` — report containment/resolution/handoff, replay a conversation trace, rank articles | 115,610 | 79 |
| 🐹 Go `server/` | JSON API + real-model `POST /turn` (Anthropic / OpenAI-compatible), Shopify loading, approvals, JSON/Postgres records | 149,514 incl. tests | 69 |
| 🐍 Python `scripts/` | Seed generator (one source of truth) + evaluation harness | 75,866 incl. tests | 58 |
| ⚙️ C++ `cpp/` | Retrieval/ranking library — hybrid keyword scoring | 38,184 incl. headers | 36 |
| 🗄️ SQL `db/` | Schema mirroring the real data model, verified in live PostgreSQL 16 | 31,576 | load + views (CI) |
| 🔩 C `c/` | Native guardrail/policy evaluator — ALLOW / NEEDS_APPROVAL / REFUSE | 50,783 | 63 |
| ⚡ Zig `zig/` | `vexia-trace` — trace inspector that flags ungrounded turns and handoffs | 38,348 | 15 + CLI smoke runs |

Ranking scores agree across Rust, Go, and C++ (e.g. "refund policy"
→ KB-1, 7.67), and the SQL `vexia.analytics_summary` view reproduces the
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
- 📝 **Procedures in plain language (documentation + simulation
  only)** — Playbooks can be written, versioned, and dry-run. **They
  do not drive the agent:** the scripted engine never reads them, so
  editing a playbook changes no answer. The dry-run maps each step's
  wording to a tool by keyword and shows the scripted engine's own
  answer for the sample message. Playbook edits live in memory and
  are lost on reload. Making the engine follow playbooks is future
  work.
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

**Quality:** 269 / 269 unit tests (98.4% statement coverage,
measured over `src/agent` + `src/data` only — UI components and pages
are outside the coverage scope) ·
40 / 40 Playwright E2E scenarios · Lighthouse 100 (latest run) across all
categories (`docs/LIGHTHOUSE.md`) · 0 axe violations in a real
browser · 7 languages besides TypeScript, each tested. The CI
workflow (`.github/workflows/ci.yml`) is configured to run all of
these checks on every branch and pull request.

Full story with discovery, architecture, and lessons:
[`docs/CASE_STUDY.md`](docs/CASE_STUDY.md) 📖

---

## 🧼 Clean-room rule

This codebase is written from scratch by Ali Berrehail. Reference
products were studied for **architecture only** (see
`docs/RESEARCH.md`): no code was cloned, forked, or copied from any
existing project, and there is no GPL/AGPL code in this repository.
The code is MIT-licensed, Copyright (c) 2026 Ali Berrehail.

**One third-party asset ships in the repo:** the Press Start 2P font
(`public/fonts/PressStart2P-Regular.ttf`, unmodified), Copyright 2012
The Press Start 2P Project Authors, with Reserved Font Name "Press
Start 2P", licensed under the SIL Open Font License 1.1 — **not** MIT.
Its notice and the full OFL text are in `public/fonts/OFL.txt`; keep
that file next to the font when you redistribute it. npm, Cargo, and
the other toolchain dependencies are downloaded at install time under
their own licences and are not part of the repository.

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
in this project.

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
| 4 | Analytics, conversations, experiments (A/B), settings, guardrails | **Done** (3 Dec 2026 — 214 tests at the time, 98.75% stmt coverage on src/agent, axe 0 violations) |
| 5 | Polyglot (C + Zig added), E2E, WCAG AA audit, publish | **Done** (4 Dec 2026 — current tree: 269 unit + 40 E2E + 79 Rust + 69 Go + 58 Python + 36 C++ + 63 C + 15 Zig tests, Lighthouse 100 (latest run), browser axe 0) |

| 6 | Real-model hardening: conversation memory, per-conversation data scoping, separate approver token, rate + daily spend caps, optional Shopify refresh | **Done** (15 Dec 2026 — 269 unit, 69 Go) |

Full detail, verification steps, and done-criteria per phase:
`docs/PLAN.md`.

## 🎙️ Voice & model provider

- **Voice** (Phase 3): the Voice button dictates a message through
  the browser Web Speech API, with a visible "Listening…" state and
  a graceful fallback when the browser has no speech support. Every
  agent reply has a Listen button that reads it aloud, with a Stop
  control. Vexia's own code never stores audio or sends it to any
  Vexia server, but speech recognition is done by the browser's
  engine, and some browsers (for example Chrome) send the audio to
  the vendor's cloud service to transcribe it. Whether audio leaves
  the device therefore depends on the browser. Real-microphone input
  and real speech output have not been verified headless; the tests
  cover the fallback, error, and control paths.
- **Model engine** (Phase 3): the app talks to a `ModelEngine`, never
  to a concrete model. The default is the local demo engine — a
  scripted keyword matcher, deterministic, offline, no keys (see
  "Read this first" above for the exact phrasings it understands).
  A remote engine plugs in through environment variables (copy
  `.env.example` to `.env`; `.env` is git-ignored):
  `VITE_VEXIA_MODEL_PROVIDER=remote`,
  `VITE_VEXIA_MODEL_API_KEY=…`,
  `VITE_VEXIA_MODEL_BASE_URL=…` (default `http://localhost:8080`),
  `VITE_VEXIA_MODEL_NAME=…`. The remote endpoint is `POST /turn`
  with `{ prompt, model, history }` (history: the last 12 messages),
  returning a JSON `AgentTurn` that is
  validated before use. Run the bundled Go server with
  `VEXIA_MODEL_PROVIDER=anthropic` or `openai-compatible`,
  `VEXIA_MODEL_API_KEY`, `VEXIA_MODEL_NAME`, and `VEXIA_TURN_TOKEN`
  in its server environment; set the browser's
  `VITE_VEXIA_MODEL_API_KEY` only to that same turn token. Every
  `VITE_*` value ends up in the public JS bundle,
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
- Zig ≥ 0.15 for `zig/`. The library tests and the `vexia-trace` CLI are verified on 0.15.2; `main.zig` also carries a Zig 0.17 entry point (`std.process.Init`) that is selected at compile time but has not been re-verified on 0.17 since this change. `zig build test` builds the CLI and runs it on both example traces, so a CLI that does not compile fails the check.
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
(cd server && go test ./...)  # Go API (69 tests)
pytest scripts/               # Python seed + eval (58 tests)
make -C cpp test              # C++ ranking (36 checks)
make -C c test                # C guardrails (63 checks)
(cd zig && zig build test)    # Zig trace inspector (15 tests + CLI build and smoke runs)
```

**SQL** — needs a running PostgreSQL 16 and a dedicated, throwaway
`vexia` database (`createdb vexia` first):

```
psql -v ON_ERROR_STOP=1 -d vexia -f db/schema.sql
psql -d vexia -c 'SELECT * FROM vexia.analytics_summary;'
```

⚠️ The script **drops tables** (`DROP TABLE … CASCADE`) before it
recreates them. Everything lives in its own `vexia` schema, so tables
with the same generic names in other schemas (`public.orders`, …) are
left alone — but never point it at a database whose `vexia` schema
holds real data.

<!-- skill-package:start -->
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
<!-- skill-package:end -->

## 👤 Author

Ali Berrehail — https://github.com/ali-berrehali

## 📄 Licence

Code: MIT — see `LICENSE`. The bundled Press Start 2P font is under
the SIL Open Font License 1.1 — see `public/fonts/OFL.txt`.
