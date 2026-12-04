import { describe, expect, it } from 'vitest'
import { runAgentTurn } from './engine'
import { classifyIntent } from './supervisor'

describe('classifyIntent', () => {
  it('routes refund questions to the refund worker', () => {
    expect(classifyIntent('Refund order ORD-1042')).toBe('refund')
  })

  it('routes order and tracking questions to the tracking worker', () => {
    expect(classifyIntent('Where is order ORD-1042?')).toBe('tracking')
    expect(classifyIntent('Track my parcel')).toBe('tracking')
  })

  it('routes cancellations to the subscription worker', () => {
    expect(classifyIntent("Cancel Maya's subscription")).toBe('subscription')
  })

  it('routes handoff requests to the escalation worker', () => {
    expect(classifyIntent('Talk to a human')).toBe('escalation')
    expect(classifyIntent('Get me a real agent')).toBe('escalation')
  })

  it('falls back for ungrounded questions', () => {
    expect(classifyIntent('What is the weather on Mars?')).toBe('fallback')
  })

  it('understands plain synonyms and a bare order number', () => {
    expect(classifyIntent('money back for ORD-1043')).toBe('refund')
    expect(classifyIntent('What is the status of my package 1042?')).toBe('tracking')
    expect(classifyIntent('ord-1042?')).toBe('tracking')
    // A four-digit number that is not a demo order stays a fallback.
    expect(classifyIntent('I was born in 1999')).toBe('fallback')
  })
})

describe('finding the order in a message', () => {
  it('matches order ids in any case, with or without the ORD prefix', () => {
    expect(runAgentTurn('ord-1042 status?').generative?.order.id).toBe('ORD-1042')
    expect(runAgentTurn('What is the status of my package 1042?').generative?.order.id).toBe('ORD-1042')
    expect(runAgentTurn('where is #1043').generative?.order.id).toBe('ORD-1043')
  })

  it('sends "money back" to the refund worker with the order attached', () => {
    const turn = runAgentTurn('money back for ORD-1043')
    expect(turn.worker).toBe('refund')
    expect(turn.pendingAction?.orderId).toBe('ORD-1043')
  })

  it('does not invent an order from an unknown number', () => {
    const turn = runAgentTurn('where is 9999')
    expect(turn.worker).toBe('tracking')
    expect(turn.generative).toBeUndefined()
  })
})

describe('routeTurn — supervisor + workers', () => {
  it('records the worker and a supervisor step on a refund turn', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.worker).toBe('refund')
    expect(turn.trace[0].kind).toBe('intent')
    expect(turn.trace[1].kind).toBe('supervisor')
    expect(turn.trace[1].label).toContain('Refund worker')
    expect(turn.trace[1].detail).toContain('lookupOrder')
  })

  it('restricts the tracking worker to lookupOrder only', () => {
    const turn = runAgentTurn('Where is order ORD-1042?')
    expect(turn.worker).toBe('tracking')
    expect(turn.tools.every((tool) => tool.tool === 'lookupOrder')).toBe(true)
  })

  it('restricts the refund worker to its allowed tools', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.tools.every((tool) => ['lookupOrder', 'getPolicy'].includes(tool.tool))).toBe(true)
  })

  it('renders a generative order card on order turns', () => {
    const refundTurn = runAgentTurn('Refund order ORD-1042')
    expect(refundTurn.generative).toEqual({ type: 'order-card', order: expect.objectContaining({ id: 'ORD-1042' }) })
    const trackingTurn = runAgentTurn('Where is order ORD-1042?')
    expect(trackingTurn.generative?.order.id).toBe('ORD-1042')
  })

  it('prepares a pending refund action that needs approval', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.requiresApproval).toBe(true)
    expect(turn.pendingAction?.kind).toBe('refund')
    expect(turn.pendingAction?.orderId).toBe('ORD-1042')
    expect(turn.pendingAction?.amountCents).toBe(12900)
    expect(turn.pendingAction?.status).toBe('pending')
    expect(turn.answer).toContain('approve')
  })

  it('prepares a pending cancellation action for a named customer', () => {
    const turn = runAgentTurn("Cancel Maya's subscription")
    expect(turn.worker).toBe('subscription')
    expect(turn.requiresApproval).toBe(true)
    expect(turn.pendingAction?.kind).toBe('cancel-subscription')
    expect(turn.pendingAction?.customerId).toBe('CUS-101')
  })

  it('does not prepare an action when no customer is identified', () => {
    const turn = runAgentTurn('Cancel my subscription')
    expect(turn.requiresApproval).toBeUndefined()
    expect(turn.pendingAction).toBeUndefined()
  })

  it('shows the order card but no action for an already-refunded order', () => {
    const turn = runAgentTurn('Refund order ORD-1044')
    expect(turn.generative?.order.id).toBe('ORD-1044')
    expect(turn.requiresApproval).toBeUndefined()
    expect(turn.pendingAction).toBeUndefined()
  })
})
