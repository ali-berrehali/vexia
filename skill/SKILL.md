---
name: vexia-workspace
description: Set up, run, and verify Vexia, an MIT-licensed demo of a customer-support agent workspace (React + TypeScript web app plus Go, Rust, Python, C++, C, Zig, and SQL modules). Use it when a developer wants Vexia running locally, wants its dev server up, or wants the full check suite run (Vitest unit tests, Playwright E2E, and the Go/Rust/Python/C++/C/Zig checks) with a PASS/FAIL/SKIP table. Say this up front: the built-in agent is a scripted keyword matcher over a small demo dataset, not an LLM. It reacts only to set phrasings (trigger words like "refund", "order", "track", "cancel", and order IDs like ORD-1042) and refuses the rest. A real model needs a POST /turn backend the buyer builds and hosts; none is included.
---

# Vexia workspace

This skill gets **Vexia** running and checked: a demo customer-support
agent workspace — a chat UI where a scripted agent looks up demo
orders, cites knowledge articles, asks a human to approve refunds or
cancellations (the default), and shows its reasoning trace. It also
runs the project's polyglot checks (web, Go, Rust, Python, C++, C,
Zig).

## Before anything: the limits

Tell the user these points before you set anything up. Never describe
Vexia as an AI or LLM agent that understands free text.

- **The engine is scripted.** `src/agent/supervisor.ts` routes each
  message by trigger words over a fixed dataset: 3 orders
  (`ORD-1042`, `ORD-1043`, `ORD-1044`), 3 customers (Maya Chen,
  Jonas Weber, Priya Nair), and 3 knowledge articles. It is
  deterministic, works offline, and needs no API key.
- **It only reacts to set phrasings.** The full list is
  `references/engine-limits.md`. `Where is order ORD-1042?` and
  `Refund order ORD-1043` work; `I want to return my headphones`
  is refused.
- **No real-model backend is included.** The remote engine calls
  `POST {VITE_VEXIA_MODEL_BASE_URL}/turn` and expects a JSON
  `AgentTurn` back. Nothing in Vexia implements `/turn`: the bundled
  Go server only serves `/api/health`, `/api/analytics`,
  `/api/conversations`, `/api/playbooks`, and `/api/articles`. The
  contract is in `references/turn-contract.md`; the buyer builds and
  hosts that backend.
- **Never put a real provider key in a `VITE_*` variable.** Vite
  bakes every `VITE_*` value into the public JavaScript bundle, so
  a real key belongs only in the buyer's own server-side `/turn`
  proxy.

## In this package

| Path | What it is |
| --- | --- |
| `SKILL.md` | These instructions |
| `assets/vexia/` | A full copy of the Vexia source (MIT licence in `assets/vexia/LICENSE`). Build outputs and `node_modules` are left out. |
| `scripts/check-prereqs.sh` | Lists which toolchains are installed, with versions. Local only, no network, changes nothing. |
| `scripts/verify.sh` | Runs Vexia's checks inside a Vexia directory and prints a PASS/FAIL/SKIP table. It installs nothing; a component whose toolchain is missing is reported as SKIP. |
| `references/engine-limits.md` | Exactly which messages the scripted engine understands |
| `references/turn-contract.md` | The `POST /turn` request/response contract for a real-model backend |

## Steps

### 1. Get the source in place

Copy the bundled source to wherever the user wants it. From the skill
directory, for example:

```
cp -R assets/vexia ./vexia
cd vexia
```

If the user already has a Vexia checkout (for example from
https://github.com/ali-berrehali/vexia), use that instead.

### 2. Check the toolchains

```
bash <skill-dir>/scripts/check-prereqs.sh
```

Only Node.js is needed for the web app. The versions:

| Tool | Version | For |
| --- | --- | --- |
| Node.js | 24 (the CI version), npm 10+ | the web app (required) |
| Go | ≥ 1.22 | `server/` |
| Rust / Cargo | stable | `cli/` |
| Python 3 + pytest | tested with 3.12 | `scripts/` |
| gcc, g++, make | recent (C11 / C++17) | `c/`, `cpp/` |
| Zig | ≥ 0.15 (tested with 0.15.2 and 0.17.1) | `zig/` |
| PostgreSQL | 16 (optional) | `db/schema.sql` |

### 3. Install (network — ask the user first)

These are the only steps that download anything. Run them from the
Vexia root, and only once the user agrees:

```
npm ci                           # npm registry: locked JS dependencies
npx playwright install chromium  # Playwright CDN: browser for E2E tests
```

The first `cargo test` in `cli/` pulls `serde`, `serde_json`, and
their dependencies from crates.io. The Go, Python, C, C++, and Zig
modules have no third-party dependencies (pytest aside).

### 4. Run it

```
npm run dev       # dev server (Ctrl+C to stop)
```

Or `npm run build`, then `npm run preview`. Suggest the user try the
phrasings in `references/engine-limits.md`.

### 5. Verify

From anywhere, pass the Vexia root as the argument:

```
bash <skill-dir>/scripts/verify.sh ./vexia
```

It runs, in this order: `npm run build`, `npm run lint`, `npm test`,
`npm run test:coverage`, `npx playwright test`,
`(cd server && go test ./...)`, `(cd cli && cargo test)`,
`pytest scripts/`, `make -C cpp test`, `make -C c test`,
`(cd zig && zig build test)`. It exits non-zero when any check fails.
Expected counts on a clean tree: 218 unit tests, 38 E2E, 38 Go,
79 Rust, 54 Python, 36 C++ checks, 63 C checks, 15 Zig tests.

Report the table to the user exactly as printed. Never report a SKIP
as a PASS.

### 6. A real model (only when the user asks)

Explain that this is new work for the user, not a setting. They need
a server that implements `POST /turn` as described in
`references/turn-contract.md` and keeps the provider key on the
server side. Then they set `VITE_VEXIA_MODEL_PROVIDER=remote` and
`VITE_VEXIA_MODEL_BASE_URL` in `.env` (copy `.env.example`; `.env`
is git-ignored).

## Safety

- The two scripts read no environment variables (apart from looking
  up tools on `PATH`), collect nothing, and make no network calls of
  their own. `verify.sh` writes its logs to `verify-logs/` in the
  Vexia directory (not under `test-results/`, because Playwright
  wipes that folder when the E2E run starts). The checks it
  starts build into git-ignored folders there (`dist/`,
  `coverage/`, `cli/target/`, `c/build/`, `cpp/build/`,
  `zig/.zig-cache/`, `test-results/`, `playwright-report/`). The
  toolchains also use their normal per-user caches (npm, Cargo, Go,
  Zig), and the first `cargo test` downloads crates as noted in step 3.
- Vexia itself reads only these environment variables: the four
  `VITE_VEXIA_MODEL_*` settings, `VEXIA_DATA_DIR` (optional data
  path for the Rust and C++ tools), `PORT` (optional listen port for
  the Go server), and `PLAYWRIGHT_CHROMIUM_PATH` (optional browser
  override for tests and the Lighthouse script).
