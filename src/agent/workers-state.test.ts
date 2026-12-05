import { beforeEach, describe, expect, it } from 'vitest'
import { runAgentTurn } from './engine'
import { createCancelAction, createRefundAction, executeAction } from './approval'
import { demoStore, resetDemoRecords, resetDemoStore } from '../data/store'

describe('workers after partial refunds and cancellations', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetDemoStore()
  })

  it('offers only the remaining balance after a partial refund', () => {
    executeAction(createRefundAction(demoStore.orders.getOne('ORD-1043')!, 4000))
    const turn = runAgentTurn('Refund order ORD-1043')
    expect(turn.answer).toContain('$49.00 remaining of $89.00; $40.00 was already refunded')
    expect(turn.pendingAction?.amountCents).toBe(4900)
  })

  it('reports a partial refund in the tracking answer', () => {
    executeAction(createRefundAction(demoStore.orders.getOne('ORD-1043')!, 4000))
    const turn = runAgentTurn('Where is order ORD-1043?')
    expect(turn.answer).toContain('$40.00 of $89.00 has been refunded so far')
    expect(turn.answer).not.toContain('is refunded')
  })

  it('does not prepare a second cancellation', () => {
    executeAction(createCancelAction(demoStore.customers.getOne('CUS-101')!))
    const turn = runAgentTurn("Cancel Maya's subscription")
    expect(turn.answer).toContain('was already cancelled')
    expect(turn.pendingAction).toBeUndefined()
  })

  it('resetDemoRecords restores orders and customers but keeps playbooks', () => {
    executeAction(createRefundAction(demoStore.orders.getOne('ORD-1042')!))
    executeAction(createCancelAction(demoStore.customers.getOne('CUS-101')!))
    demoStore.playbooks.update('PB-1', { title: 'Edited in session' })
    resetDemoRecords()
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
    expect(demoStore.customers.getOne('CUS-101')!.subscriptionCancelled).toBeUndefined()
    expect(demoStore.playbooks.getOne('PB-1')!.title).toBe('Edited in session')
  })
})
