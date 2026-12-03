import { beforeEach, describe, expect, it } from 'vitest'
import { resetDemoStore, demoStore } from '../data/store'
import {
  applyExecutedActions,
  createCancelAction,
  createRefundAction,
  executeAction,
  rejectionMessage,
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

  it('executes a partial (edited) refund amount', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const result = executeAction(createRefundAction(order, 5000))
    expect(result.ok).toBe(true)
    expect(result.message).toContain('$50.00')
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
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
})
