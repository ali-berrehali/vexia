import { describe, expect, it } from 'vitest'
import { simulateDryRun, DRY_RUN_SAMPLES } from './dryrun'
import { SEED_PLAYBOOKS } from '../data/store'

const [refundPlaybook, trackingPlaybook, cancelPlaybook] = SEED_PLAYBOOKS

describe('simulateDryRun', () => {
  it('labels every result as a simulation, never a live run', () => {
    const result = simulateDryRun(refundPlaybook, refundPlaybook.versions[0], DRY_RUN_SAMPLES[0])
    expect(result.simulated).toBe(true)
    expect(result.playbookId).toBe('PB-1')
    expect(result.version).toBe(1)
  })

  it('simulates the refund playbook against an already-refunded order', () => {
    const result = simulateDryRun(refundPlaybook, refundPlaybook.versions[0], 'Refund order ORD-1044')
    expect(result.tools).toContain('lookupOrder')
    expect(result.guardrails).toContain('Already-refunded check: refuse a second refund.')
    expect(result.guardrails).toContain('Confirmation check: ask the customer before issuing a mutating action.')
    expect(result.expectedAnswer).toContain('already refunded')
    expect(result.grounded).toBe(true)
    expect(result.steps.some((s) => s.label === 'Playbook step 1')).toBe(true)
  })

  it('simulates the tracking playbook and reports the tracking number', () => {
    const result = simulateDryRun(trackingPlaybook, trackingPlaybook.versions[0], 'Where is order ORD-1042?')
    expect(result.tools).toContain('lookupOrder')
    expect(result.guardrails).toContain('Grounding check: answer only from the order record.')
    expect(result.expectedAnswer).toContain('TRK-884120')
  })

  it('simulates the cancellation playbook with the billing-period guardrail', () => {
    const result = simulateDryRun(cancelPlaybook, cancelPlaybook.versions[0], "Cancel Maya's subscription")
    expect(result.tools).toContain('lookupCustomer')
    expect(result.guardrails).toContain('Policy check: state the billing-period rule plainly.')
    expect(result.expectedAnswer).toContain('Growth')
  })

  it('uses the demo engine answer for the sample message, including escalation', () => {
    const result = simulateDryRun(refundPlaybook, refundPlaybook.versions[0], 'Talk to a human')
    expect(result.expectedAnswer).toContain('handing this conversation to a human agent')
  })

  it('reports no tools when no playbook step maps to one', () => {
    const bare = { ...refundPlaybook, versions: [{ ...refundPlaybook.versions[0], steps: ['Be polite at all times.'] }] }
    const result = simulateDryRun(bare, bare.versions[0], 'Where is order ORD-1042?')
    expect(result.tools).toHaveLength(0)
    expect(result.guardrails).toHaveLength(0)
    expect(result.expectedAnswer).toContain('TRK-884120')
  })

  it('maps a handoff step to the escalate tool', () => {
    const handoff = {
      ...refundPlaybook,
      versions: [{ ...refundPlaybook.versions[0], steps: ['Hand the conversation to a human agent.'] }],
    }
    const result = simulateDryRun(handoff, handoff.versions[0], 'Talk to a human')
    expect(result.tools).toContain('escalate')
  })

  it('lists a guardrail once even when two steps infer it', () => {
    const repeated = {
      ...refundPlaybook,
      versions: [
        {
          ...refundPlaybook.versions[0],
          steps: [
            'If the order is already refunded, refuse a second refund.',
            'Never refund an order that is already refunded.',
          ],
        },
      ],
    }
    const result = simulateDryRun(repeated, repeated.versions[0], 'Refund order ORD-1044')
    expect(result.guardrails).toEqual(['Already-refunded check: refuse a second refund.'])
  })
})
