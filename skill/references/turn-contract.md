# The `POST /turn` contract (real-model backend)

The bundled Go server implements `/turn`. This page describes what
the web app sends, what it expects back, and how the operator enables
real-model mode with their own provider key.

## When the app calls `/turn`

The remote engine is used only when **both** of these are true:

- the provider is `remote` (`VITE_VEXIA_MODEL_PROVIDER=remote` in
  `.env`, or "Remote" on the Settings page), and
- `VITE_VEXIA_MODEL_API_KEY` is not empty.

Otherwise the scripted local engine answers.
`VITE_VEXIA_MODEL_BASE_URL` defaults to `http://localhost:8080`.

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

## Enabling the included backend

Set these variables in the Go server's environment, never in Vite:

```
VEXIA_MODEL_PROVIDER=anthropic # or openai-compatible
VEXIA_MODEL_API_KEY=<operator provider key>
VEXIA_MODEL_NAME=<provider model name>
VEXIA_TURN_TOKEN=<separate random browser token>
VEXIA_APPROVER_TOKEN=<separate random approver token>
# Optional: VEXIA_MODEL_BASE_URL, VEXIA_CORS_ORIGIN, and
# VEXIA_DATA_FILE=/path/to/turns.json for durable turn/action records
# Or set DATABASE_URL for Postgres records, scoped by
# VEXIA_WORKSPACE_ID (default: default)
# Multi-company mode: VEXIA_WORKSPACES_JSON maps workspace IDs to
# {"turnToken":"...","approverToken":"..."} credentials.
# Set VEXIA_WORKSPACES_DATA_FILE to a JSON map of workspace ID to
# orders/customers/articles; turns fail closed without workspace data
# VEXIA_WORKSPACE_DATA_FILE=/path/to/workspace.json to replace demo
# orders, customers, and articles with operator-supplied records
# Or set VEXIA_SHOPIFY_SHOP and VEXIA_SHOPIFY_ACCESS_TOKEN to load
# recent Shopify orders, customers, and shop policies at startup
```

Set `VITE_VEXIA_MODEL_API_KEY` in the web app only to the same
`VEXIA_TURN_TOKEN`. The provider key remains server-side.

Remote turns may include a validated `worker`, order-card
`generative` block, `requiresApproval`, and `pendingAction`. The
server canonicalizes order cards from its own data and forces every
pending action to remain pending until human approval.
- The base URL can come from the Settings page (stored in this
  browser) when `VITE_VEXIA_MODEL_BASE_URL` is not set. If an API key
  is set in the environment, whatever URL is typed there receives the
  Bearer <redacted> — set the base URL in `.env` to pin it.
- A non-2xx status, a network error, or an invalid body appears in
  the chat as an error message.


## Deployment

Build and run the Go server with Docker Compose from the repository
root: `docker compose up --build`. Secrets come from the host
environment; never commit them. Turn and approval records persist in
the `vexia-data` volume at `/data/turns.json`.
