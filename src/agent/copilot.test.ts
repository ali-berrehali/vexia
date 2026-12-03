import { describe, expect, it } from 'vitest'
import { suggestReplies } from './copilot'

const CONTEXT = { customer: 'Maya Chen', topic: 'Order ORD-1042 tracking', status: 'Resolved by agent' }

describe('co-pilot', () => {
  it('returns nothing without a customer message', () => {
    expect(suggestReplies(undefined, CONTEXT)).toEqual([])
    expect(suggestReplies('', CONTEXT)).toEqual([])
    expect(suggestReplies('   ', CONTEXT)).toEqual([])
  })

  it('drafts a grounded reply and a context summary', () => {
    const suggestions = suggestReplies('Where is my order ORD-1042?', CONTEXT)
    expect(suggestions).toHaveLength(2)
    const [reply, summary] = suggestions
    expect(reply.kind).toBe('reply')
    expect(reply.title).toBe('Suggested reply')
    expect(reply.text).toContain('ORD-1042')
    expect(reply.text).toContain('TRK-884120')
    expect(reply.citations.map((citation) => citation.id)).toContain('ORD-1042')
    expect(summary.kind).toBe('summary')
    expect(summary.title).toBe('Context summary for the human agent')
    expect(summary.text).toContain('Maya Chen')
    expect(summary.text).toContain('Order ORD-1042 tracking')
    expect(summary.text).toContain('ORD-1042')
  })

  it('labels the draft as a handoff reply when the agent escalates', () => {
    const suggestions = suggestReplies('Talk to a human', CONTEXT)
    expect(suggestions[0].title).toBe('Suggested handoff reply')
    expect(suggestions[0].text).toContain('handing this conversation to a human')
    expect(suggestions[1].text).toContain('handed this conversation off')
  })

  it('notes a waiting approval in the summary', () => {
    const suggestions = suggestReplies('Refund order ORD-1042', CONTEXT)
    expect(suggestions[1].text).toContain('waiting in the approval gate')
  })

  it('never invents facts for an ungrounded question', () => {
    const suggestions = suggestReplies('What is the weather today?', CONTEXT)
    expect(suggestions[0].text).toContain('will not guess')
    expect(suggestions[0].citations).toEqual([])
  })
})
