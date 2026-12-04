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

Matching is plain substring matching on the lower-cased message, so
word order and grammar do not matter — but synonyms outside the list
below are not recognised. The first matching row wins.

| The message contains | It goes to |
| --- | --- |
| `refund`, `money back`, `reimburse` | Refund |
| `order`, `track`, `where is`, `package`, `parcel`, `shipping`, `delivery`, `status` | Order tracking |
| `cancel` | Subscription |
| `human`, `agent`, `escalate` | Escalation (handoff to a human) |
| none of the above, but a known order ID | Order tracking |
| anything else | Fallback: an honest refusal |

## Order IDs

An ID matches in any case: `ORD-1042`, `ord-1042`, `ord 1042`,
`ord1042`. A bare `1042` or `#1042` matches too, but only when that
number is one of the three demo orders. Any other number is ignored.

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
| `Talk to a human` | Handoff; the input is disabled |
| `I want to return my headphones` | Refused (no trigger word, no order ID) |
| `Can you help me with my purchase?` | Refused |
| `Where is order ORD-2000?` | Tracking worker asks for a valid order number |

## Quirks worth knowing

- `status` and `delivery` are tracking words, so `subscription status`
  goes to tracking, not to subscription.
- `agent` is an escalation word, so `Is this agent any good?` hands
  off to a human.
- One intent per message: the first matching row in the routing table
  decides.
