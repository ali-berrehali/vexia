import { demoStore } from '../data/store'
import {
  escalationWorker,
  fallbackWorker,
  refundWorker,
  subscriptionWorker,
  trackingWorker,
  type Worker,
} from './workers'
import type { AgentTurn, Customer, Order, TraceStep, WorkerName } from './types'

/**
 * Supervisor (Phase 3). One router classifies the intent and delegates
 * to a specialised worker with a restricted tool set. The trace records
 * both the classification and the delegation, so every turn shows
 * which worker handled it and which tools that worker was allowed to
 * use. Classification precedence matches the Phase 1 engine exactly
 * (refund → tracking → subscription → escalation → fallback), so
 * existing answers, citations, and refusal behaviour are unchanged.
 */

const WORKERS: Record<WorkerName, Worker> = {
  refund: refundWorker,
  tracking: trackingWorker,
  subscription: subscriptionWorker,
  escalation: escalationWorker,
  fallback: fallbackWorker,
}

/**
 * The classifier is a fixed word list, not a model. It scans the
 * message for trigger phrases in the order below; the first match
 * decides the worker. A message that only names a known order (no
 * trigger phrase at all) still counts as a tracking question. When
 * nothing matches, the fallback worker refuses honestly.
 */
const INTENT_TRIGGERS: Array<{ words: string[]; intent: WorkerName }> = [
  { words: ['refund', 'money back', 'reimburse'], intent: 'refund' },
  { words: ['order', 'track', 'where is', 'package', 'parcel', 'shipping', 'delivery', 'status'], intent: 'tracking' },
  { words: ['cancel'], intent: 'subscription' },
]

/**
 * A handoff has to be asked for outright: "human", "escalate", "real
 * person", or "agent" next to a qualifier ("a real agent", "an agent",
 * "live agent"). The bare word "agent" ("Is this agent any good?")
 * does not hand the conversation over.
 */
const HANDOFF_PATTERN = /\b(?:humans?|escalate|real person|(?:a|an|another|real|live|support) agent)\b/i

export function classifyIntent(text: string): WorkerName {
  const lower = text.toLowerCase()
  for (const { words, intent } of INTENT_TRIGGERS) {
    if (words.some((w) => lower.includes(w))) return intent
  }
  if (HANDOFF_PATTERN.test(text)) return 'escalation'
  if (matchOrderId(text).order) return 'tracking'
  return 'fallback'
}

/**
 * Find the order a message is about, if any. `ORD-1042`, `ord 1042`
 * and `ord1042` all match regardless of case; the full number is
 * read, so `ORD-10421` means order 10421 (unknown) and never folds
 * onto `ORD-1042`. `ord` has to start a word, so "password 1234"
 * is not an order id. A bare number (`1042`, `#1042`) also matches —
 * but only when that number belongs to a real demo order, so a random
 * year or price never turns into an order. An unknown prefixed id does
 * not stop the search: the rest of the message is still scanned, and
 * the first unknown prefixed id is reported so the worker can say it
 * was not found instead of guessing.
 */
export function matchOrderId(text: string): { order?: Order; unknownId?: string } {
  let unknownId: string | undefined
  for (const hit of text.matchAll(/\bord-?\s?(\d+)/gi)) {
    const id = `ORD-${hit[1]}`
    const order = demoStore.orders.getOne(id)
    if (order) return { order }
    unknownId ??= id
  }
  for (const hit of text.matchAll(/(?:^|[^\d-])#?(\d{4})(?!\d)/g)) {
    const order = demoStore.orders.getOne(`ORD-${hit[1]}`)
    if (order) return { order }
  }
  return { unknownId }
}

function matchCustomer(text: string): Customer | undefined {
  const lower = text.toLowerCase()
  return demoStore.customers.list().find((c) => lower.includes(c.name.toLowerCase().split(' ')[0]))
}

export function routeTurn(prompt: string): AgentTurn {
  const text = prompt.trim()
  const workerName = classifyIntent(text)
  const worker = WORKERS[workerName]
  const trace: TraceStep[] = [
    { kind: 'intent', label: 'Understand intent', detail: `Classified the message: "${text.slice(0, 80)}"` },
  ]
  const { order, unknownId } = matchOrderId(text)
  const turn = worker.handle({
    text,
    lower: text.toLowerCase(),
    order,
    unknownOrderId: unknownId,
    customer: matchCustomer(text),
    trace,
  })
  // The supervisor step sits right after the intent step: the trace
  // always opens with the intent, as in Phases 1–2.
  turn.trace.splice(1, 0, {
    kind: 'supervisor',
    label: `Supervisor: ${worker.label} worker`,
    detail: `Delegated to the ${worker.label} worker. Restricted tools: ${worker.tools.length > 0 ? worker.tools.join(', ') : 'none'}.`,
  })
  return turn
}
