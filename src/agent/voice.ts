/**
 * Voice service (Phase 3). A thin wrapper over the browser Web Speech
 * APIs — SpeechRecognition for input, speechSynthesis for output.
 * Every function degrades honestly: when the browser has no speech
 * support it returns `null` / `false` instead of throwing, and the UI
 * shows a disabled Voice button with an explanation. Vexia itself
 * never keeps audio and never sends it to any Vexia server. The
 * recognition itself is performed by the browser's speech engine, and
 * some browsers (Chrome, for example) send the audio up to the
 * vendor's cloud service for transcription, so whether audio leaves
 * the device is up to the browser in use. Tests mock the browser APIs
 * — they never need a real microphone.
 */

export interface SpeechRecognitionResultLike {
  0: { transcript: string }
  isFinal: boolean
  length: number
}

export interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>
  resultIndex: number
}

export interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

type WindowWithSpeech = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor
  webkitSpeechRecognition?: SpeechRecognitionConstructor
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null
  const w = window as WindowWithSpeech
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
}

export interface ListenHandle {
  stop(): void
  abort(): void
}

export interface ListenCallbacks {
  onTranscript: (transcript: string, isFinal: boolean) => void
  onEnd?: () => void
  onError?: (message: string) => void
}

/**
 * Start listening. Returns a handle to stop, or `null` when the
 * browser has no speech recognition. Interim results are reported as
 * they arrive; final results are flagged `isFinal`.
 */
export function startListening(callbacks: ListenCallbacks): ListenHandle | null {
  const Ctor = getSpeechRecognitionConstructor()
  if (!Ctor) return null
  const recognition = new Ctor()
  recognition.lang = 'en-US'
  recognition.interimResults = true
  recognition.continuous = false
  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i]
      callbacks.onTranscript(result[0].transcript, result.isFinal)
    }
  }
  recognition.onend = () => callbacks.onEnd?.()
  recognition.onerror = (event) => callbacks.onError?.(event.error ? `Voice input failed: ${event.error}.` : 'Voice input failed.')
  recognition.start()
  return {
    stop: () => recognition.stop(),
    abort: () => recognition.abort(),
  }
}

export interface SpeakHandle {
  stop(): void
}

export interface SpeakCallbacks {
  onEnd?: () => void
  onError?: (message: string) => void
}

/**
 * Read text aloud. Returns a handle to stop, or `null` when the
 * browser has no speech synthesis. Any speech already playing is
 * stopped first, so two replies never talk over each other.
 */
export function speakText(text: string, callbacks: SpeakCallbacks = {}): SpeakHandle | null {
  if (!isSpeechSynthesisSupported()) return null
  const synthesis = window.speechSynthesis
  synthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-US'
  utterance.onend = () => callbacks.onEnd?.()
  utterance.onerror = () => callbacks.onError?.('Voice output failed.')
  synthesis.speak(utterance)
  return { stop: () => synthesis.cancel() }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
}
