import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  startListening,
  type ListenHandle,
  type SpeakHandle,
} from '../agent/voice'

/**
 * useVoice — React state around the voice service (src/agent/voice.ts).
 * Listening and speaking are independent: the user can dictate a
 * message while nothing is playing, or listen to a reply while the
 * input is idle. Both stop cleanly on unmount. The hook never throws
 * when the browser has no speech support — the `…Supported` flags
 * tell the UI to disable the controls instead.
 */
export function useVoice() {
  const recognitionSupported = useMemo(() => isSpeechRecognitionSupported(), [])
  const synthesisSupported = useMemo(() => isSpeechSynthesisSupported(), [])
  const [listening, setListening] = useState(false)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const listenHandle = useRef<ListenHandle | null>(null)
  const speakHandle = useRef<SpeakHandle | null>(null)

  const stopListening = useCallback(() => {
    listenHandle.current?.stop()
    listenHandle.current = null
    setListening(false)
  }, [])

  const startVoiceInput = useCallback(
    (onTranscript: (transcript: string, isFinal: boolean) => void) => {
      const handle = startListening({
        onTranscript,
        onEnd: () => {
          setListening(false)
          listenHandle.current = null
        },
        onError: (message) => {
          setVoiceError(message)
          setListening(false)
          listenHandle.current = null
        },
      })
      if (!handle) {
        setVoiceError('Voice input is not supported in this browser.')
        return
      }
      listenHandle.current = handle
      setListening(true)
      setVoiceError(null)
    },
    [],
  )

  const speak = useCallback((id: string, text: string) => {
    const handle = speakText(text, {
      onEnd: () => setSpeakingId(null),
      onError: (message) => {
        setVoiceError(message)
        setSpeakingId(null)
      },
    })
    if (!handle) {
      setVoiceError('Voice output is not supported in this browser.')
      return
    }
    speakHandle.current = handle
    setSpeakingId(id)
    setVoiceError(null)
  }, [])

  const stopSpeaking = useCallback(() => {
    speakHandle.current?.stop()
    speakHandle.current = null
    setSpeakingId(null)
  }, [])

  useEffect(
    () => () => {
      listenHandle.current?.stop()
      speakHandle.current?.stop()
    },
    [],
  )

  return {
    recognitionSupported,
    synthesisSupported,
    listening,
    speakingId,
    voiceError,
    startVoiceInput,
    stopListening,
    speak,
    stopSpeaking,
  }
}
