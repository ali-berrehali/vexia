import type { ChatMessage, PendingAction } from './types'
import { isChatMessage, isPendingAction, isRecord } from './validate'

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
 * ignored, never trusted: every message, turn, trace step, citation,
 * tool call and action is shape-checked (src/agent/validate.ts), and
 * a checkpoint holding any bad record is thrown away whole.
 *
 * At most the newest MAX_STORED_MESSAGES messages are kept, so the
 * checkpoint cannot grow without limit. `saveCheckpoint` reports
 * whether the write landed, so the chat can tell the user when
 * persistence has stopped (storage full, private mode).
 */

export interface ChatCheckpoint {
  version: 1
  messages: ChatMessage[]
  pendingAction: PendingAction | null
  escalated: boolean
  executedActions: PendingAction[]
}

export const CHECKPOINT_KEY = 'vexia.chat.checkpoint.v1'

/** The checkpoint keeps at most this many (newest) messages. */
export const MAX_STORED_MESSAGES = 200

/**
 * Save the checkpoint. Returns false when storage is unavailable
 * (private mode, quota): the chat keeps working in memory, but the
 * caller should tell the user the conversation will not survive a
 * reload.
 */
export function saveCheckpoint(checkpoint: ChatCheckpoint): boolean {
  const trimmed: ChatCheckpoint =
    checkpoint.messages.length > MAX_STORED_MESSAGES
      ? { ...checkpoint, messages: checkpoint.messages.slice(-MAX_STORED_MESSAGES) }
      : checkpoint
  try {
    window.localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(trimmed))
    return true
  } catch {
    return false
  }
}

function isCheckpoint(value: unknown): value is ChatCheckpoint {
  if (!isRecord(value)) return false
  return (
    value.version === 1 &&
    Array.isArray(value.messages) &&
    value.messages.every((message) => isChatMessage(message)) &&
    (value.pendingAction === null || isPendingAction(value.pendingAction)) &&
    typeof value.escalated === 'boolean' &&
    Array.isArray(value.executedActions) &&
    value.executedActions.every((action) => isPendingAction(action))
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

/** Forget the saved conversation (the chat's "New conversation" control). */
export function clearCheckpoint(): void {
  try {
    window.localStorage.removeItem(CHECKPOINT_KEY)
  } catch {
    // Best-effort, same as save.
  }
}
