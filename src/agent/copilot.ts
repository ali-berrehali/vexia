import { runAgentTurn } from './engine'
import type { Citation } from './types'

/**
 * Agent Assist co-pilot (Phase 4). While a human handles a
 * conversation, the agent suggests drafts the human can accept, edit,
 * or reject — it never sends anything itself. Every draft is
 * grounded: the reply draft is the demo engine's own answer (with
 * its citations), and the context summary is built only from the
 * recorded conversation and the engine's explanation.
 */

export interface CopilotSuggestion {
  id: string
  kind: 'reply' | 'summary'
  title: string
  text: string
  citations: Citation[]
}

export interface CopilotContext {
  customer: string
  topic: string
  status: string
}

/**
 * Drafts for the last customer message. Returns an empty list when
 * there is no customer message to answer.
 */
export function suggestReplies(lastCustomerMessage: string | undefined, context: CopilotContext): CopilotSuggestion[] {
  if (!lastCustomerMessage || lastCustomerMessage.trim() === '') return []
  const turn = runAgentTurn(lastCustomerMessage)
  const reply: CopilotSuggestion = {
    id: 'suggest-reply',
    kind: 'reply',
    title: turn.escalated ? 'Suggested handoff reply' : 'Suggested reply',
    text: turn.answer,
    citations: turn.citations,
  }
  const sourceList =
    turn.citations.length > 0
      ? `Sources the agent used: ${turn.citations.map((citation) => `${citation.id} (${citation.title})`).join(', ')}.`
      : 'The agent used no workspace records for this turn.'
  const approvalNote = turn.requiresApproval
    ? ' A mutating action is waiting in the approval gate — decide on it before replying.'
    : ''
  const summary: CopilotSuggestion = {
    id: 'suggest-summary',
    kind: 'summary',
    title: 'Context summary for the human agent',
    text:
      `${context.customer} — ${context.topic}. Status: ${context.status}. ` +
      `The agent's reasoning: ${turn.explanation} ${sourceList}` +
      `${turn.escalated ? ' The agent handed this conversation off.' : ''}${approvalNote}`,
    citations: turn.citations,
  }
  return [reply, summary]
}
