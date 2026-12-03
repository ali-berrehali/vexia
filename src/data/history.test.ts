import { describe, expect, it } from 'vitest'
import { conversationWorkers, getTranscript, lastCustomerMessage } from './history'

describe('conversation history', () => {
  it('records the tracking conversation with its trace', () => {
    const transcript = getTranscript('CONV-301')
    expect(transcript).toHaveLength(2)
    expect(transcript[0]).toMatchObject({ role: 'user', text: 'Where is my order ORD-1042?' })
    expect(transcript[1].turn?.worker).toBe('tracking')
    expect(transcript[1].turn?.grounded).toBe(true)
    expect(transcript[1].turn?.trace).toHaveLength(5)
    expect(transcript[1].turn?.citations.map((citation) => citation.id)).toEqual(['ORD-1042', 'KB-2'])
  })

  it('records the handoff conversation, including the refusal and the escalation', () => {
    const transcript = getTranscript('CONV-302')
    expect(transcript).toHaveLength(4)
    expect(transcript[1].turn?.worker).toBe('refund')
    expect(transcript[1].text).toContain('already refunded')
    expect(transcript[3].turn?.worker).toBe('escalation')
    expect(transcript[3].turn?.escalated).toBe(true)
  })

  it('records the cancellation with its waiting approval', () => {
    const transcript = getTranscript('CONV-303')
    expect(transcript).toHaveLength(2)
    expect(transcript[1].turn?.worker).toBe('subscription')
    expect(transcript[1].turn?.requiresApproval).toBe(true)
    expect(transcript[1].turn?.pendingAction?.kind).toBe('cancel-subscription')
  })

  it('returns an empty transcript for an unknown conversation', () => {
    expect(getTranscript('CONV-999')).toEqual([])
    expect(conversationWorkers('CONV-999')).toEqual([])
    expect(lastCustomerMessage('CONV-999')).toBeUndefined()
  })

  it('lists the workers that handled a conversation', () => {
    expect(conversationWorkers('CONV-301')).toEqual(['tracking'])
    expect(conversationWorkers('CONV-302')).toEqual(['refund', 'escalation'])
    expect(conversationWorkers('CONV-303')).toEqual(['subscription'])
  })

  it('finds the last customer message', () => {
    expect(lastCustomerMessage('CONV-301')).toBe('Where is my order ORD-1042?')
    expect(lastCustomerMessage('CONV-302')).toBe('Yes, connect me to a human')
    expect(lastCustomerMessage('CONV-303')).toBe('Please cancel my subscription, I am Priya Nair')
  })

  it('returns copies, so caller edits cannot rewrite the record', () => {
    const first = getTranscript('CONV-301')
    first[0].text = 'Tampered'
    expect(getTranscript('CONV-301')[0].text).toBe('Where is my order ORD-1042?')
  })
})
