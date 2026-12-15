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

{
  "prompt": "<the user's message>",
  "model": "<VITE_VEXIA_MODEL_NAME or the Settings value>",
  "history": [
    { "role": "user", "text": "Where is ORD-1043?" },
    { "role": "agent", "text": "It was delivered on 2 December." }
  ]
}
```

`history` is optional: the last messages of the conversation (at most
12 entries, `user` or `agent`, up to 2,000 characters each), so the
model can follow up on "yes, refund it". The prompt is 1 to 4,000
characters. The server sends them to the provider as a real
multi-turn conversation.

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
VEXIA_APPROVER_TOKEN=<a different random token, never shipped to the browser>
# Cost guard (recommended for any public deployment):
# VEXIA_RATE_PER_MIN=30        turns per minute per caller (default 30)
# VEXIA_DAILY_TURN_LIMIT=500   model calls per workspace per UTC day (default: no cap)
# VEXIA_TRUST_PROXY=1          behind Render/Fly/a load balancer: rate-limit by the
#                              proxy's X-Forwarded-For entry instead of the proxy IP
# VEXIA_CONTEXT_MODE=full      only behind your own login: show the model every record
# VEXIA_SHOPIFY_REFRESH_MINUTES=15  reload Shopify data on a timer (minimum 5)
# VEXIA_MODEL_USER_AGENT=...   only if a gateway insists on a specific client id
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
# (expiring tokens: VEXIA_SHOPIFY_CLIENT_ID, VEXIA_SHOPIFY_CLIENT_SECRET,
# and VEXIA_SHOPIFY_REFRESH_TOKEN instead of the access token)
```

## Security model (read before deploying publicly)

The browser token is **public**: Vite bakes it into the JavaScript
bundle, so anyone who opens the app can read it and call `/turn`.
The server is built for that:

- **Each turn sees only what the conversation names.** The model gets
  the policies, plus the orders whose number appears in the chat (at
  most 5 per turn) and their customers (name and plan, never email).
  "List every order" gets nothing to list. Validation uses the same
  scoped data, so the model cannot cite, show, or prepare an action
  for any other record. `VEXIA_CONTEXT_MODE=full` turns this off; use
  it only when the app sits behind your own login.
- **Order numbers are the customer's proof of ownership.** Anyone who
  knows an order number can ask about that order, as on most
  storefront "track my order" pages. If that is not acceptable for
  your store, put the app behind a login.
- **Approvals need their own token.** `/api/actions` accepts only
  `VEXIA_APPROVER_TOKEN`, which must differ from the turn token (the
  server refuses to start otherwise). Without it the approval API is
  closed. Never put the approver token in a `VITE_*` variable.
- **Spend is capped.** Set `VEXIA_DAILY_TURN_LIMIT` on any public
  deployment; also set `VEXIA_TRUST_PROXY=1` behind a hosting proxy
  so the per-minute limit applies per visitor.
- **Approving records a decision; it never moves money.** In
  real-model mode the app tells the human to issue the refund or
  cancellation in their store admin.

**Shopify expiring tokens.** Each startup (and each timed refresh)
exchanges `VEXIA_SHOPIFY_REFRESH_TOKEN` for a one-hour access token.
Shopify keeps that refresh token usable for up to 30 days after its
first use, as long as the replacement it returns is never used, and
never past its 90-day lifetime. Vexia deliberately ignores the
replacement, so put a fresh refresh token in the server environment
at least every 30 days or startup will fail with a Shopify error.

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
