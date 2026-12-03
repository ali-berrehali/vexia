import { routeTurn } from './supervisor'
import type { AgentTurn } from './types'

/**
 * Deterministic demo engine — the agent loop, offline, with no network
 * calls and no API keys. Since Phase 3 the loop runs through the
 * supervisor (src/agent/supervisor.ts), which classifies the intent
 * and delegates to a specialised worker with a restricted tool set.
 * The public contract is unchanged: runAgentTurn(prompt) returns an
 * AgentTurn with the same answers, citations, traces, and refusal
 * behaviour as Phases 1–2, plus the worker that handled the turn, any
 * generative UI block, and any pending approval action.
 *
 * Grounding rule: every factual claim must come from the demo dataset.
 * A question with no grounding is refused honestly, never answered
 * from invented facts.
 */
export function runAgentTurn(prompt: string): AgentTurn {
  return routeTurn(prompt)
}
