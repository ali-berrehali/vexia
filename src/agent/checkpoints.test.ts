import { beforeEach, describe, expect, it } from 'vitest'
import { clearCheckpoint, loadCheckpoint, saveCheckpoint, type ChatCheckpoint } from './checkpoints'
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
})
