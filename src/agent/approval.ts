import { formatAmount } from './demo'
import { demoStore } from '../data/store'
import { loadSettings } from './settings'
import type { Customer, Order, PendingAction } from './types'

/**
 * Human approval gate (Phase 3). The agent prepares a mutating action
 * — a refund, a subscription cancellation — and the action waits here
 * until a human approves, rejects, or edits it. Nothing in the
 * workspace changes while an action is pending: `executeAction` is
 * the only function that mutates records, and it is called only from
 * the approval UI after an explicit approve.
 */

let actionCounter = 0

function newActionId(): string {
  actionCounter += 1
  return `act-${Date.now()}-${actionCounter}`
}

/**
 * Whether a refund for this order needs a human approval. Reads the
 * Phase 4 workspace setting: refunds at or below the auto-approval
 * limit skip the gate (a limit of 0 means every refund needs one).
 * The order-card Refund button and the refund worker both use this,
 * so the two entry points agree.
 */
export function refundNeedsApproval(order: Order): boolean {
  const settings = loadSettings()
  const left = remainingRefundCents(order)
  return !(settings.refundApprovalLimitCents > 0 && left <= settings.refundApprovalLimitCents)
}

/** How much has already been refunded on an order (sum of its executed refunds). */
export function refundedCents(order: Order): number {
  return (order.refunds ?? []).reduce((total, refund) => total + refund.amountCents, 0)
}

/** How much can still be refunded on an order (0 once it is fully refunded). */
export function remainingRefundCents(order: Order): number {
  if (order.status === 'refunded') return 0
  return Math.max(0, order.amountCents - refundedCents(order))
}

export function createRefundAction(order: Order, amountCents?: number): PendingAction {
  const amount = amountCents ?? remainingRefundCents(order)
  return {
    id: newActionId(),
    kind: 'refund',
    orderId: order.id,
    amountCents: amount,
    summary: `Refund ${formatAmount(amount)} for order ${order.id} (${order.item}) to the original payment method.`,
    status: 'pending',
    createdAt: new Date().toISOString(),
  }
}

export function createCancelAction(customer: Customer): PendingAction {
  return {
    id: newActionId(),
    kind: 'cancel-subscription',
    customerId: customer.id,
    summary: `Cancel ${customer.name}'s ${customer.plan} plan subscription. It stays active until the end of the current billing period; no partial-period refund is issued.`,
    status: 'pending',
    createdAt: new Date().toISOString(),
  }
}

export interface ActionResult {
  ok: boolean
  /** The message the agent sends after the decision. */
  message: string
}

/**
 * Execute an approved action. This is the ONLY place a pending action
 * touches the workspace. It re-checks the guardrails at execution time
 * (the order may have been refunded already by another path), so an
 * approval can never produce a double refund.
 */
/**
 * The confirmation for an approval in real-model mode. Vexia records
 * the decision but never moves money or changes a subscription in the
 * operator's store, so the message says what the human still has to do.
 */
export function remoteApprovalMessage(action: PendingAction): string {
  if (action.kind === 'refund') {
    const amount = action.amountCents !== undefined ? `${formatAmount(action.amountCents)} ` : ''
    return `Approved. Vexia does not move money: issue the ${amount}refund for order ${action.orderId ?? ''} in your store admin, then let the customer know.`
  }
  return `Approved. Vexia does not change subscriptions: cancel it for customer ${action.customerId ?? ''} in your billing system, then let the customer know.`
}

export function executeAction(action: PendingAction): ActionResult {
  if (action.kind === 'refund' && action.orderId) {
    const order = demoStore.orders.getOne(action.orderId)
    if (!order) {
      return { ok: false, message: `Order ${action.orderId} was not found, so nothing was refunded.` }
    }
    if (order.refunds?.some((refund) => refund.actionId === action.id)) {
      return { ok: false, message: `That refund for order ${action.orderId} was already issued, so it was not issued twice.` }
    }
    const remaining = remainingRefundCents(order)
    if (remaining === 0) {
      return {
        ok: false,
        message: `Order ${action.orderId} was already refunded, so no second refund was issued.`,
      }
    }
    const amount = action.amountCents ?? remaining
    if (amount > remaining) {
      return {
        ok: false,
        message: `A refund of ${formatAmount(amount)} is more than the ${formatAmount(remaining)} still refundable on order ${action.orderId}, so nothing was refunded.`,
      }
    }
    const refunds = [...(order.refunds ?? []), { actionId: action.id, amountCents: amount }]
    const doneInFull = amount === remaining
    demoStore.orders.update(action.orderId, doneInFull ? { refunds, status: 'refunded' } : { refunds })
    const left = remaining - amount
    return {
      ok: true,
      message: `Refund approved — ${formatAmount(amount)} for order ${action.orderId} (${order.item}) was issued to the original payment method. It arrives within 3–5 business days.${
        doneInFull ? '' : ` ${formatAmount(left)} of the order remains refundable.`
      }`,
    }
  }

  if (action.kind === 'cancel-subscription' && action.customerId) {
    const customer = demoStore.customers.getOne(action.customerId)
    if (!customer) {
      return { ok: false, message: 'That account was not found, so nothing was cancelled.' }
    }
    if (customer.subscriptionCancelled) {
      return {
        ok: false,
        message: `${customer.name}'s ${customer.plan} plan was already cancelled, so nothing changed.`,
      }
    }
    demoStore.customers.update(action.customerId, { subscriptionCancelled: true })
    return {
      ok: true,
      message: `Cancellation approved — ${customer.name}'s ${customer.plan} plan stays active until the end of the current billing period, then ends. No partial-period refund is issued.`,
    }
  }

  return { ok: false, message: 'Unknown action — nothing was done.' }
}

/** The message the agent sends when a human rejects a pending action. */
export function rejectionMessage(action: PendingAction): string {
  if (action.kind === 'refund') {
    return `No problem — the refund for order ${action.orderId} was not issued. Nothing changed on the order. Is there anything else I can help with?`
  }
  return 'No problem — the subscription was not cancelled. Nothing changed on the account. Is there anything else I can help with?'
}

/**
 * Re-apply executed actions to the store — used when a checkpoint is
 * restored after a reload, so the workspace matches the conversation
 * history: refunds (full or partial) and cancellations come back.
 * Idempotent: each refund is stored on its order under the action id,
 * and a cancelled subscription stays cancelled, so running the same
 * actions twice (say the chat mounts again) changes nothing.
 */
export function applyExecutedActions(actions: PendingAction[]): void {
  for (const action of actions) {
    if (action.status !== 'approved') continue
    executeAction(action)
  }
}
