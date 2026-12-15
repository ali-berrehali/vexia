import { beforeEach, describe, expect, it } from 'vitest'
import { resetDemoStore, demoStore } from '../data/store'
import {
  applyExecutedActions,
  createCancelAction,
  createRefundAction,
  executeAction,
  refundedCents,
  rejectionMessage,
  remainingRefundCents,
  remoteApprovalMessage,
} from './approval'

describe('approval gate', () => {
  beforeEach(() => {
    resetDemoStore()
  })

  it('creates a refund action for the full order amount', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = createRefundAction(order)
    expect(action.kind).toBe('refund')
    expect(action.orderId).toBe('ORD-1042')
    expect(action.amountCents).toBe(12900)
    expect(action.status).toBe('pending')
    expect(action.summary).toContain('$129.00')
  })

  it('creates a cancellation action for a customer', () => {
    const customer = demoStore.customers.getOne('CUS-101')!
    const action = createCancelAction(customer)
    expect(action.kind).toBe('cancel-subscription')
    expect(action.customerId).toBe('CUS-101')
    expect(action.summary).toContain('Maya Chen')
    expect(action.summary).toContain('Growth')
  })

  it('executes an approved refund and marks the order refunded', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = createRefundAction(order)
    const result = executeAction(action)
    expect(result.ok).toBe(true)
    expect(result.message).toContain('Refund approved')
    expect(result.message).toContain('$129.00')
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
  })

  it('falls back to the full order amount when an action has no amount', () => {
    const result = executeAction({
      id: 'act-no-amount',
      kind: 'refund',
      orderId: 'ORD-1042',
      summary: 'Refund order ORD-1042.',
      status: 'pending',
      createdAt: '2026-12-03T00:00:00Z',
    })
    expect(result.ok).toBe(true)
    expect(result.message).toContain('$129.00')
  })

  it('refuses a second refund at execution time', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    executeAction(createRefundAction(order))
    const again = executeAction(createRefundAction(order))
    expect(again.ok).toBe(false)
    expect(again.message).toContain('already refunded')
  })

  it('fails cleanly for a cancellation of an unknown account', () => {
    const result = executeAction({
      id: 'act-y',
      kind: 'cancel-subscription',
      customerId: 'CUS-999',
      summary: 'Cancel an unknown account.',
      status: 'pending',
      createdAt: '2026-12-03T00:00:00Z',
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('not found')
  })

  it('fails cleanly for an unknown action kind', () => {
    const result = executeAction({
      id: 'act-z',
      kind: 'refund',
      summary: 'Nothing to do.',
      status: 'pending',
      createdAt: '2026-12-03T00:00:00Z',
    } as never)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('Unknown action')
  })

  it('fails cleanly for a refund of an unknown order', () => {
    const result = executeAction({
      id: 'act-x',
      kind: 'refund',
      orderId: 'ORD-9999',
      amountCents: 100,
      summary: 'Refund $1.00 for order ORD-9999.',
      status: 'pending',
      createdAt: '2026-12-03T00:00:00Z',
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('not found')
  })

  it('executes an approved cancellation without changing the plan', () => {
    const customer = demoStore.customers.getOne('CUS-101')!
    const result = executeAction(createCancelAction(customer))
    expect(result.ok).toBe(true)
    expect(result.message).toContain('Cancellation approved')
    expect(result.message).toContain('end of the current billing period')
    expect(demoStore.customers.getOne('CUS-101')!.plan).toBe('Growth')
  })

  it('executes a partial (edited) refund amount and leaves the rest refundable', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const result = executeAction(createRefundAction(order, 5000))
    expect(result.ok).toBe(true)
    expect(result.message).toContain('$50.00')
    expect(result.message).toContain('$79.00 of the order remains refundable')
    const after = demoStore.orders.getOne('ORD-1042')!
    expect(after.status).toBe('shipped')
    expect(refundedCents(after)).toBe(5000)
    expect(remainingRefundCents(after)).toBe(7900)
  })

  it('refunds the remaining balance after a partial refund, then marks the order refunded', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    executeAction(createRefundAction(order, 5000))
    const rest = createRefundAction(demoStore.orders.getOne('ORD-1042')!)
    expect(rest.amountCents).toBe(7900)
    const result = executeAction(rest)
    expect(result.ok).toBe(true)
    expect(result.message).not.toContain('remains refundable')
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
    expect(remainingRefundCents(demoStore.orders.getOne('ORD-1042')!)).toBe(0)
  })

  it('refuses a refund larger than the remaining balance', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    executeAction(createRefundAction(order, 10000))
    const tooMuch = executeAction(createRefundAction(order, 5000))
    expect(tooMuch.ok).toBe(false)
    expect(tooMuch.message).toContain('more than the $29.00 still refundable')
    expect(refundedCents(demoStore.orders.getOne('ORD-1042')!)).toBe(10000)
  })

  it('never executes the same refund action twice', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = createRefundAction(order, 1000)
    expect(executeAction(action).ok).toBe(true)
    const again = executeAction(action)
    expect(again.ok).toBe(false)
    expect(again.message).toContain('was not issued twice')
    expect(refundedCents(demoStore.orders.getOne('ORD-1042')!)).toBe(1000)
  })

  it('records a cancellation and refuses a second one', () => {
    const customer = demoStore.customers.getOne('CUS-101')!
    expect(executeAction(createCancelAction(customer)).ok).toBe(true)
    expect(demoStore.customers.getOne('CUS-101')!.subscriptionCancelled).toBe(true)
    const again = executeAction(createCancelAction(customer))
    expect(again.ok).toBe(false)
    expect(again.message).toContain('already cancelled')
  })

  it('re-applies partial refunds and cancellations idempotently on restore', () => {
    const order = demoStore.orders.getOne('ORD-1043')!
    const customer = demoStore.customers.getOne('CUS-102')!
    const actions = [
      { ...createRefundAction(order, 4000), status: 'approved' as const },
      { ...createCancelAction(customer), status: 'approved' as const },
    ]
    applyExecutedActions(actions)
    applyExecutedActions(actions)
    const after = demoStore.orders.getOne('ORD-1043')!
    expect(refundedCents(after)).toBe(4000)
    expect(after.status).not.toBe('refunded')
    expect(demoStore.customers.getOne('CUS-102')!.subscriptionCancelled).toBe(true)
  })

  it('describes a rejection without changing anything', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = createRefundAction(order)
    expect(rejectionMessage(action)).toContain('was not issued')
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
  })

  it('describes a cancellation rejection without changing anything', () => {
    const customer = demoStore.customers.getOne('CUS-101')!
    const action = createCancelAction(customer)
    expect(rejectionMessage(action)).toContain('was not cancelled')
    expect(demoStore.customers.getOne('CUS-101')!.plan).toBe('Growth')
  })

  it('re-applies executed refunds when a checkpoint is restored', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = { ...createRefundAction(order), status: 'approved' as const }
    applyExecutedActions([action])
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
    // Re-applying is idempotent — no error, no double refund.
    applyExecutedActions([action])
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
  })

  it('ignores rejected actions when restoring', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const action = { ...createRefundAction(order), status: 'rejected' as const }
    applyExecutedActions([action])
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
  })

  it('remote approvals say what the human must still do and change no demo record', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const refund = remoteApprovalMessage({ ...createRefundAction(order), amountCents: 4000 })
    expect(refund).toContain('$40.00')
    expect(refund).toContain('ORD-1042')
    expect(refund).toContain('store admin')
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
    const customer = demoStore.customers.getOne('CUS-101')!
    expect(remoteApprovalMessage(createCancelAction(customer))).toContain('billing system')
  })
})
