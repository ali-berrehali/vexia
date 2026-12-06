import type {
  AgentTurn,
  ChatMessage,
  Citation,
  Order,
  PendingAction,
  ToolCall,
  ToolName,
  TraceStep,
  TraceStepKind,
  WorkerName,
} from './types'

/**
 * Deep shape checks for data the app did not produce in this session:
 * a remote `/turn` reply and a localStorage checkpoint. Every element
 * of every array is checked (types and enums), so a malformed record
 * is rejected before React renders it — a `null` trace step or an
 * object where a string belongs can never reach the UI.
 */

const TRACE_KINDS: readonly TraceStepKind[] = ['intent', 'supervisor', 'retrieve', 'tool', 'guardrail', 'answer', 'handoff']
const CITATION_KINDS: readonly Citation['kind'][] = ['article', 'order', 'customer', 'policy']
const TOOL_NAMES: readonly ToolName[] = ['lookupOrder', 'lookupCustomer', 'getPolicy', 'draftReply', 'escalate']
const WORKER_NAMES: readonly WorkerName[] = ['refund', 'tracking', 'subscription', 'escalation', 'fallback']
const ORDER_STATUSES: readonly Order['status'][] = ['shipped', 'processing', 'delivered', 'refunded']

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAllowedValue<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

function isMissingOrString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isWholeNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isListOf<T>(value: unknown, check: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every((item) => check(item))
}

export function isCitation(value: unknown): value is Citation {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isAllowedValue(value.kind, CITATION_KINDS) &&
    typeof value.title === 'string'
  )
}

export function isTraceStep(value: unknown): value is TraceStep {
  return (
    isRecord(value) &&
    isAllowedValue(value.kind, TRACE_KINDS) &&
    typeof value.label === 'string' &&
    typeof value.detail === 'string'
  )
}

export function isToolCall(value: unknown): value is ToolCall {
  return (
    isRecord(value) &&
    isAllowedValue(value.tool, TOOL_NAMES) &&
    isRecord(value.args) &&
    Object.values(value.args).every((arg) => typeof arg === 'string') &&
    typeof value.result === 'string'
  )
}

export function isOrder(value: unknown): value is Order {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.customerId === 'string' &&
    typeof value.item === 'string' &&
    isWholeNonNegative(value.amountCents) &&
    isAllowedValue(value.status, ORDER_STATUSES) &&
    typeof value.tracking === 'string' &&
    (value.refunds === undefined ||
      isListOf(
        value.refunds,
        (refund): refund is { actionId: string; amountCents: number } =>
          isRecord(refund) && typeof refund.actionId === 'string' && isWholeNonNegative(refund.amountCents),
      ))
  )
}

export function isPendingAction(value: unknown): value is PendingAction {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isAllowedValue(value.kind, ['refund', 'cancel-subscription'] as const) &&
    isMissingOrString(value.orderId) &&
    isMissingOrString(value.customerId) &&
    (value.amountCents === undefined || isWholeNonNegative(value.amountCents)) &&
    typeof value.summary === 'string' &&
    isAllowedValue(value.status, ['pending', 'approved', 'rejected'] as const) &&
    typeof value.createdAt === 'string'
  )
}

/** The fields every turn carries, local or remote. */
function hasTurnFields(value: Record<string, unknown>): boolean {
  return (
    typeof value.answer === 'string' &&
    typeof value.grounded === 'boolean' &&
    typeof value.explanation === 'string' &&
    typeof value.escalated === 'boolean' &&
    isListOf(value.citations, isCitation) &&
    isListOf(value.trace, isTraceStep) &&
    isListOf(value.tools, isToolCall)
  )
}

/** A full AgentTurn as the local engine produces it (used for checkpoints). */
export function isAgentTurn(value: unknown): value is AgentTurn {
  if (!isRecord(value) || !hasTurnFields(value)) return false
  if (!isAllowedValue(value.worker, WORKER_NAMES)) return false
  if (value.generative !== undefined) {
    if (!isRecord(value.generative) || value.generative.type !== 'order-card' || !isOrder(value.generative.order)) {
      return false
    }
  }
  if (value.requiresApproval !== undefined && typeof value.requiresApproval !== 'boolean') return false
  if (value.pendingAction !== undefined && !isPendingAction(value.pendingAction)) return false
  return true
}

export function isChatMessage(value: unknown): value is ChatMessage {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isAllowedValue(value.role, ['user', 'agent'] as const) &&
    typeof value.text === 'string' &&
    (value.turn === undefined || isAgentTurn(value.turn))
  )
}

/**
 * Validate a remote `/turn` response. Every element of `citations`,
 * `trace`, and `tools` must have the documented shape; anything else
 * rejects the whole reply (returns null). Optional worker, generative,
 * approval, and pending-action fields are preserved only when they pass
 * the same deep checks as a local turn.
 */
export function parseRemoteTurn(data: unknown): AgentTurn | null {
  if (!isRecord(data) || !hasTurnFields(data)) return null
  const worker = data.worker === undefined ? 'fallback' : data.worker
  if (!isAllowedValue(worker, WORKER_NAMES)) return null
  if (data.generative !== undefined &&
      (!isRecord(data.generative) || data.generative.type !== 'order-card' || !isOrder(data.generative.order))) {
    return null
  }
  if (data.requiresApproval !== undefined && typeof data.requiresApproval !== 'boolean') return null
  if (data.pendingAction !== undefined && !isPendingAction(data.pendingAction)) return null
  return {
    answer: data.answer as string,
    grounded: data.grounded as boolean,
    citations: data.citations as Citation[],
    trace: data.trace as TraceStep[],
    tools: data.tools as ToolCall[],
    explanation: data.explanation as string,
    escalated: data.escalated as boolean,
    worker,
    ...(data.generative !== undefined ? { generative: data.generative as unknown as AgentTurn['generative'] } : {}),
    ...(data.requiresApproval !== undefined ? { requiresApproval: data.requiresApproval as boolean } : {}),
    ...(data.pendingAction !== undefined ? { pendingAction: data.pendingAction as PendingAction } : {}),
  }
}
