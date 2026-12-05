# The `POST /turn` contract (real-model backend)

No `/turn` backend ships with Vexia. This page describes what the
web app sends and what it expects back — taken from
`src/agent/model.ts` and `src/agent/types.ts` — so the buyer can
build one.

## When the app calls `/turn`

The remote engine is used only when **both** of these are true:

- the provider is `remote` (`VITE_VEXIA_MODEL_PROVIDER=remote` in
  `.env`, or "Remote" on the Settings page), and
- `VITE_VEXIA_MODEL_API_KEY` is not empty.

Otherwise the scripted local engine answers.
`VITE_VEXIA_MODEL_BASE_URL` defaults to `http://localhost:8787`.

**About the key:** the app sends `VITE_VEXIA_MODEL_API_KEY` as a
Bearer token, and Vite bakes it into the public JS bundle. Never set
it to a real provider key. Set it to a token your own proxy checks,
and keep the provider key on the proxy server.

## Request

```
POST {BASE_URL}/turn
Content-Type: application/json
Authorization: Bearer {VITE_VEXIA_MODEL_API_KEY}

{ "prompt": "<the user's message>", "model": "<VITE_VEXIA_MODEL_NAME or the Settings value>" }
```

The browser calls it directly, so a backend on another origin has to
allow CORS from the app's origin.

## Response (HTTP 200, JSON)

```json
{
  "answer": "string: the reply shown to the user",
  "grounded": true,
  "citations": [{ "id": "KB-1", "kind": "article", "title": "Refund policy" }],
  "trace": [{ "kind": "answer", "label": "Draft answer", "detail": "..." }],
  "tools": [{ "tool": "lookupOrder", "args": { "orderId": "ORD-1042" }, "result": "..." }],
  "explanation": "string: shown as 'Why this answer'",
  "escalated": false
}
```

Validation (`parseRemoteTurn` in `src/agent/validate.ts`): `answer`
and `explanation` have to be strings, `grounded` and `escalated` have
to be booleans, and `citations`, `trace`, and `tools` have to be
arrays **whose every element has the shape and enum values listed
below** (strings where strings belong, a known `kind` / `tool`,
string-valued `args`). One bad element rejects the whole reply. A
rejected reply shows up in the chat as an error; it is never rendered,
and the app never quietly falls back to the demo engine.

The request is aborted after **20 seconds** (including reading the
body); the chat shows a timeout error, and while a turn is in flight
the input and Send are disabled.

Field values the UI uses (and validation enforces):

- `citations[].kind`: `article` | `order` | `customer` | `policy`
- `trace[].kind`: `intent` | `supervisor` | `retrieve` | `tool` |
  `guardrail` | `answer` | `handoff`
- `tools[].tool`: `lookupOrder` | `lookupCustomer` | `getPolicy` |
  `draftReply` | `escalate`; `args` is a string-to-string map

## What remote turns cannot do yet

- `parseRemoteTurn` keeps only the fields above. A remote turn is
  always labelled with the `fallback` (General) worker, and any
  `generative`, `requiresApproval`, or `pendingAction` fields are
  dropped. So remote turns show **no order card and no approval
  gate**. Supporting those means extending `parseRemoteTurn` in
  `src/agent/validate.ts`.
- The base URL can come from the Settings page (stored in this
  browser) when `VITE_VEXIA_MODEL_BASE_URL` is not set. If an API key
  is set in the environment, whatever URL is typed there receives the
  Bearer <redacted> — set the base URL in `.env` to pin it.
- A non-2xx status, a network error, or an invalid body appears in
  the chat as an error message.
