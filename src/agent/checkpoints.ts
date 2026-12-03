import type { ChatMessage, PendingAction } from './types'

/**
 * Checkpoints (Phase 3). The conversation state — messages, the
 * pending approval action, the escalation flag, and the actions a
 * human already approved — persists in localStorage, so a reload
 * resumes the conversation from the exact spot it stopped, including
 * an approval that is still waiting for a decision. The store records
 * (orders) are re-applied from the executed actions on restore, so a
 * refunded order stays refunded after a reload.
 *
 * Nothing sensitive is stored here: the checkpoint holds only the
 * demo conversation and demo order ids. Corrupt or foreign data is
 * ignored, never trusted.
 */

export interface ChatCheckpoint {
  version: 1
  messages: ChatMessage[]
  pendingAction: PendingAction | null
  escalated: boolean
  executedActions: PendingAction[]
}

const CHECKPOINT_KEY = 'vexia.chat.checkpoint.v1'

export function saveCheckpoint(checkpoint: ChatCheckpoint): void {
  try {
    window.localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint))
  } catch {
    // Storage can be unavailable (private mode, quota) — the chat
    // still works in memory; persistence is best-effort.
  }
}

function isCheckpoint(value: unknown): value is ChatCheckpoint {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    candidate.version === 1 &&
    Array.isArray(candidate.messages) &&
    (candidate.pendingAction === null || typeof candidate.pendingAction === 'object') &&
    typeof candidate.escalated === 'boolean' &&
    Array.isArray(candidate.executedActions)
  )
}

export function loadCheckpoint(): ChatCheckpoint | null {
  try {
    const raw = window.localStorage.getItem(CHECKPOINT_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isCheckpoint(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function clearCheckpoint(): void {
  try {
    window.localStorage.removeItem(CHECKPOINT_KEY)
  } catch {
    // Best-effort, same as save.
  }
}
