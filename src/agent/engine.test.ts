import { describe, expect, it } from 'vitest'
import { runAgentTurn } from './engine'

describe('runAgentTurn — refunds', () => {
  it('refunds a shippable order with a grounded answer and citations', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('ORD-1042')
    expect(turn.answer).toContain('$129.00')
    expect(turn.answer).toContain('3–5 business days')
    expect(turn.citations.map((c) => c.id)).toEqual(['ORD-1042', 'KB-1'])
    expect(turn.tools).toHaveLength(1)
    expect(turn.tools[0].tool).toBe('lookupOrder')
    expect(turn.escalated).toBe(false)
  })

  it('refuses a second refund for an already-refunded order', () => {
    const turn = runAgentTurn('Refund order ORD-1044')
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('already refunded')
    expect(turn.trace.some((s) => s.label === 'Guardrail: already refunded')).toBe(true)
    expect(turn.citations.map((c) => c.id)).toEqual(['ORD-1044', 'KB-1'])
  })

  it('asks for the order number when a refund has no order', () => {
    const turn = runAgentTurn('I want a refund please')
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('Which order number')
    expect(turn.tools).toHaveLength(0)
    expect(turn.trace.some((s) => s.label === 'Guardrail: missing order')).toBe(true)
  })

  it('asks for the order number for an unknown order id', () => {
    const turn = runAgentTurn('Refund order ORD-9999')
    expect(turn.answer).toContain('Which order number')
    expect(turn.tools).toHaveLength(0)
  })
})

describe('runAgentTurn — tracking', () => {
  it('reports status and tracking number for a known order', () => {
    const turn = runAgentTurn('Where is order ORD-1042?')
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('shipped')
    expect(turn.answer).toContain('TRK-884120')
    expect(turn.citations.map((c) => c.id)).toEqual(['ORD-1042', 'KB-2'])
    expect(turn.tools[0].tool).toBe('lookupOrder')
  })

  it('asks for the order number when tracking has no order', () => {
    const turn = runAgentTurn('Where is my order?')
    expect(turn.answer).toContain('order number')
    expect(turn.tools).toHaveLength(0)
  })
})

describe('runAgentTurn — cancellation', () => {
  it('cancels for a named customer with their plan', () => {
    const turn = runAgentTurn("Cancel Maya's subscription")
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('Maya Chen')
    expect(turn.answer).toContain('Growth')
    expect(turn.answer).toContain('end of the current billing period')
    expect(turn.citations.map((c) => c.id)).toEqual(['KB-3', 'CUS-101'])
    expect(turn.tools[0].tool).toBe('lookupCustomer')
  })

  it('cancels without a named customer by asking which account', () => {
    const turn = runAgentTurn('Cancel my subscription')
    expect(turn.answer).toContain('Which account')
    expect(turn.tools).toHaveLength(0)
    expect(turn.citations.map((c) => c.id)).toEqual(['KB-3'])
  })
})

describe('runAgentTurn — escalation and refusal', () => {
  it('escalates when the customer asks for a human', () => {
    const turn = runAgentTurn('Talk to a human')
    expect(turn.escalated).toBe(true)
    expect(turn.answer).toContain('handing this conversation to a human agent')
    expect(turn.tools[0].tool).toBe('escalate')
    expect(turn.trace.some((s) => s.kind === 'handoff')).toBe(true)
  })

  it('refuses honestly when the question has no grounding', () => {
    const turn = runAgentTurn('What is the weather on Mars?')
    expect(turn.grounded).toBe(false)
    expect(turn.answer).toContain('I do not have workspace data on that')
    expect(turn.citations).toHaveLength(0)
    expect(turn.tools).toHaveLength(0)
    expect(turn.trace.some((s) => s.label === 'Guardrail: no grounding')).toBe(true)
  })

  it('records an intent step for every turn', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.trace[0].kind).toBe('intent')
    expect(turn.explanation.length).toBeGreaterThan(0)
  })
})
