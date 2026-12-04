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
  { words: ['human', 'agent', 'escalate'], intent: 'escalation' },
]

export function classifyIntent(text: string): WorkerName {
  const lower = text.toLowerCase()
  for (const { words, intent } of INTENT_TRIGGERS) {
    if (words.some((w) => lower.includes(w))) return intent
  }
  if (matchOrderId(text)) return 'tracking'
  return 'fallback'
}

/**
 * Find the order a message is about, if any. `ORD-1042`, `ord 1042`
 * and `ord1042` all match regardless of case. A bare number (`1042`,
 * `#1042`) also matches — but only when that number belongs to a real
 * demo order, so a random year or price never turns into an order.
 */
function matchOrderId(text: string): Order | undefined {
  const prefixed = text.match(/ord-?\s?(\d{4})/i)
  if (prefixed) return demoStore.orders.getOne(`ORD-${prefixed[1]}`)
  for (const found of text.matchAll(/(?:^|[^\d-])#?(\d{4})(?!\d)/g)) {
    const order = demoStore.orders.getOne(`ORD-${found[1]}`)
    if (order) return order
  }
  return undefined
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
  const turn = worker.handle({
    text,
    lower: text.toLowerCase(),
    order: matchOrderId(text),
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
