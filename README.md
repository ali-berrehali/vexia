# Vexia

> Vexia — an AI-native agentic assistant workspace. The brand is the
> text **VEXIA** in Press Start 2P — real text, never an image.

An AI-native agentic assistant workspace, built **from scratch** in
React + TypeScript + Tailwind CSS. One workspace where a conversational
AI agent resolves customer issues end to end: it understands intent,
calls tools, answers with citations, explains itself, and hands off to
a human when it should — across chat and voice, with a human approval
gate before any mutating action.

## Why this project

A 3 December 2026 extraction of uiuxjobsboard.com (571 active jobs)
found employers asking, in 9 postings opened in detail, for: end-to-end
ownership in **9/9**, AI in **8/9** (AI now appears in job titles
themselves — AI Product Designer, Agentic UX Designer, Conversational
AI), design systems in **6/9**, prototyping in **7/9**, and measurable
outcomes in **6/9**. The newest specific demands are voice /
conversational AI and generative UI. Flutter appears in **0** jobs on
the board. This project is the direct answer: an AI-native agentic
product, end to end, presented as a case study with measured outcomes.

## Clean-room rule

This codebase is written from scratch by Ali Berrehail. Reference
products were studied for **architecture only** (see
`docs/RESEARCH.md`): no code was cloned, forked, or copied from any
existing project, and there are no third-party copyright lines or
GPL/AGPL code in this repository. Licence: MIT, Copyright (c) 2026
Ali Berrehail.

## Brand rule

The brand is **text, not an image**. The wordmark is real text in
Press Start 2P — colourful (one colour per letter), beautiful, clear —
loaded from `public/fonts/PressStart2P-Regular.ttf` with `@font-face`
in `src/index.css`. The README title is plain text: GitHub strips
custom fonts from README text, so no banner image is used anywhere
in this project.

## Stack

- React 19 + TypeScript (strict) + Vite
- Tailwind CSS v4 (design tokens in `src/index.css` / `src/design/tokens.ts`)
- React Router v7 (client-side routing)
- Vitest + Playwright for testing (Phase 2 onwards)

## Architecture (summary)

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

## Phased plan

| Phase | Builds | Status |
| --- | --- | --- |
| 1 | Research, plan, design tokens, scaffold, agent workspace slice | **Done** |
| 2 | Design-system components, data layer, playbooks, tests, a11y baseline | **Done** (3 Dec 2026 — 75 tests, 98.63% stmt coverage, axe 0 violations) |
| 3 | Voice input/output, generative UI, supervisor + workers, human approval | **Done** (3 Dec 2026 — 151 tests, 98.93% stmt coverage, axe 0 violations) |
| 4 | Analytics, conversations, experiments (A/B), settings, guardrails | **Done** (3 Dec 2026 — 214 tests, 98.75% stmt coverage on src/agent, axe 0 violations) |
| 5 | Polyglot (+30% per language, C + Zig added), E2E, WCAG AA audit, publish | Planned |

Full detail, verification steps, and done-criteria per phase:
`docs/PLAN.md`.

## Voice & model provider

- **Voice** (Phase 3): the Voice button dictates a message through
  the browser Web Speech API, with a visible "Listening…" state and
  a graceful fallback when the browser has no speech support. Every
  agent reply has a Listen button that reads it aloud, with a Stop
  control. No audio is recorded or sent anywhere.
- **Model engine** (Phase 3): the app talks to a `ModelEngine`, never
  to a concrete model. The default is the local demo engine —
  deterministic, offline, no keys. A remote engine is pluggable
  behind environment variables (`.env`, never committed):
  `VITE_VEXIA_MODEL_PROVIDER=remote`,
  `VITE_VEXIA_MODEL_API_KEY=…`,
  `VITE_VEXIA_MODEL_BASE_URL=…` (default `http://localhost:8787`),
  `VITE_VEXIA_MODEL_NAME=…`. The remote endpoint is `POST /turn`
  with `{ prompt }`, returning a JSON `AgentTurn` that is validated
  before use. In production the key belongs in a server-side proxy,
  not in a browser bundle. **Phase 4:** the workspace settings fill
  in the provider, base URL, and model name when no environment
  variable sets them; the API key only ever comes from the
  environment and is never stored in settings.

## Design system

Tokens, type scale, and component inventory: `docs/DESIGN_SYSTEM.md`.
The wordmark is real text in Press Start 2P — one colour per letter.
Every component ships with keyboard support, visible focus, and AA
contrast.

## Getting started

```
npm install
npm run dev     # local dev server
npm run build   # type-check + production build
npm run preview # serve the production build
```

## Author

Ali Berrehail — https://github.com/ali-berrehali

## Licence

MIT — see `LICENSE`.
