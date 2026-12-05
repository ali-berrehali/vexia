import { beforeEach, describe, expect, it } from 'vitest'
import { clearCheckpoint, loadCheckpoint, MAX_STORED_MESSAGES, saveCheckpoint, type ChatCheckpoint } from './checkpoints'
import { createRefundAction } from './approval'
import { demoStore, resetDemoStore } from '../data/store'

const CHECKPOINT: ChatCheckpoint = {
  version: 1,
  messages: [
    { id: 'm-1', role: 'user', text: 'Refund order ORD-1042' },
    { id: 'm-2', role: 'agent', text: 'I can refund order ORD-1042.' },
  ],
  pendingAction: null,
  escalated: false,
  executedActions: [],
}

describe('checkpoints', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetDemoStore()
  })

  it('returns null when nothing was saved', () => {
    expect(loadCheckpoint()).toBeNull()
  })

  it('round-trips messages, a pending action, and executed actions', () => {
    const order = demoStore.orders.getOne('ORD-1042')!
    const checkpoint: ChatCheckpoint = {
      ...CHECKPOINT,
      pendingAction: createRefundAction(order),
      executedActions: [{ ...createRefundAction(order), status: 'approved' }],
      escalated: true,
    }
    saveCheckpoint(checkpoint)
    const loaded = loadCheckpoint()
    expect(loaded).toEqual(checkpoint)
    expect(loaded?.pendingAction?.kind).toBe('refund')
    expect(loaded?.escalated).toBe(true)
  })

  it('ignores corrupt JSON instead of throwing', () => {
    window.localStorage.setItem('vexia.chat.checkpoint.v1', '{not json')
    expect(loadCheckpoint()).toBeNull()
  })

  it('ignores a checkpoint that is JSON null', () => {
    window.localStorage.setItem('vexia.chat.checkpoint.v1', 'null')
    expect(loadCheckpoint()).toBeNull()
  })

  it('ignores a checkpoint with the wrong version', () => {
    window.localStorage.setItem(
      'vexia.chat.checkpoint.v1',
      JSON.stringify({ ...CHECKPOINT, version: 99 }),
    )
    expect(loadCheckpoint()).toBeNull()
  })

  it('ignores a checkpoint with the wrong shape', () => {
    window.localStorage.setItem('vexia.chat.checkpoint.v1', JSON.stringify({ hello: 'world' }))
    expect(loadCheckpoint()).toBeNull()
  })

  it('clears the saved checkpoint', () => {
    saveCheckpoint(CHECKPOINT)
    expect(loadCheckpoint()).not.toBeNull()
    clearCheckpoint()
    expect(loadCheckpoint()).toBeNull()
  })

  it('discards a checkpoint whose turn has a malformed trace step', () => {
    window.localStorage.setItem(
      'vexia.chat.checkpoint.v1',
      JSON.stringify({
        ...CHECKPOINT,
        messages: [
          {
            id: 'm-2',
            role: 'agent',
            text: 'x',
            turn: { answer: 'x', grounded: true, citations: [], trace: [null], tools: [], explanation: 'e', escalated: false, worker: 'tracking' },
          },
        ],
      }),
    )
    expect(loadCheckpoint()).toBeNull()
  })

  it('discards a checkpoint whose message text is an object', () => {
    window.localStorage.setItem(
      'vexia.chat.checkpoint.v1',
      JSON.stringify({ ...CHECKPOINT, messages: [{ id: 'm', role: 'user', text: { a: 1 } }] }),
    )
    expect(loadCheckpoint()).toBeNull()
  })

  it('discards a checkpoint with a malformed executed action', () => {
    window.localStorage.setItem('vexia.chat.checkpoint.v1', JSON.stringify({ ...CHECKPOINT, executedActions: [{ kind: 'refund' }] }))
    expect(loadCheckpoint()).toBeNull()
  })

  it('keeps only the most recent messages', () => {
    const messages = Array.from({ length: MAX_STORED_MESSAGES + 25 }, (_, i) => ({ id: `m-${i}`, role: 'user' as const, text: `msg ${i}` }))
    expect(saveCheckpoint({ ...CHECKPOINT, messages })).toBe(true)
    const loaded = loadCheckpoint()!
    expect(loaded.messages).toHaveLength(MAX_STORED_MESSAGES)
    expect(loaded.messages[0].id).toBe('m-25')
  })

  it('reports a failed write instead of hiding it', () => {
    const realSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      expect(saveCheckpoint(CHECKPOINT)).toBe(false)
    } finally {
      Storage.prototype.setItem = realSetItem
    }
  })
})
