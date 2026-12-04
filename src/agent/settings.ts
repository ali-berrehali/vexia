/**
 * Workspace settings (Phase 4). Stored in the browser's localStorage
 * under one versioned key; loading validates every field and falls
 * back to the default for anything missing or malformed, so a bad or
 * old stored value can never break the workspace.
 *
 * What the settings actually do (not decoration):
 * - `refundApprovalLimitCents`: refunds at or below this amount are
 *   issued by the agent without a human approval (0 = every refund
 *   needs approval). Read by the refund worker and the order card.
 * - `requireApprovalForCancellation`: when off, the agent cancels a
 *   subscription without routing it through the approval gate.
 * - `escalateOnUngrounded`: when on, a question with no grounding is
 *   handed to a human instead of ending with a refusal.
 * - `modelProvider` / `modelBaseUrl` / `modelName`: the model layer
 *   reads these when no environment variable is set (see
 *   src/agent/model.ts). The API key is NEVER stored here — it only
 *   comes from the environment, and the settings page says so.
 */

export interface WorkspaceSettings {
  workspaceName: string
  modelProvider: 'local' | 'remote'
  modelBaseUrl: string
  modelName: string
  /** Refund amounts at or below this (cents) skip the approval gate. 0 = every refund needs approval. */
  refundApprovalLimitCents: number
  requireApprovalForCancellation: boolean
  /** Ungrounded turns escalate to a human instead of ending with a refusal. */
  escalateOnUngrounded: boolean
}

export const SETTINGS_STORAGE_KEY = 'vexia-settings-v1'

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  workspaceName: 'Vexia demo workspace',
  modelProvider: 'local',
  modelBaseUrl: 'http://localhost:8787',
  modelName: 'vexia-remote-1',
  refundApprovalLimitCents: 0,
  requireApprovalForCancellation: true,
  escalateOnUngrounded: false,
}

const MAX_REFUND_LIMIT_CENTS = 100000

type SettingsErrors = Partial<Record<keyof WorkspaceSettings, string>>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function validUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

/** Field-level validation; an empty object means the settings are valid. */
export function validateSettings(input: Partial<WorkspaceSettings>): SettingsErrors {
  const errors: SettingsErrors = {}
  if (input.workspaceName !== undefined) {
    if (typeof input.workspaceName !== 'string' || input.workspaceName.trim() === '') {
      errors.workspaceName = 'A workspace name is required.'
    } else if (input.workspaceName.trim().length > 80) {
      errors.workspaceName = 'Keep the workspace name under 80 characters.'
    }
  }
  if (input.modelProvider !== undefined && input.modelProvider !== 'local' && input.modelProvider !== 'remote') {
    errors.modelProvider = 'Choose the local demo engine or a remote provider.'
  }
  if (input.modelBaseUrl !== undefined && !validUrl(input.modelBaseUrl)) {
    errors.modelBaseUrl = 'Enter a valid base URL, for example http://localhost:8787.'
  }
  if (input.modelName !== undefined) {
    if (typeof input.modelName !== 'string' || input.modelName.trim() === '') {
      errors.modelName = 'A model name is required.'
    }
  }
  if (input.refundApprovalLimitCents !== undefined) {
    if (!Number.isInteger(input.refundApprovalLimitCents) || input.refundApprovalLimitCents < 0) {
      errors.refundApprovalLimitCents = 'Enter a whole-dollar amount of $0 or more.'
    } else if (input.refundApprovalLimitCents > MAX_REFUND_LIMIT_CENTS) {
      errors.refundApprovalLimitCents = 'Keep the auto-approval limit at $1,000 or less.'
    }
  }
  if (input.requireApprovalForCancellation !== undefined && typeof input.requireApprovalForCancellation !== 'boolean') {
    errors.requireApprovalForCancellation = 'Choose yes or no.'
  }
  if (input.escalateOnUngrounded !== undefined && typeof input.escalateOnUngrounded !== 'boolean') {
    errors.escalateOnUngrounded = 'Choose yes or no.'
  }
  return errors
}

function readStored(): Record<string, unknown> {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Load the stored settings, validated field by field over the defaults. */
export function loadSettings(): WorkspaceSettings {
  const stored = readStored()
  const merged: WorkspaceSettings = { ...DEFAULT_SETTINGS, ...stored } as WorkspaceSettings
  const errors = validateSettings(merged)
  const settings: WorkspaceSettings = { ...DEFAULT_SETTINGS }
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof WorkspaceSettings)[]) {
    if (!errors[key]) {
      settings[key] = merged[key] as never
    }
  }
  if (typeof settings.workspaceName === 'string') settings.workspaceName = settings.workspaceName.trim()
  if (typeof settings.modelBaseUrl === 'string') settings.modelBaseUrl = settings.modelBaseUrl.trim()
  if (typeof settings.modelName === 'string') settings.modelName = settings.modelName.trim()
  return settings
}

/**
 * Persist settings that have already passed `validateSettings`.
 * Reports whether the write actually landed, so the caller never
 * claims a save that did not happen (private mode, quota).
 */
export function saveSettings(settings: WorkspaceSettings): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
    return true
  } catch {
    // Storage can be unavailable (private mode, quota) — the workspace
    // keeps running on the in-memory defaults.
    return false
  }
}

/** Remove the stored settings; the next load returns the defaults. */
export function resetSettings(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(SETTINGS_STORAGE_KEY)
  } catch {
    // Nothing to reset when storage is unavailable.
  }
}
