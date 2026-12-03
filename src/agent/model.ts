import { runAgentTurn } from './engine'
import { loadSettings } from './settings'
import type { AgentTurn, Citation, ToolCall, TraceStep } from './types'

/**
 * Provider-agnostic model layer (Phase 3). The app talks to a
 * `ModelEngine`, never to a concrete model. The default is the local
 * demo engine — deterministic, offline, no keys. A remote engine is
 * pluggable behind environment variables and is used only when both
 * a provider and a key are configured; the key is never committed,
 * never logged, and never appears in an error message.
 *
 * Environment (Vite `.env`, never committed):
 *   VITE_VEXIA_MODEL_PROVIDER=remote   # default: local
 *   VITE_VEXIA_MODEL_API_KEY=...       # required for remote
 *   VITE_VEXIA_MODEL_BASE_URL=...      # default: http://localhost:8787
 *   VITE_VEXIA_MODEL_NAME=...          # default: vexia-remote-1
 *
 * The workspace settings (Phase 4) fill in the provider, base URL,
 * and model name when no environment variable sets them; the API key
 * only ever comes from the environment and is never stored.
 *
 * The remote endpoint is a plain integration point (POST /turn with
 * `{ prompt }`, JSON `AgentTurn` back). In production the key belongs
 * in a server-side proxy, not in a browser bundle — this layer only
 * defines the contract.
 */

export interface ModelEngine {
  readonly name: string
  generate(prompt: string): Promise<AgentTurn>
}

export class LocalModelEngine implements ModelEngine {
  readonly name = 'local-demo'

  async generate(prompt: string): Promise<AgentTurn> {
    return runAgentTurn(prompt)
  }
}

export interface RemoteModelConfig {
  baseUrl: string
  apiKey: string
  model: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Validate a remote response before trusting it as an AgentTurn. */
function parseRemoteTurn(data: unknown): AgentTurn | null {
  if (!isRecord(data)) return null
  if (typeof data.answer !== 'string') return null
  if (typeof data.grounded !== 'boolean') return null
  if (typeof data.explanation !== 'string') return null
  if (typeof data.escalated !== 'boolean') return null
  if (!Array.isArray(data.citations) || !Array.isArray(data.trace) || !Array.isArray(data.tools)) return null
  return {
    answer: data.answer,
    grounded: data.grounded,
    citations: data.citations as Citation[],
    trace: data.trace as TraceStep[],
    tools: data.tools as ToolCall[],
    explanation: data.explanation,
    escalated: data.escalated,
    worker: 'fallback',
  }
}

export class RemoteModelEngine implements ModelEngine {
  readonly name = 'remote'
  private readonly config: RemoteModelConfig

  constructor(config: RemoteModelConfig) {
    this.config = config
  }

  async generate(prompt: string): Promise<AgentTurn> {
    const url = `${this.config.baseUrl.replace(/\/$/, '')}/turn`
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({ prompt, model: this.config.model }),
      })
    } catch {
      throw new Error('The remote model could not be reached. Check the model provider settings.')
    }
    if (!response.ok) {
      throw new Error(`The remote model returned status ${response.status}. The demo engine was not used.`)
    }
    let data: unknown
    try {
      data = (await response.json()) as unknown
    } catch {
      throw new Error('The remote model returned a response the app cannot read. The demo engine was not used.')
    }
    const turn = parseRemoteTurn(data)
    if (!turn) {
      throw new Error('The remote model returned a response the app cannot use. The demo engine was not used.')
    }
    return turn
  }
}

export interface ModelConfig {
  provider: 'local' | 'remote'
  baseUrl: string
  model: string
  apiKey: string | undefined
}

export function resolveModelConfig(): ModelConfig {
  const env = import.meta.env
  // Environment wins; the saved workspace settings (Phase 4) fill
  // in whatever the environment does not set. The API key only ever
  // comes from the environment — it is never stored in settings.
  const settings = loadSettings()
  const provider =
    env.VITE_VEXIA_MODEL_PROVIDER === 'remote'
      ? 'remote'
      : env.VITE_VEXIA_MODEL_PROVIDER === 'local'
        ? 'local'
        : settings.modelProvider
  return {
    provider,
    baseUrl: env.VITE_VEXIA_MODEL_BASE_URL ?? settings.modelBaseUrl,
    model: env.VITE_VEXIA_MODEL_NAME ?? settings.modelName,
    apiKey: env.VITE_VEXIA_MODEL_API_KEY || undefined,
  }
}

export function createModelEngine(config: ModelConfig = resolveModelConfig()): ModelEngine {
  if (config.provider === 'remote' && config.apiKey) {
    return new RemoteModelEngine({ baseUrl: config.baseUrl, apiKey: config.apiKey, model: config.model })
  }
  return new LocalModelEngine()
}
