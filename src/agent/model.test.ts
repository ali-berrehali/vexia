import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createModelEngine,
  LocalModelEngine,
  MAX_HISTORY_CHARS,
  MAX_HISTORY_ENTRIES,
  RemoteModelEngine,
  resolveModelConfig,
  toTurnHistory,
} from './model'
import { DEFAULT_SETTINGS, saveSettings } from './settings'

const VALID_REMOTE_TURN = {
  answer: 'Remote answer.',
  grounded: true,
  citations: [],
  trace: [{ kind: 'intent', label: 'Understand intent', detail: 'Remote.' }],
  tools: [],
  explanation: 'Remote explanation.',
  escalated: false,
}

function mockFetch(response: { ok: boolean; status: number; json: unknown }) {
  return vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status,
    json: async () => response.json,
  })
}

describe('model layer', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    // resolveModelConfig reads the saved workspace settings; keep
    // each test on the defaults.
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('the local engine answers through the demo engine', async () => {
    const engine = new LocalModelEngine()
    expect(engine.name).toBe('local-engine')
    const turn = await engine.generate('Refund order ORD-1042')
    expect(turn.grounded).toBe(true)
    expect(turn.answer).toContain('ORD-1042')
    expect(turn.worker).toBe('refund')
  })

  it('defaults to the local engine when no provider is configured', () => {
    expect(createModelEngine().name).toBe('local-engine')
    expect(resolveModelConfig().provider).toBe('local')
  })

  it('falls back to the local engine when remote is configured without a key', () => {
    vi.stubEnv('VITE_VEXIA_MODEL_PROVIDER', 'remote')
    expect(createModelEngine().name).toBe('local-engine')
  })

  it('creates the remote engine when provider and key are configured', () => {
    vi.stubEnv('VITE_VEXIA_MODEL_PROVIDER', 'remote')
    vi.stubEnv('VITE_VEXIA_MODEL_API_KEY', 'test-key-123')
    expect(createModelEngine().name).toBe('remote')
    expect(resolveModelConfig().apiKey).toBe('test-key-123')
  })

  it('reads the provider from the saved settings when the environment does not set one', () => {
    saveSettings({
      ...DEFAULT_SETTINGS,
      modelProvider: 'remote',
      modelBaseUrl: 'https://model.example.test',
      modelName: 'vexia-x',
    })
    const config = resolveModelConfig()
    expect(config.provider).toBe('remote')
    expect(config.baseUrl).toBe('https://model.example.test')
    expect(config.model).toBe('vexia-x')
    expect(config.apiKey).toBeUndefined()
    // Remote without a key still falls back to the local engine.
    expect(createModelEngine(config).name).toBe('local-engine')
  })

  it('the remote engine posts the prompt and returns the parsed turn', async () => {
    const fetchMock = mockFetch({ ok: true, status: 200, json: VALID_REMOTE_TURN })
    vi.stubGlobal('fetch', fetchMock)
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'vexia-remote-1' })
    const turn = await engine.generate('Hello')
    expect(turn.answer).toBe('Remote answer.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://model.example.test/turn')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key-123')
    expect(init.body).toContain('Hello')
  })

  it('the remote engine rejects on a non-ok status without leaking the key', async () => {
    vi.stubGlobal('fetch', mockFetch({ ok: false, status: 500, json: {} }))
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    await expect(engine.generate('Hello')).rejects.toThrow('status 500')
    await expect(engine.generate('Hello')).rejects.toThrow(/^(?!.*test-key-123).*$/s)
  })

  it('the remote engine rejects a response whose JSON cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error('bad json')
        },
      }),
    )
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    await expect(engine.generate('Hello')).rejects.toThrow('cannot read')
  })

  it('the remote engine rejects every malformed response shape', async () => {
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    const badPayloads: unknown[] = [
      'not an object',
      { ...VALID_REMOTE_TURN, grounded: 'yes' },
      { ...VALID_REMOTE_TURN, explanation: 42 },
      { ...VALID_REMOTE_TURN, escalated: 'no' },
      { ...VALID_REMOTE_TURN, citations: 'none' },
      { ...VALID_REMOTE_TURN, tools: null },
    ]
    for (const payload of badPayloads) {
      vi.stubGlobal('fetch', mockFetch({ ok: true, status: 200, json: payload }))
      await expect(engine.generate('Hello')).rejects.toThrow('cannot use')
    }
  })

  it('the remote engine rejects a response it cannot use as a turn', async () => {
    vi.stubGlobal('fetch', mockFetch({ ok: true, status: 200, json: { answer: 42 } }))
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    await expect(engine.generate('Hello')).rejects.toThrow('cannot use')
  })

  it('the remote engine rejects when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    await expect(engine.generate('Hello')).rejects.toThrow('could not be reached')
  })

  it('the remote engine rejects malformed array elements (null step, object label)', async () => {
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'test-key-123', model: 'm' })
    for (const payload of [
      { ...VALID_REMOTE_TURN, trace: [null] },
      { ...VALID_REMOTE_TURN, trace: [{ kind: 'intent', label: { text: 'x' }, detail: 'd' }] },
      { ...VALID_REMOTE_TURN, citations: [{ id: 'KB-1', kind: 'nope', title: 't' }] },
    ]) {
      vi.stubGlobal('fetch', mockFetch({ ok: true, status: 200, json: payload }))
      await expect(engine.generate('Hello')).rejects.toThrow('cannot use')
    }
  })

  it('the remote engine gives up after its timeout instead of hanging', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'k', model: 'm', timeoutMs: 20 })
    await expect(engine.generate('Hello')).rejects.toThrow('did not answer within')
  })

  it('the remote engine reports a timeout while reading the body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
            }),
        }),
      ),
    )
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'k', model: 'm', timeoutMs: 20 })
    await expect(engine.generate('Hello')).rejects.toThrow('did not answer within')
  })

  it('the remote engine sends the conversation history so a model can follow up', async () => {
    const fetchMock = mockFetch({ ok: true, status: 200, json: VALID_REMOTE_TURN })
    vi.stubGlobal('fetch', fetchMock)
    const engine = new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'k', model: 'm' })
    await engine.generate('yes, refund it', [
      { role: 'user', text: 'Where is ORD-1043?' },
      { role: 'agent', text: 'Delivered.' },
    ])
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as { prompt: string; history: unknown[] }
    expect(body.prompt).toBe('yes, refund it')
    expect(body.history).toEqual([
      { role: 'user', text: 'Where is ORD-1043?' },
      { role: 'agent', text: 'Delivered.' },
    ])
  })

  it('the remote engine leaves history out when there is none', async () => {
    const fetchMock = mockFetch({ ok: true, status: 200, json: VALID_REMOTE_TURN })
    vi.stubGlobal('fetch', fetchMock)
    await new RemoteModelEngine({ baseUrl: 'https://model.example.test', apiKey: 'k', model: 'm' }).generate('Hi')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.body as string).not.toContain('history')
  })

  it('toTurnHistory keeps the last messages within the server limits', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ role: (i % 2 ? 'agent' : 'user') as 'user' | 'agent', text: `m${i}` }))
    const history = toTurnHistory([...many, { role: 'user', text: '   ' }, { role: 'agent', text: 'x'.repeat(5000) }])
    expect(history).toHaveLength(MAX_HISTORY_ENTRIES)
    expect(history.at(-1)!.text).toHaveLength(MAX_HISTORY_CHARS)
    expect(history.some((entry) => entry.text.trim() === '')).toBe(false)
  })
})
