import { describe, expect, it } from 'vitest'
import { isAgentTurn, isChatMessage, isCitation, isOrder, isPendingAction, isToolCall, isTraceStep, parseRemoteTurn } from './validate'
import { runAgentTurn } from './engine'

const VALID_REMOTE = {
  answer: 'Remote answer.',
  grounded: true,
  citations: [{ id: 'KB-1', kind: 'article', title: 'Refund policy' }],
  trace: [{ kind: 'intent', label: 'Understand intent', detail: 'Remote.' }],
  tools: [{ tool: 'lookupOrder', args: { orderId: 'ORD-1042' }, result: 'ok' }],
  explanation: 'Remote explanation.',
  escalated: false,
}

describe('validate — remote turns', () => {
  it('accepts a well-formed reply and preserves validated optional fields', () => {
    const pendingAction = {
      id: 'action-1', kind: 'refund', orderId: 'ORD-1042', amountCents: 12900,
      summary: 'Refund ORD-1042', status: 'pending', createdAt: '2026-12-06T00:00:00Z',
    }
    const turn = parseRemoteTurn({ ...VALID_REMOTE, worker: 'refund', requiresApproval: true, pendingAction })
    expect(turn?.worker).toBe('refund')
    expect(turn?.requiresApproval).toBe(true)
    expect(turn?.pendingAction).toEqual(pendingAction)
    expect(parseRemoteTurn({ ...VALID_REMOTE, pendingAction: { id: 'x' } })).toBeNull()
  })

  it.each([
    ['a null trace step', { ...VALID_REMOTE, trace: [null] }],
    ['an object label', { ...VALID_REMOTE, trace: [{ kind: 'intent', label: { x: 1 }, detail: 'd' }] }],
    ['an unknown trace kind', { ...VALID_REMOTE, trace: [{ kind: 'magic', label: 'l', detail: 'd' }] }],
    ['a bad citation kind', { ...VALID_REMOTE, citations: [{ id: 'KB-1', kind: 'blog', title: 't' }] }],
    ['a citation that is a string', { ...VALID_REMOTE, citations: ['KB-1'] }],
    ['an unknown tool', { ...VALID_REMOTE, tools: [{ tool: 'rm', args: {}, result: '' }] }],
    ['non-string tool args', { ...VALID_REMOTE, tools: [{ tool: 'lookupOrder', args: { orderId: 5 }, result: '' }] }],
    ['a missing answer', { ...VALID_REMOTE, answer: undefined }],
    ['an array instead of an object', [VALID_REMOTE]],
  ])('rejects %s', (_label, payload) => {
    expect(parseRemoteTurn(payload)).toBeNull()
  })
})

describe('validate — records', () => {
  it('accepts every turn the local engine produces', () => {
    for (const prompt of ['Where is order ORD-1042?', 'Refund order ORD-1043', "Cancel Maya's subscription", 'Talk to a human', 'Weather?']) {
      expect(isAgentTurn(runAgentTurn(prompt))).toBe(true)
    }
  })

  it('checks orders, actions, steps, citations, tools, and messages', () => {
    expect(isOrder({ id: 'ORD-1', customerId: 'C', item: 'i', amountCents: 5, status: 'shipped', tracking: 't' })).toBe(true)
    expect(isOrder({ id: 'ORD-1', customerId: 'C', item: 'i', amountCents: -5, status: 'shipped', tracking: 't' })).toBe(false)
    expect(isOrder({ id: 'ORD-1', customerId: 'C', item: 'i', amountCents: 5, status: 'shipped', tracking: 't', refunds: [{ actionId: 1 }] })).toBe(false)
    expect(isPendingAction({ id: 'a', kind: 'refund', summary: 's', status: 'pending', createdAt: 'now' })).toBe(true)
    expect(isPendingAction({ id: 'a', kind: 'delete-all', summary: 's', status: 'pending', createdAt: 'now' })).toBe(false)
    expect(isPendingAction({ id: 'a', kind: 'refund', amountCents: 'x', summary: 's', status: 'pending', createdAt: 'now' })).toBe(false)
    expect(isTraceStep({ kind: 'tool', label: 'l', detail: 'd' })).toBe(true)
    expect(isCitation({ id: 'x', kind: 'order', title: 't' })).toBe(true)
    expect(isToolCall({ tool: 'escalate', args: [], result: 'r' })).toBe(false)
    expect(isChatMessage({ id: 'm', role: 'user', text: 'hi' })).toBe(true)
    expect(isChatMessage({ id: 'm', role: 'system', text: 'hi' })).toBe(false)
    expect(isChatMessage({ id: 'm', role: 'agent', text: 'hi', turn: { ...VALID_REMOTE, worker: 'nobody' } })).toBe(false)
  })

  it('rejects malformed optional turn fields', () => {
    const base = { ...VALID_REMOTE, worker: 'tracking' }
    expect(isAgentTurn(base)).toBe(true)
    expect(isAgentTurn({ ...base, generative: { type: 'order-card', order: null } })).toBe(false)
    expect(isAgentTurn({ ...base, generative: { type: 'chart' } })).toBe(false)
    expect(isAgentTurn({ ...base, requiresApproval: 'yes' })).toBe(false)
    expect(isAgentTurn({ ...base, pendingAction: { id: 1 } })).toBe(false)
  })
})
