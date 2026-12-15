import { runAgentTurn } from './engine'
import { loadSettings } from './settings'
import type { AgentTurn } from './types'
import { parseRemoteTurn } from './validate'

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
 *   VITE_VEXIA_MODEL_BASE_URL=...      # default: http://localhost:8080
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

/** One earlier chat message, sent to a remote engine as context. */
export interface TurnHistoryEntry {
  role: 'user' | 'agent'
  text: string
}

/** The server accepts at most this many history entries of this length. */
export const MAX_HISTORY_ENTRIES = 12
export const MAX_HISTORY_CHARS = 2000

/**
 * The last messages of a conversation, trimmed to what `POST /turn`
 * accepts, so a real model can follow up ("yes, refund it") on what
 * was said before.
 */
export function toTurnHistory(messages: readonly { role: 'user' | 'agent'; text: string }[]): TurnHistoryEntry[] {
  return messages
    .filter((message) => message.text.trim() !== '')
    .slice(-MAX_HISTORY_ENTRIES)
    .map((message) => ({ role: message.role, text: message.text.slice(0, MAX_HISTORY_CHARS) }))
}

export interface ModelEngine {
  readonly name: string
  generate(prompt: string, history?: readonly TurnHistoryEntry[]): Promise<AgentTurn>
}

export class LocalModelEngine implements ModelEngine {
  readonly name = 'local-engine'

  async generate(prompt: string): Promise<AgentTurn> {
    return runAgentTurn(prompt)
  }
}

export interface RemoteModelConfig {
  baseUrl: string
  apiKey: string
  model: string
  /** Give up on the request after this many milliseconds (default 20 s). */
  timeoutMs?: number
}

export const REMOTE_TIMEOUT_MS = 20_000

export class RemoteModelEngine implements ModelEngine {
  readonly name = 'remote'
  private readonly config: RemoteModelConfig

  constructor(config: RemoteModelConfig) {
    this.config = config
  }

  async generate(prompt: string, history: readonly TurnHistoryEntry[] = []): Promise<AgentTurn> {
    const url = `${this.config.baseUrl.replace(/\/$/, '')}/turn`
    // A hung backend must not hang the chat: abort after the timeout,
    // which covers both the request and reading the body.
    const controller = new AbortController()
    const timeoutMs = this.config.timeoutMs ?? REMOTE_TIMEOUT_MS
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const timeoutError = () =>
      new Error(`The remote model did not answer within ${Math.round(timeoutMs / 1000)} seconds. The local engine was not used.`)
    try {
      let response: Response
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify({
            prompt,
            model: this.config.model,
            ...(history.length > 0 ? { history: toTurnHistory(history) } : {}),
          }),
          signal: controller.signal,
        })
      } catch {
        if (controller.signal.aborted) throw timeoutError()
        throw new Error('The remote model could not be reached. Check the model provider settings.')
      }
      if (!response.ok) {
        throw new Error(`The remote model returned status ${response.status}. The local engine was not used.`)
      }
      let data: unknown
      try {
        data = (await response.json()) as unknown
      } catch {
        if (controller.signal.aborted) throw timeoutError()
        throw new Error('The remote model returned a response the app cannot read. The local engine was not used.')
      }
      const turn = parseRemoteTurn(data)
      if (!turn) {
        throw new Error('The remote model returned a response the app cannot use. The local engine was not used.')
      }
      return turn
    } finally {
      clearTimeout(timer)
    }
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
