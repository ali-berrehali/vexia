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
}

export interface Order {
  id: string
  customerId: string
  item: string
  amountCents: number
  status: 'shipped' | 'processing' | 'delivered' | 'refunded'
  tracking: string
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
}
