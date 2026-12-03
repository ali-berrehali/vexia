import { formatAmount } from './demo'
import { demoStore } from '../data/store'
import type { AgentTurn, TraceStep } from './types'

/**
 * Deterministic demo engine — the agent loop, offline, with no network
 * calls and no API keys. It mirrors the production loop's shape
 * (intent → retrieve → tool → guardrail → answer) so the UI, trace,
 * citations and refusal behaviour are real, while the reasoning is
 * rule-based. A remote model engine plugs into the same `AgentTurn`
 * contract in a later phase.
 *
 * Grounding rule: every factual claim must come from the demo dataset.
 * A question with no grounding is refused honestly, never answered
 * from invented facts.
 */

/**
 * The engine reads its records through the typed data provider
 * (src/data/store.ts), which is seeded from the demo dataset — the
 * engine itself stays a pure, deterministic function of the prompt.
 * Its public contract is unchanged: runAgentTurn(prompt) returns an
 * AgentTurn with the same answers, citations, traces, and refusal
 * behaviour as Phase 1.
 */

function matchOrderId(text: string) {
  const match = text.match(/ord-?\s?(\d{4})/i)
  if (!match) return undefined
  return demoStore.orders.getOne(`ORD-${match[1]}`)
}

function matchCustomer(text: string) {
  const lower = text.toLowerCase()
  return demoStore.customers.list().find((c) => lower.includes(c.name.toLowerCase().split(' ')[0]))
}

export function runAgentTurn(prompt: string): AgentTurn {
  const REFUND_POLICY = demoStore.articles.getOne('KB-1')!
  const TRACKING_ARTICLE = demoStore.articles.getOne('KB-2')!
  const CANCEL_ARTICLE = demoStore.articles.getOne('KB-3')!
  const text = prompt.trim()
  const lower = text.toLowerCase()
  const trace: TraceStep[] = [
    { kind: 'intent', label: 'Understand intent', detail: `Classified the message: "${text.slice(0, 80)}"` },
  ]

  // Refund questions — grounded in the refund policy + the order record.
  if (lower.includes('refund')) {
    const order = matchOrderId(text)
    trace.push({
      kind: 'retrieve',
      label: 'Retrieve policy',
      detail: 'Fetched KB-1 Refund policy from the knowledge base.',
    })
    if (!order) {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: missing order',
        detail: 'A refund needs an order number. Asked for it instead of guessing.',
      })
      return {
        answer:
          'I can help with a refund. Refunds are possible within 30 days of delivery and take 3–5 business days. Which order number is it — for example ORD-1042?',
        grounded: true,
        citations: [{ id: 'KB-1', kind: 'article', title: REFUND_POLICY.title }],
        trace,
        tools: [],
        explanation:
          'The refund policy (KB-1) covers the rules, but no order was identified, so the agent asked for the order number instead of inventing a refund.',
        escalated: false,
      }
    }
    trace.push({
      kind: 'tool',
      label: 'lookupOrder',
      detail: `Called lookupOrder with orderId=${order.id}.`,
    })
    if (order.status === 'refunded') {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: already refunded',
        detail: 'The order is already refunded; a second refund is not allowed.',
      })
      return {
        answer: `Order ${order.id} (${order.item}, ${formatAmount(order.amountCents)}) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?`,
        grounded: true,
        citations: [
          { id: order.id, kind: 'order', title: `${order.item} — ${order.status}` },
          { id: 'KB-1', kind: 'article', title: REFUND_POLICY.title },
        ],
        trace,
        tools: [
          {
            tool: 'lookupOrder',
            args: { orderId: order.id },
            result: `Order ${order.id}: ${order.item}, ${formatAmount(order.amountCents)}, status refunded.`,
          },
        ],
        explanation: `The order record (${order.id}) shows status "refunded" and the policy (KB-1) forbids a second refund, so the agent refused the action and offered a handoff.`,
        escalated: false,
      }
    }
    trace.push({
      kind: 'answer',
      label: 'Draft answer',
      detail: 'Composed the refund confirmation from the order record and KB-1.',
    })
    return {
      answer: `I can refund order ${order.id} (${order.item}, ${formatAmount(order.amountCents)}). The refund goes to the original payment method within 3–5 business days. Shall I issue it?`,
      grounded: true,
      citations: [
        { id: order.id, kind: 'order', title: `${order.item} — ${order.status}` },
        { id: 'KB-1', kind: 'article', title: REFUND_POLICY.title },
      ],
      trace,
      tools: [
        {
          tool: 'lookupOrder',
          args: { orderId: order.id },
          result: `Order ${order.id}: ${order.item}, ${formatAmount(order.amountCents)}, status ${order.status}.`,
        },
      ],
      explanation: `The amount and status came from the order record (${order.id}); the 3–5 business day window came from the refund policy (KB-1).`,
      escalated: false,
    }
  }

  // Order status / tracking questions.
  if (lower.includes('order') || lower.includes('track') || lower.includes('where is')) {
    const order = matchOrderId(text)
    trace.push({
      kind: 'retrieve',
      label: 'Retrieve tracking article',
      detail: 'Fetched KB-2 Order tracking from the knowledge base.',
    })
    if (!order) {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: missing order',
        detail: 'Tracking needs an order number. Asked for it instead of guessing.',
      })
      return {
        answer:
          'I can track an order for you — I need its order number, for example ORD-1042. What is the order number?',
        grounded: true,
        citations: [{ id: 'KB-2', kind: 'article', title: TRACKING_ARTICLE.title }],
        trace,
        tools: [],
        explanation:
          'Tracking (KB-2) requires an order number, and none was given, so the agent asked for it instead of inventing a status.',
        escalated: false,
      }
    }
    trace.push({
      kind: 'tool',
      label: 'lookupOrder',
      detail: `Called lookupOrder with orderId=${order.id}.`,
    })
    trace.push({
      kind: 'answer',
      label: 'Draft answer',
      detail: 'Composed the status from the order record and KB-2.',
    })
    return {
      answer: `Order ${order.id} (${order.item}) is ${order.status}. Tracking number ${order.tracking}.`,
      grounded: true,
      citations: [
        { id: order.id, kind: 'order', title: `${order.item} — ${order.status}` },
        { id: 'KB-2', kind: 'article', title: TRACKING_ARTICLE.title },
      ],
      trace,
      tools: [
        {
          tool: 'lookupOrder',
          args: { orderId: order.id },
          result: `Order ${order.id}: ${order.item}, status ${order.status}, tracking ${order.tracking}.`,
        },
      ],
      explanation: `The status and tracking number came from the order record (${order.id}); the tracking explanation came from KB-2.`,
      escalated: false,
    }
  }

  // Subscription cancellation.
  if (lower.includes('cancel')) {
    const customer = matchCustomer(text)
    trace.push({
      kind: 'retrieve',
      label: 'Retrieve policy',
      detail: 'Fetched KB-3 Cancelling a subscription from the knowledge base.',
    })
    if (customer) {
      trace.push({
        kind: 'tool',
        label: 'lookupCustomer',
        detail: `Called lookupCustomer with customerId=${customer.id}.`,
      })
    }
    trace.push({
      kind: 'answer',
      label: 'Draft answer',
      detail: 'Composed the cancellation answer from KB-3 and the customer record.',
    })
    return {
      answer: customer
        ? `${customer.name} is on the ${customer.plan} plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. Shall I start the cancellation?`
        : 'A subscription can be cancelled at any time from Settings → Billing. It stays active until the end of the current billing period, with no partial-period refund. Which account should I cancel it for?',
      grounded: true,
      citations: [
        { id: 'KB-3', kind: 'article', title: CANCEL_ARTICLE.title },
        ...(customer
          ? [{ id: customer.id, kind: 'customer' as const, title: `${customer.name} — ${customer.plan} plan` }]
          : []),
      ],
      trace,
      tools: customer
        ? [
            {
              tool: 'lookupCustomer',
              args: { customerId: customer.id },
              result: `Customer ${customer.id}: ${customer.name}, plan ${customer.plan}.`,
            },
          ]
        : [],
      explanation: 'The cancellation rules came from KB-3; the plan name came from the customer record when one was identified.',
      escalated: false,
    }
  }

  // Escalation requests.
  if (lower.includes('human') || lower.includes('agent') || lower.includes('escalate')) {
    trace.push({
      kind: 'handoff',
      label: 'Escalate to human',
      detail: 'Customer asked for a human. Handing off with the full trace attached.',
    })
    return {
      answer:
        'Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.',
      grounded: true,
      citations: [],
      trace,
      tools: [{ tool: 'escalate', args: { reason: 'customer request' }, result: 'Conversation queued for a human agent.' }],
      explanation: 'The customer explicitly asked for a human, so the agent escalated with the conversation history attached.',
      escalated: true,
    }
  }

  // No grounding — refuse honestly.
  trace.push({
    kind: 'guardrail',
    label: 'Guardrail: no grounding',
    detail: 'No knowledge article, order, or customer record matches this question.',
  })
  return {
    answer:
      'I do not have workspace data on that, so I will not guess. I can help with orders, refunds, and subscriptions — or I can hand you to a human agent.',
    grounded: false,
    citations: [],
    trace,
    tools: [],
    explanation:
      'Nothing in the knowledge base or the workspace records covers this question, so the agent refused rather than inventing an answer.',
    escalated: false,
  }
}
