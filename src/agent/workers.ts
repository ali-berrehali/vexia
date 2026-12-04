import { formatAmount } from './demo'
import { demoStore } from '../data/store'
import { createCancelAction, createRefundAction, refundedCents, remainingRefundCents } from './approval'
import { loadSettings } from './settings'
import type { AgentTurn, Customer, Order, ToolName, TraceStep, WorkerName } from './types'

/**
 * Specialised workers (Phase 3). Each worker handles one kind of
 * turn and may only use the tools in its restricted set — a refund
 * worker cannot look up a customer, a tracking worker cannot draft
 * a reply. The supervisor (src/agent/supervisor.ts) classifies the
 * intent and delegates; the workers below are the same deterministic
 * logic the Phase 1 engine used, split by responsibility.
 *
 * Grounding rule (unchanged): every factual claim must come from the
 * demo dataset. A question with no grounding is refused honestly,
 * never answered from invented facts.
 */

export interface WorkerContext {
  text: string
  lower: string
  order?: Order
  /** A prefixed order id from the message that matches no demo order. */
  unknownOrderId?: string
  customer?: Customer
  trace: TraceStep[]
}

/** Prefix used when the message named an order id that does not exist: "I could not find order ORD-2000. ". */
function unknownOrderNote(unknownOrderId?: string): string {
  return unknownOrderId ? `I could not find order ${unknownOrderId} in this workspace, so I will not guess. ` : ''
}

export interface Worker {
  name: WorkerName
  label: string
  /** The only tools this worker may call. */
  tools: ToolName[]
  handle(ctx: WorkerContext): AgentTurn
}

function article(id: string) {
  return demoStore.articles.getOne(id)!
}

export const refundWorker: Worker = {
  name: 'refund',
  label: 'Refund',
  tools: ['lookupOrder', 'getPolicy'],
  handle({ order, unknownOrderId, trace }: WorkerContext): AgentTurn {
    const REFUND_POLICY = article('KB-1')
    trace.push({
      kind: 'retrieve',
      label: 'Retrieve policy',
      detail: 'Fetched KB-1 Refund policy from the knowledge base.',
    })
    if (!order) {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: missing order',
        detail: unknownOrderId
          ? `${unknownOrderId} matches no order record. Asked for a valid order number instead of guessing.`
          : 'A refund needs an order number. Asked for it instead of guessing.',
      })
      return {
        answer: `${unknownOrderNote(unknownOrderId)}I can help with a refund. Refunds are possible within 30 days of delivery and take 3–5 business days. Which order number is it — for example ORD-1042?`,
        grounded: true,
        citations: [{ id: 'KB-1', kind: 'article', title: REFUND_POLICY.title }],
        trace,
        tools: [],
        explanation:
          'The refund policy (KB-1) covers the rules, but no order was identified, so the agent asked for the order number instead of inventing a refund.',
        escalated: false,
        worker: 'refund',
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
        worker: 'refund',
        generative: { type: 'order-card', order },
      }
    }
    // Auto-approval (Phase 4 settings): refunds at or below the
    // workspace limit skip the approval gate. The worker never
    // executes anything itself — it marks the action as not needing
    // approval, and the chat executes it at once (see ChatPanel).
    // A dry-run or a co-pilot draft therefore never issues a refund.
    const settings = loadSettings()
    // Only what is left on the order can be refunded now: a partial
    // refund earlier in the conversation shrinks the next one.
    const leftToRefund = remainingRefundCents(order)
    const refundedSoFar = refundedCents(order)
    const amountLabel =
      refundedSoFar > 0
        ? `${formatAmount(leftToRefund)} remaining of ${formatAmount(order.amountCents)}; ${formatAmount(refundedSoFar)} was already refunded`
        : formatAmount(order.amountCents)
    const autoApproved = settings.refundApprovalLimitCents > 0 && leftToRefund <= settings.refundApprovalLimitCents
    if (autoApproved) {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: auto-approved',
        detail: `The refund of ${formatAmount(leftToRefund)} is within the workspace auto-approval limit of ${formatAmount(settings.refundApprovalLimitCents)}, so it skips the approval gate.`,
      })
    }
    trace.push({
      kind: 'answer',
      label: 'Draft answer',
      detail: 'Composed the refund confirmation from the order record and KB-1.',
    })
    return {
      answer: autoApproved
        ? `I can refund order ${order.id} (${order.item}, ${amountLabel}). The refund goes to the original payment method within 3–5 business days. This refund is within the workspace auto-approval limit (${formatAmount(settings.refundApprovalLimitCents)}), so it will be issued automatically.`
        : `I can refund order ${order.id} (${order.item}, ${amountLabel}). The refund goes to the original payment method within 3–5 business days. I have prepared the refund — a human needs to approve it before it is issued.`,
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
      explanation: autoApproved
        ? `The amount and status came from the order record (${order.id}); the 3–5 business day window came from the refund policy (KB-1). The refund was within the auto-approval limit, so it skips the approval gate.`
        : `The amount and status came from the order record (${order.id}); the 3–5 business day window came from the refund policy (KB-1).`,
      escalated: false,
      worker: 'refund',
      generative: { type: 'order-card', order },
      requiresApproval: !autoApproved,
      pendingAction: createRefundAction(order),
    }
  },
}

export const trackingWorker: Worker = {
  name: 'tracking',
  label: 'Order tracking',
  tools: ['lookupOrder'],
  handle({ order, unknownOrderId, trace }: WorkerContext): AgentTurn {
    const TRACKING_ARTICLE = article('KB-2')
    trace.push({
      kind: 'retrieve',
      label: 'Retrieve tracking article',
      detail: 'Fetched KB-2 Order tracking from the knowledge base.',
    })
    if (!order) {
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: missing order',
        detail: unknownOrderId
          ? `${unknownOrderId} matches no order record. Asked for a valid order number instead of guessing.`
          : 'Tracking needs an order number. Asked for it instead of guessing.',
      })
      return {
        answer: `${unknownOrderNote(unknownOrderId)}I can track an order for you — I need its order number, for example ORD-1042. What is the order number?`,
        grounded: true,
        citations: [{ id: 'KB-2', kind: 'article', title: TRACKING_ARTICLE.title }],
        trace,
        tools: [],
        explanation:
          'Tracking (KB-2) requires an order number, and none was given, so the agent asked for it instead of inventing a status.',
        escalated: false,
        worker: 'tracking',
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
    const refundedSoFar = refundedCents(order)
    const refundNote =
      order.status !== 'refunded' && refundedSoFar > 0
        ? ` ${formatAmount(refundedSoFar)} of ${formatAmount(order.amountCents)} has been refunded so far.`
        : ''
    return {
      answer: `Order ${order.id} (${order.item}) is ${order.status}. Tracking number ${order.tracking}.${refundNote}`,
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
      worker: 'tracking',
      generative: { type: 'order-card', order },
    }
  },
}

export const subscriptionWorker: Worker = {
  name: 'subscription',
  label: 'Subscription',
  tools: ['lookupCustomer', 'getPolicy'],
  handle({ customer, trace }: WorkerContext): AgentTurn {
    const CANCEL_ARTICLE = article('KB-3')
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
    // Cancellation approval (Phase 4 settings): when the workspace
    // does not require an approval for cancellations, the action is
    // marked as not needing one and the chat executes it at once.
    // The worker itself never executes anything.
    const settings = loadSettings()
    const needsApproval = settings.requireApprovalForCancellation
    if (customer?.subscriptionCancelled) {
      // The cancellation already ran earlier in this conversation, so
      // there is nothing new to prepare — say so and stop here.
      trace.push({
        kind: 'guardrail',
        label: 'Guardrail: already cancelled',
        detail: 'The subscription was already cancelled; a second cancellation is not prepared.',
      })
      return {
        answer: `${customer.name}'s ${customer.plan} plan was already cancelled. It stays active until the end of the current billing period, then ends — there is nothing left to cancel.`,
        grounded: true,
        citations: [
          { id: 'KB-3', kind: 'article', title: CANCEL_ARTICLE.title },
          { id: customer.id, kind: 'customer', title: `${customer.name} — ${customer.plan} plan (cancelled)` },
        ],
        trace,
        tools: [
          {
            tool: 'lookupCustomer',
            args: { customerId: customer.id },
            result: `Customer ${customer.id}: ${customer.name}, plan ${customer.plan}, cancellation already scheduled.`,
          },
        ],
        explanation: 'The customer record shows the cancellation was already executed, so no second cancellation was prepared.',
        escalated: false,
        worker: 'subscription',
      }
    }
    return {
      answer: customer
        ? `${customer.name} is on the ${customer.plan} plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund.${needsApproval ? ' I have prepared the cancellation — a human needs to approve it before it takes effect.' : ' I have prepared the cancellation — the workspace does not require a human approval for cancellations, so it will take effect automatically.'}`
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
      worker: 'subscription',
      ...(customer ? { requiresApproval: needsApproval, pendingAction: createCancelAction(customer) } : {}),
    }
  },
}

export const escalationWorker: Worker = {
  name: 'escalation',
  label: 'Escalation',
  tools: ['escalate'],
  handle({ trace }: WorkerContext): AgentTurn {
    trace.push({
      kind: 'handoff',
      label: 'Escalate to human',
      detail: 'Customer asked for a human. Marked the conversation for a human handoff (simulated in this demo: no support queue is connected).',
    })
    return {
      answer:
        'Of course — I am handing this conversation to a human agent now.',
      grounded: true,
      citations: [],
      trace,
      tools: [{ tool: 'escalate', args: { reason: 'customer request' }, result: 'Conversation marked for a human handoff (demo: no support queue is connected).' }],
      explanation: 'The customer explicitly asked for a human, so the agent marked the conversation for a handoff. In this demo nothing is sent to a real support queue.',
      escalated: true,
      worker: 'escalation',
    }
  },
}

export const fallbackWorker: Worker = {
  name: 'fallback',
  label: 'General',
  tools: [],
  handle({ trace }: WorkerContext): AgentTurn {
    trace.push({
      kind: 'guardrail',
      label: 'Guardrail: no grounding',
      detail: 'No knowledge article, order, or customer record matches this question.',
    })
    // Escalate ungrounded turns (Phase 4 settings): when the
    // workspace is set that way, a question with no grounding is
    // handed to a human instead of ending with a refusal.
    const settings = loadSettings()
    if (settings.escalateOnUngrounded) {
      trace.push({
        kind: 'handoff',
        label: 'Escalate to human',
        detail: 'No grounding for this question, and the workspace escalates ungrounded turns. Marked the conversation for a human handoff (simulated in this demo).',
      })
      return {
        answer:
          'I do not have workspace data on that, so I will not guess. I am handing this to a human agent now.',
        grounded: false,
        citations: [],
        trace,
        tools: [{ tool: 'escalate', args: { reason: 'no grounding' }, result: 'Conversation marked for a human handoff (demo: no support queue is connected).' }],
        explanation:
          'Nothing in the knowledge base or the workspace records covers this question, and the workspace is set to escalate ungrounded turns, so the agent handed off instead of answering from invented facts.',
        escalated: true,
        worker: 'fallback',
      }
    }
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
      worker: 'fallback',
    }
  },
}
