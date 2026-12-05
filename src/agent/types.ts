/**
 * Agent domain types — the typed state the agent loop carries.
 * The loop is a small deterministic state machine (inspired by the
 * ReAct / supervisor patterns): intent → retrieve → act → answer,
 * with every step recorded so the run is explainable and auditable.
 */

export type ToolName =
  | 'lookupOrder'
  | 'lookupCustomer'
  | 'getPolicy'
  | 'draftReply'
  | 'escalate'

export interface ToolCall {
  tool: ToolName
  args: Record<string, string>
  /** Human-readable summary of what the tool returned. */
  result: string
}

export interface Citation {
  /** "KB-1" for a knowledge article, "ORD-1042" for an order, … */
  id: string
  kind: 'article' | 'order' | 'customer' | 'policy'
  title: string
}

export type TraceStepKind =
  | 'intent'
  | 'supervisor'
  | 'retrieve'
  | 'tool'
  | 'guardrail'
  | 'answer'
  | 'handoff'

export interface TraceStep {
  kind: TraceStepKind
  label: string
  detail: string
}

/** The specialised worker that handled a turn (Phase 3 supervisor). */
export type WorkerName = 'refund' | 'tracking' | 'subscription' | 'escalation' | 'fallback'

export const WORKER_LABELS: Record<WorkerName, string> = {
  refund: 'Refund',
  tracking: 'Order tracking',
  subscription: 'Subscription',
  escalation: 'Escalation',
  fallback: 'General',
}

/**
 * Generative UI — a rich block the agent renders inline in the
 * conversation instead of plain text. Phase 3 ships one block type:
 * an order card. The card's actions never execute silently: a Refund
 * goes through the human approval gate (see PendingAction).
 */
export interface GenerativeBlock {
  type: 'order-card'
  order: Order
}

export type PendingActionKind = 'refund' | 'cancel-subscription'

/**
 * A mutating action the agent has prepared but NOT executed. It sits
 * in the approval gate until a human approves, rejects, or edits it.
 * Nothing in the workspace changes while an action is pending.
 */
export interface PendingAction {
  id: string
  kind: PendingActionKind
  orderId?: string
  customerId?: string
  /** Refund amount in cents; defaults to the full order amount. */
  amountCents?: number
  summary: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
}

export interface AgentTurn {
  /** The assistant's reply text. */
  answer: string
  /** True when every factual claim in the answer is backed by a citation. */
  grounded: boolean
  citations: Citation[]
  trace: TraceStep[]
  tools: ToolCall[]
  /** Why the agent answered this way — shown as "Why this answer". */
  explanation: string
  /** True when the agent hands the conversation to a human. */
  escalated: boolean
  /** The specialised worker that handled this turn. */
  worker: WorkerName
  /** Generative UI rendered inline with the answer, if any. */
  generative?: GenerativeBlock
  /** True when the turn prepared a mutating action that needs approval. */
  requiresApproval?: boolean
  /** The action waiting in the approval gate, if any. */
  pendingAction?: PendingAction
}

export interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  text: string
  turn?: AgentTurn
}

export interface KnowledgeArticle {
  id: string
  title: string
  body: string
}

export interface Customer {
  id: string
  name: string
  email: string
  plan: string
  /**
   * Set once an approved cancellation has run: the plan keeps working
   * until the end of the billing period, then ends. A further
   * cancellation is refused.
   */
  subscriptionCancelled?: boolean
}

export interface Order {
  id: string
  customerId: string
  item: string
  amountCents: number
  status: 'shipped' | 'processing' | 'delivered' | 'refunded'
  tracking: string
  /**
   * Refunds already paid out on this order (one entry per executed
   * refund action). A partial refund leaves the status alone and the
   * remainder still refundable; the status flips to 'refunded' only
   * once the refunds add up to the full amount.
   */
  refunds?: Array<{ actionId: string; amountCents: number }>
}

export type PlaybookStatus = 'draft' | 'live'

export interface PlaybookVersion {
  version: number
  title: string
  steps: string[]
  /** Short human-readable summary of what changed in this version. */
  changeSummary: string
  updatedAt: string
}

export interface Playbook {
  id: string
  title: string
  /** Plain-language steps the agent follows, in order. */
  steps: string[]
  status: PlaybookStatus
  /** Current version number; every save creates a new version. */
  version: number
  updatedAt: string
  versions: PlaybookVersion[]
}

export interface Conversation {
  id: string
  customerId: string
  customer: string
  topic: string
  status: 'Resolved by agent' | 'Handed off'
  channel: 'Chat' | 'Voice'
  /** ISO date (YYYY-MM-DD) the conversation started. */
  startedAt: string
}
