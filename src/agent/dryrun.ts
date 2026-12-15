import { runAgentTurn } from './engine'
import type { Playbook, PlaybookVersion, ToolName } from './types'

/**
 * Playbook dry-run simulator. This is a SIMULATION, not a live run:
 * it walks the playbook's steps against a sample user message and
 * shows what the playbook would trigger — the tools each step maps
 * to, the guardrail checks it would hit, and the answer the demo
 * engine gives for that message. No record is changed and no action
 * is issued.
 */

export const DRY_RUN_SAMPLES = [
  'Where is order ORD-1042?',
  'Refund order ORD-1044',
  "Cancel Maya's subscription",
  'Talk to a human',
] as const

export interface DryRunStep {
  kind: 'step' | 'tool' | 'guardrail'
  label: string
  detail: string
}

export interface DryRunResult {
  /** Always true — the result is a simulation, never a live run. */
  simulated: true
  playbookId: string
  playbookTitle: string
  version: number
  message: string
  steps: DryRunStep[]
  tools: ToolName[]
  guardrails: string[]
  /** The answer the demo engine gives for the sample message. */
  expectedAnswer: string
  grounded: boolean
}

function inferTool(step: string): ToolName | undefined {
  const lower = step.toLowerCase()
  if (lower.includes('order')) return 'lookupOrder'
  if (lower.includes('customer') || lower.includes('subscription') || lower.includes('plan')) return 'lookupCustomer'
  if (lower.includes('handoff') || lower.includes('human')) return 'escalate'
  if (lower.includes('refund') || lower.includes('cancel')) return 'draftReply'
  return undefined
}

function inferGuardrails(step: string): string[] {
  const lower = step.toLowerCase()
  const checks: string[] = []
  if (lower.includes('already refunded')) checks.push('Already-refunded check: refuse a second refund.')
  if (lower.includes('never guess')) checks.push('Grounding check: answer only from the order record.')
  if (lower.includes('ask') && (lower.includes('before') || lower.includes('confirm'))) {
    checks.push('Confirmation check: ask the customer before issuing a mutating action.')
  }
  if (lower.includes('end of the billing period')) checks.push('Policy check: state the billing-period rule plainly.')
  return checks
}

export function simulateDryRun(playbook: Playbook, version: PlaybookVersion, message: string): DryRunResult {
  const steps: DryRunStep[] = []
  const tools: ToolName[] = []
  const guardrails: string[] = []

  steps.push({
    kind: 'step',
    label: 'Simulation start',
    detail: `Simulating playbook "${version.title}" (version ${version.version}) against the sample message: "${message}"`,
  })

  version.steps.forEach((step, index) => {
    steps.push({ kind: 'step', label: `Playbook step ${index + 1}`, detail: step })
    const tool = inferTool(step)
    if (tool && !tools.includes(tool)) {
      tools.push(tool)
      steps.push({ kind: 'tool', label: `Would call ${tool}`, detail: `Step ${index + 1} maps to the ${tool} tool.` })
    }
    for (const check of inferGuardrails(step)) {
      if (!guardrails.includes(check)) guardrails.push(check)
      steps.push({ kind: 'guardrail', label: 'Guardrail check', detail: check })
    }
  })

  const turn = runAgentTurn(message)
  steps.push({
    kind: 'step',
    label: 'Expected answer',
    detail: 'The local engine answered the sample message; see the expected answer below.',
  })

  return {
    simulated: true,
    playbookId: playbook.id,
    playbookTitle: version.title,
    version: version.version,
    message,
    steps,
    tools,
    guardrails,
    expectedAnswer: turn.answer,
    grounded: turn.grounded,
  }
}
