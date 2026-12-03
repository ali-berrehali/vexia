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

export function classifyIntent(text: string): WorkerName {
  const lower = text.toLowerCase()
  if (lower.includes('refund')) return 'refund'
  if (lower.includes('order') || lower.includes('track') || lower.includes('where is')) return 'tracking'
  if (lower.includes('cancel')) return 'subscription'
  if (lower.includes('human') || lower.includes('agent') || lower.includes('escalate')) return 'escalation'
  return 'fallback'
}

function matchOrderId(text: string): Order | undefined {
  const match = text.match(/ord-?\s?(\d{4})/i)
  if (!match) return undefined
  return demoStore.orders.getOne(`ORD-${match[1]}`)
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
