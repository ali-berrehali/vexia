import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runAgentTurn } from './engine'
import { refundNeedsApproval } from './approval'
import { DEFAULT_SETTINGS, resetSettings, saveSettings } from './settings'
import { resetDemoStore, demoStore } from '../data/store'

/**
 * Guardrail settings (Phase 4): the workers read the saved workspace
 * settings on every turn. Defaults keep the Phase 1–3 behaviour
 * exactly; the tests below prove the settings change it.
 */
describe('workers — guardrail settings', () => {
  beforeEach(() => {
    resetDemoStore()
    resetSettings()
  })

  afterEach(() => {
    resetDemoStore()
    resetSettings()
  })

  it('every refund needs approval by default', () => {
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.requiresApproval).toBe(true)
    expect(turn.pendingAction?.kind).toBe('refund')
    expect(refundNeedsApproval(demoStore.orders.getOne('ORD-1042')!)).toBe(true)
  })

  it('a refund within the auto-approval limit skips the gate but is not executed by the engine', () => {
    saveSettings({ ...DEFAULT_SETTINGS, refundApprovalLimitCents: 15000 })
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.requiresApproval).toBe(false)
    expect(turn.pendingAction?.kind).toBe('refund')
    expect(turn.answer).toContain('automatically')
    expect(turn.trace.some((step) => step.label === 'Guardrail: auto-approved')).toBe(true)
    // The engine never mutates the store: the chat executes the
    // auto-approved action, so a dry-run or a co-pilot draft cannot
    // issue a refund.
    expect(demoStore.orders.getOne('ORD-1042')?.status).toBe('shipped')
    expect(refundNeedsApproval(demoStore.orders.getOne('ORD-1042')!)).toBe(false)
  })

  it('a refund above the auto-approval limit still needs approval', () => {
    saveSettings({ ...DEFAULT_SETTINGS, refundApprovalLimitCents: 10000 })
    const turn = runAgentTurn('Refund order ORD-1042')
    expect(turn.requiresApproval).toBe(true)
    expect(turn.answer).toContain('a human needs to approve it')
  })

  it('cancellations skip the gate when the setting is off', () => {
    saveSettings({ ...DEFAULT_SETTINGS, requireApprovalForCancellation: false })
    const turn = runAgentTurn("Cancel Maya's subscription")
    expect(turn.requiresApproval).toBe(false)
    expect(turn.pendingAction?.kind).toBe('cancel-subscription')
    expect(turn.answer).toContain('will take effect automatically')
  })

  it('cancellations need approval by default', () => {
    const turn = runAgentTurn("Cancel Maya's subscription")
    expect(turn.requiresApproval).toBe(true)
    expect(turn.answer).toContain('a human needs to approve it')
  })

  it('ungrounded questions escalate when the setting is on', () => {
    saveSettings({ ...DEFAULT_SETTINGS, escalateOnUngrounded: true })
    const turn = runAgentTurn('What is the weather today?')
    expect(turn.grounded).toBe(false)
    expect(turn.escalated).toBe(true)
    expect(turn.worker).toBe('fallback')
    expect(turn.trace.some((step) => step.kind === 'handoff')).toBe(true)
    expect(turn.tools).toEqual([
      { tool: 'escalate', args: { reason: 'no grounding' }, result: 'Conversation marked for a human handoff (demo: no support queue is connected).' },
    ])
  })

  it('ungrounded questions end with a refusal by default', () => {
    const turn = runAgentTurn('What is the weather today?')
    expect(turn.grounded).toBe(false)
    expect(turn.escalated).toBe(false)
    expect(turn.tools).toEqual([])
  })
})
