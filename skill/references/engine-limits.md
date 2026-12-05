# What Vexia's scripted engine understands

Vexia's default engine (`src/agent/supervisor.ts` plus
`src/agent/workers.ts`) is a fixed keyword matcher, not a language
model. This page lists everything it reacts to — nothing more.

## The only facts it knows

- **Orders:** `ORD-1042` Aurora Headphones, $129.00, shipped ·
  `ORD-1043` Nimbus Keyboard, $89.00, delivered · `ORD-1044` Aurora
  Headphones, $129.00, already refunded
- **Customers:** Maya Chen (Growth) · Jonas Weber (Starter) ·
  Priya Nair (Scale)
- **Articles:** KB-1 Refund policy · KB-2 Order tracking · KB-3
  Cancelling a subscription

## How a message is routed

Matching is plain substring matching on the lower-cased message
(the handoff row uses whole words), so word order and grammar do not
matter — but synonyms outside the list below are not recognised. The
first matching row wins.

| The message contains | It goes to |
| --- | --- |
| `refund`, `money back`, `reimburse` | Refund |
| `order`, `track`, `where is`, `package`, `parcel`, `shipping`, `delivery`, `status` | Order tracking |
| `cancel` | Subscription |
| `human`, `escalate`, `real person`, or "agent" with a qualifier: `an agent`, `a real agent`, `live agent`, `another agent`, `support agent` | Escalation (handoff to a human) |
| none of the above, but a known order ID | Order tracking |
| anything else | Fallback: an honest refusal |

## Order IDs

An ID matches in any case: `ORD-1042`, `ord-1042`, `ord 1042`,
`ord1042`. The whole number is read, so `ORD-10421` is order 10421
(unknown), never `ORD-1042`; and `ord` must start a word (the "ord"
in "password 1234" is not an order prefix). A bare `1042` or `#1042`
matches too, but only when that number is one of the three demo
orders. Any other bare number is ignored.

When a message names an unknown prefixed ID (e.g. `ORD-2000`), the
rest of the message is still scanned for a known order; if none is
found, the reply says the unknown ID was not found and asks for a
valid order number.

## Customers

A customer is picked out when the message contains their first name
(`Maya`, `Jonas`, `Priya`). That is how subscription cancellation
knows whose subscription it is.

## Examples

| Message | What happens |
| --- | --- |
| `Where is order ORD-1042?` | Status + tracking number, order card |
| `ord-1042 status?` | Same as above |
| `What is the status of my package 1042?` | Same as above |
| `Refund order ORD-1043` | Refund prepared, waits for human approval |
| `money back for ORD-1043` | Same as above |
| `Refund order ORD-1044` | Refused: already refunded |
| `Cancel Maya's subscription` | Cancellation prepared, waits for approval |
| `Talk to a human` | Handoff; the input is disabled until **New conversation** is clicked (the handoff is simulated — nothing is sent to a real queue) |
| `I want to return my headphones` | Refused (no trigger word, no order ID) |
| `Can you help me with my purchase?` | Refused |
| `Where is order ORD-2000?` | "I could not find order ORD-2000 in this workspace, so I will not guess." then asks for the order number |
| `Where is order ORD-10421?` | Same: ORD-10421 is reported as not found (never mapped to ORD-1042) |
| `Is this agent any good?` | Refused, not a handoff ("agent" alone is not a trigger) |

## Quirks worth knowing

- `status` and `delivery` are tracking words, so `subscription status`
  goes to tracking, not to subscription.
- `order` is a tracking word and is checked before `cancel`, so
  `Please cancel my order ORD-1042` returns the order's tracking
  status — the cancel request is silently ignored (the engine cannot
  cancel orders; `cancel` only cancels subscriptions).
- One intent per message: the first matching row in the routing table
  decides.
- After a partial refund, the order stays in its status and only the
  remaining balance can be refunded; a second cancellation of the same
  subscription is refused.
