# End-to-end tests — Vexia, Phase 5

Playwright tests against the real production build, in real Chromium
(the cached full-Chromium binary, never downloaded). Every scenario
exercises a real app flow — no placeholders.

## Running them

```sh
npm run build
npx playwright test            # all specs (starts vite preview on :4174 itself)
npx playwright test e2e/flows.spec.ts
npx playwright test e2e/a11y.spec.ts
```

`playwright.config.ts` serves the production build with
`npm run preview -- --port 4174 --strictPort` (`reuseExistingServer:
true`, one worker). The browser is the Chromium Playwright installed
(`npx playwright install chromium`, once). To run the suite against
another Chromium or Chrome binary, set
`PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`. The voice-failure
scenarios do not depend on a real recogniser: they install a stub
that refuses (`withFailingRecogniser` in `e2e/helpers.ts`), because
browsers disagree here — some Chromium builds refuse the request,
while Playwright's headless shell accepts it and stays listening.
Each test gets a fresh browser context, so localStorage
(checkpoints, settings) never leaks between tests.

## Scenarios

### `e2e/flows.spec.ts` — agent workspace (15)

| # | Scenario |
| - | -------- |
| 1 | Agent page loads with stats, seed messages, and suggestions |
| 2 | Tracking question: grounded answer with citations and a visible trace (order card, `lookupOrder`, worker, "Why this answer") |
| 3 | Refund policy question without an order number asks for it and cites KB-1 |
| 4 | Ungrounded question is refused honestly, with the "Not grounded" notice |
| 5 | Suggestion chip sends the question and gets a grounded answer |
| 6 | Refund above the limit pauses for approval, then approval executes it (card, paused notice, disabled input, "Refunded" order card) |
| 7 | Rejecting a refund leaves the order unchanged |
| 8 | Partial refund: editing the amount approves only the edited amount ($50.00 of $89.00) |
| 9 | Refund of an already-refunded order (ORD-1044) is refused, with no approval card |
| 10 | Order-card Refund button routes through the approval gate |
| 11 | Subscription cancellation pauses for approval, then approval executes it |
| 12 | Asking for a human hands the conversation off and disables the input |
| 13 | Voice input fails gracefully when the recogniser refuses (the test stubs the refusal; alert "Voice input failed", chat still works) |
| 14 | Read-aloud control is offered on agent replies |
| 15 | Approved refund survives a reload: the checkpoint restores the conversation and the order stays refunded |

### `e2e/settings.spec.ts` — settings (7)

| # | Scenario |
| - | -------- |
| 1 | Settings page loads with the defaults (limit $0, local engine, key not set) |
| 2 | Changing the refund limit saves and persists across a reload |
| 3 | A saved refund limit is honoured: a refund within it ($89.00 under $100) skips the approval gate |
| 4 | A refund above the saved limit ($129.00 over $100) still pauses for approval |
| 5 | An invalid refund limit is rejected and the old value stays |
| 6 | Reset to defaults restores the $0 refund limit |
| 7 | Renaming the workspace saves and persists |

### `e2e/history.spec.ts` — conversations, playbooks, analytics (8)

| # | Scenario |
| - | -------- |
| 1 | Conversations list shows all three; the outcome filter narrows it to the one handed-off conversation |
| 2 | Replaying CONV-301 shows its transcript, trace, and co-pilot |
| 3 | Co-pilot: accepting a suggested reply fills the human reply box, then sends it |
| 4 | A handed-off conversation (CONV-302) can be marked as resolved |
| 5 | Playbook dry-run shows the simulated trace before anything goes live (SIMULATION badge, tools, guardrails, expected answer) |
| 6 | Creating a playbook adds it to the list with a saved-version toast |
| 7 | Analytics shows the computed sample and the CSV export has all 30 rows (header + 30) |
| 8 | Experiments: adding a candidate version makes the A/B run show results and a verdict |

### `e2e/a11y.spec.ts` — real-browser WCAG 2.2 AA audit (8 checks)

Axe-core in real Chromium (tags `wcag2a`, `wcag2aa`, `wcag21a`,
`wcag21aa`, `wcag22a`, `wcag22aa`) across: the agent workspace, the
agent workspace with the approval card open, the agent workspace with
an ungrounded answer and a voice error, the conversations list, a
conversation replay with trace and co-pilot open, the playbooks list
and a dry-run result, analytics, and settings. All 8 checks pass with
**0 violations** — see `docs/A11Y.md` for what the audit found and
fixed.

## Helpers

`e2e/helpers.ts` — `askAgent(page, text)` (fills the chat input and
sends), `conversation(page)` (the agent conversation region),
`toast(page)` (the toast live region), and `withRefundLimit(page,
cents)` (seeds workspace settings in localStorage before the app
loads, so a test can run with a chosen auto-approval limit).
