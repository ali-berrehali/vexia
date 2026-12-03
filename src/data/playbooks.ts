import type { Playbook, PlaybookVersion } from '../agent/types'
import type { DataProvider } from './provider'

export interface PlaybookInput {
  title: string
  steps: string[]
  status: 'draft' | 'live'
}

/**
 * Summarise what changed between two playbook versions, in plain
 * language, for the version history view: title change, steps added
 * or removed, and which numbered steps changed.
 */
export function describePlaybookChange(previous: Pick<Playbook, 'title' | 'steps'>, next: Pick<Playbook, 'title' | 'steps'>): string {
  const changes: string[] = []
  if (previous.title !== next.title) {
    changes.push(`Title changed from "${previous.title}" to "${next.title}".`)
  }
  const maxSteps = Math.max(previous.steps.length, next.steps.length)
  for (let i = 0; i < maxSteps; i += 1) {
    const oldStep = previous.steps[i]
    const newStep = next.steps[i]
    if (oldStep === undefined && newStep !== undefined) {
      changes.push(`Step ${i + 1} added: "${newStep}".`)
    } else if (oldStep !== undefined && newStep === undefined) {
      changes.push(`Step ${i + 1} removed: "${oldStep}".`)
    } else if (oldStep !== newStep) {
      changes.push(`Step ${i + 1} changed from "${oldStep}" to "${newStep}".`)
    }
  }
  return changes.length > 0 ? changes.join(' ') : 'No content change.'
}

/**
 * Save a playbook through its provider. Creating a playbook starts at
 * version 1; every save of an existing playbook creates a new version
 * and appends it to the version history, so no edit is ever lost.
 */
export function savePlaybook(
  provider: DataProvider<Playbook>,
  input: PlaybookInput,
  existingId?: string,
  now: string = new Date().toISOString(),
): Playbook {
  if (!existingId) {
    const version: PlaybookVersion = {
      version: 1,
      title: input.title,
      steps: input.steps,
      changeSummary: 'Initial version.',
      updatedAt: now,
    }
    return provider.create({
      title: input.title,
      steps: input.steps,
      status: input.status,
      version: 1,
      updatedAt: now,
      versions: [version],
    })
  }
  const previous = provider.getOne(existingId)
  if (!previous) throw new Error(`Playbook ${existingId} not found.`)
  const nextVersion = previous.version + 1
  const version: PlaybookVersion = {
    version: nextVersion,
    title: input.title,
    steps: input.steps,
    changeSummary: describePlaybookChange(previous, input),
    updatedAt: now,
  }
  const updated = provider.update(existingId, {
    title: input.title,
    steps: input.steps,
    status: input.status,
    version: nextVersion,
    updatedAt: now,
    versions: [...previous.versions, version],
  })
  if (!updated) throw new Error(`Playbook ${existingId} could not be saved.`)
  return updated
}
