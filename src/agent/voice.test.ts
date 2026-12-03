import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  startListening,
  stopSpeaking,
  type SpeechRecognitionLike,
} from './voice'

/** Minimal fake SpeechRecognition — tests drive it by calling its handlers. */
class FakeRecognition implements SpeechRecognitionLike {
  static instances: FakeRecognition[] = []
  lang = ''
  interimResults = false
  continuous = false
  onresult: SpeechRecognitionLike['onresult'] = null
  onend: SpeechRecognitionLike['onend'] = null
  onerror: SpeechRecognitionLike['onerror'] = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()

  constructor() {
    FakeRecognition.instances.push(this)
  }
}

class FakeUtterance {
  text: string
  lang = ''
  onend: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(text: string) {
    this.text = text
  }
}

describe('voice service', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    FakeRecognition.instances = []
    vi.restoreAllMocks()
  })

  it('reports no speech recognition support in jsdom', () => {
    expect(isSpeechRecognitionSupported()).toBe(false)
    expect(startListening({ onTranscript: () => {} })).toBeNull()
  })

  it('reports no speech synthesis support in jsdom', () => {
    expect(isSpeechSynthesisSupported()).toBe(false)
    expect(speakText('Hello')).toBeNull()
  })

  it('delivers final transcripts from recognition results', () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    expect(isSpeechRecognitionSupported()).toBe(true)
    const transcripts: Array<{ text: string; isFinal: boolean }> = []
    const handle = startListening({
      onTranscript: (transcript, isFinal) => transcripts.push({ text: transcript, isFinal }),
    })
    expect(handle).not.toBeNull()
    const recognition = FakeRecognition.instances[0]
    expect(recognition.start).toHaveBeenCalledTimes(1)
    expect(recognition.lang).toBe('en-US')
    recognition.onresult?.({
      results: [{ 0: { transcript: 'Where is order ORD-1042?' }, isFinal: true, length: 1 }],
      resultIndex: 0,
    })
    expect(transcripts).toEqual([{ text: 'Where is order ORD-1042?', isFinal: true }])
  })

  it('reports interim transcripts separately from final ones', () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    const transcripts: Array<{ text: string; isFinal: boolean }> = []
    startListening({ onTranscript: (t, f) => transcripts.push({ text: t, isFinal: f }) })
    FakeRecognition.instances[0].onresult?.({
      results: [{ 0: { transcript: 'Where is' }, isFinal: false, length: 1 }],
      resultIndex: 0,
    })
    expect(transcripts).toEqual([{ text: 'Where is', isFinal: false }])
  })

  it('calls onEnd when recognition ends and stop()/abort() stop it', () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    const onEnd = vi.fn()
    const handle = startListening({ onTranscript: () => {}, onEnd })
    FakeRecognition.instances[0].onend?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
    handle?.stop()
    expect(FakeRecognition.instances[0].stop).toHaveBeenCalledTimes(1)
    handle?.abort()
    expect(FakeRecognition.instances[0].abort).toHaveBeenCalledTimes(1)
  })

  it('reports recognition errors', () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    const onError = vi.fn()
    startListening({ onTranscript: () => {}, onError })
    FakeRecognition.instances[0].onerror?.({ error: 'not-allowed' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0]).toContain('not-allowed')
  })

  it('reports a generic message when recognition gives no error code', () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    const onError = vi.fn()
    startListening({ onTranscript: () => {}, onError })
    FakeRecognition.instances[0].onerror?.({ error: '' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0]).toBe('Voice input failed.')
  })

  it('falls back to webkitSpeechRecognition when SpeechRecognition is absent', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    expect(isSpeechRecognitionSupported()).toBe(true)
    expect(startListening({ onTranscript: () => {} })).not.toBeNull()
  })

  it('speaks text through speechSynthesis and stops on request', () => {
    const speak = vi.fn()
    const cancel = vi.fn()
    vi.stubGlobal('speechSynthesis', { speak, cancel })
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    expect(isSpeechSynthesisSupported()).toBe(true)
    const handle = speakText('Order ORD-1042 is shipped.')
    expect(handle).not.toBeNull()
    expect(cancel).toHaveBeenCalledTimes(1) // previous speech stopped first
    expect(speak).toHaveBeenCalledTimes(1)
    const utterance = speak.mock.calls[0][0] as FakeUtterance
    expect(utterance.text).toBe('Order ORD-1042 is shipped.')
    const onEnd = vi.fn()
    const onError = vi.fn()
    const second = speakText('Second message.', { onEnd, onError })
    expect(second).not.toBeNull()
    const secondUtterance = speak.mock.calls[1][0] as FakeUtterance
    secondUtterance.onend?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
    secondUtterance.onerror?.()
    expect(onError).toHaveBeenCalledTimes(1)
    handle?.stop()
    expect(cancel).toHaveBeenCalledTimes(3)
  })

  it('stopSpeaking cancels synthesis', () => {
    const cancel = vi.fn()
    vi.stubGlobal('speechSynthesis', { speak: vi.fn(), cancel })
    stopSpeaking()
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})
