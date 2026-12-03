import { useEffect, useRef, useState } from 'react'
import { newMessageId } from '../agent/ids'
import { applyExecutedActions, createRefundAction, executeAction, refundNeedsApproval, rejectionMessage } from '../agent/approval'
import { loadCheckpoint, saveCheckpoint } from '../agent/checkpoints'
import { formatAmount } from '../agent/demo'
import { createModelEngine, type ModelEngine } from '../agent/model'
import type { ChatMessage, Order, PendingAction } from '../agent/types'
import ApprovalCard from './ApprovalCard'
import OrderCard from './OrderCard'
import TraceView from './TraceView'
import Button from './ui/Button'
import Input from './ui/Input'
import { useVoice } from './useVoice'

const SUGGESTIONS = [
  'Where is order ORD-1042?',
  'Refund order ORD-1044',
  'Cancel Maya’s subscription',
  'Talk to a human',
]

const SEED_MESSAGES: ChatMessage[] = [
  {
    id: 'm-1',
    role: 'user',
    text: 'Hi, I need help with my order.',
  },
  {
    id: 'm-2',
    role: 'agent',
    text: 'Hi Maya — I can help with orders, refunds, and subscriptions. What is the order number, or what would you like me to do?',
  },
]

interface RestoredState {
  messages: ChatMessage[]
  pendingAction: PendingAction | null
  escalated: boolean
  executedActions: PendingAction[]
}

/** Restore a checkpoint: messages, a waiting approval, and the order states the approvals produced. */
function restoreFromCheckpoint(): RestoredState | null {
  const checkpoint = loadCheckpoint()
  if (!checkpoint) return null
  const refundedIds = new Set(
    checkpoint.executedActions
      .filter((action) => action.kind === 'refund' && action.orderId)
      .map((action) => action.orderId as string),
  )
  const messages = checkpoint.messages.map((message) => {
    const turn = message.turn
    const order = turn?.generative?.order
    if (turn && order && refundedIds.has(order.id)) {
      return {
        ...message,
        turn: { ...turn, generative: { type: 'order-card' as const, order: { ...order, status: 'refunded' as const } } },
      }
    }
    return message
  })
  return { ...checkpoint, messages }
}

/**
 * Chat panel — the agent workspace. Every agent reply runs through
 * the pluggable model engine (local demo engine by default), so it
 * always carries its trace, citations, worker, and explanation.
 *
 * Phase 3 additions: voice input (Web Speech API) and voice output
 * (read replies aloud), generative UI (an order card renders inline
 * on order turns), a supervisor + workers behind the engine, and a
 * human approval gate with checkpoints — the conversation pauses on a
 * mutating action until a human approves, rejects, or edits it, and
 * the state survives a reload.
 */
export default function ChatPanel() {
  const [initial] = useState<RestoredState | null>(() => restoreFromCheckpoint())
  const [messages, setMessages] = useState<ChatMessage[]>(initial?.messages ?? SEED_MESSAGES)
  const [input, setInput] = useState('')
  const [escalated, setEscalated] = useState(initial?.escalated ?? false)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(initial?.pendingAction ?? null)
  const [executedActions, setExecutedActions] = useState<PendingAction[]>(initial?.executedActions ?? [])
  const [modelError, setModelError] = useState<string | null>(null)
  // The engine is created once, lazily, from the environment config.
  const [engine] = useState<ModelEngine>(() => createModelEngine())

  const {
    recognitionSupported,
    synthesisSupported,
    listening,
    speakingId,
    voiceError,
    startVoiceInput,
    stopListening,
    speak,
    stopSpeaking,
  } = useVoice()

  // Re-apply executed actions to the store once on mount, so the
  // workspace matches the restored conversation (a refunded order
  // stays refunded after a reload).
  const restoredRef = useRef(false)
  useEffect(() => {
    if (!restoredRef.current && initial) {
      restoredRef.current = true
      applyExecutedActions(initial.executedActions)
    }
  }, [initial])

  // Persist the checkpoint on every change — reload resumes exactly here.
  useEffect(() => {
    saveCheckpoint({ version: 1, messages, pendingAction, escalated, executedActions })
  }, [messages, pendingAction, escalated, executedActions])

  const paused = pendingAction !== null

  async function send(text: string) {
    const trimmed = text.trim()
    if (!trimmed || escalated || paused) return
    const userMessage: ChatMessage = { id: newMessageId('u'), role: 'user', text: trimmed }
    setMessages((previous) => [...previous, userMessage])
    setInput('')
    setModelError(null)
    let turn
    try {
      turn = await engine.generate(trimmed)
    } catch (error) {
      setModelError(error instanceof Error ? error.message : 'The model engine failed. The demo engine was not used.')
      return
    }
    const agentMessage: ChatMessage = {
      id: newMessageId('a'),
      role: 'agent',
      text: turn.answer,
      turn,
    }
    setMessages((previous) => [...previous, agentMessage])
    if (turn.pendingAction) {
      // Auto-approved by the workspace setting: execute at once, no
      // pause and no approval card. Otherwise the conversation pauses
      // until a human decides.
      if (turn.requiresApproval === false) {
        executeAutoApprovedAction(turn.pendingAction)
      } else {
        setPendingAction(turn.pendingAction)
      }
    }
    if (turn.escalated) setEscalated(true)
  }

  function handleVoiceButton() {
    if (listening) {
      stopListening()
      return
    }
    startVoiceInput((transcript, isFinal) => {
      if (isFinal) setInput(transcript)
    })
  }

  /** The Refund button on an order card: prepare the action, pause the conversation. */
  function requestRefund(order: Order) {
    if (paused || escalated) return
    // Auto-approval (Phase 4 settings): refunds within the workspace
    // limit are issued at once instead of waiting for a human.
    if (!refundNeedsApproval(order)) {
      executeAutoApprovedAction(createRefundAction(order))
      return
    }
    const action = createRefundAction(order)
    setPendingAction(action)
    const note: ChatMessage = {
      id: newMessageId('note'),
      role: 'agent',
      text: `Refund of ${formatAmount(order.amountCents)} for order ${order.id} is ready — it needs a human approval before it is issued.`,
    }
    setMessages((previous) => [...previous, note])
  }

  /** Show a refunded order as refunded in every order card that shows it. */
  function markOrderRefunded(orderId: string) {
    setMessages((previous) =>
      previous.map((message) => {
        const turn = message.turn
        const order = turn?.generative?.order
        if (turn && order && order.id === orderId) {
          return {
            ...message,
            turn: { ...turn, generative: { type: 'order-card' as const, order: { ...order, status: 'refunded' as const } } },
          }
        }
        return message
      }),
    )
  }

  /**
   * Execute an action the workspace setting auto-approved (a refund
   * within the limit, or a cancellation when approvals are off for
   * them). No pause, no approval card — the confirmation message is
   * the record, and the action is recorded for checkpoints.
   */
  function executeAutoApprovedAction(action: PendingAction) {
    const result = executeAction(action)
    setExecutedActions((previous) => [...previous, { ...action, status: 'approved' }])
    if (action.kind === 'refund' && action.orderId) {
      markOrderRefunded(action.orderId)
    }
    const confirmation: ChatMessage = { id: newMessageId('auto'), role: 'agent', text: result.message }
    setMessages((previous) => [...previous, confirmation])
  }

  function approveAction(action: PendingAction) {
    const result = executeAction(action)
    setExecutedActions((previous) => [...previous, { ...action, status: 'approved' }])
    setPendingAction(null)
    if (action.kind === 'refund' && action.orderId) {
      markOrderRefunded(action.orderId)
    }
    const confirmation: ChatMessage = { id: newMessageId('confirm'), role: 'agent', text: result.message }
    setMessages((previous) => [...previous, confirmation])
  }

  function rejectPendingAction(action: PendingAction) {
    setPendingAction(null)
    const note: ChatMessage = { id: newMessageId('rej'), role: 'agent', text: rejectionMessage(action) }
    setMessages((previous) => [...previous, note])
  }

  return (
    <section aria-label="Agent conversation" className="flex flex-col gap-4">
      <ol className="space-y-4">
        {messages.map((message) => (
          <li
            key={message.id}
            className={`max-w-2xl rounded-lg px-4 py-3 ${
              message.role === 'user' ? 'ml-auto bg-violet text-white' : 'bg-surface border border-line'
            }`}
          >
            <p className="text-sm leading-relaxed">{message.text}</p>
            {message.role === 'agent' && synthesisSupported && (
              <div className="mt-2">
                {speakingId === message.id ? (
                  <Button size="sm" variant="secondary" onClick={stopSpeaking} aria-label="Stop reading this reply aloud">
                    Stop reading
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => speak(message.id, message.text)}
                    aria-label="Listen to this reply aloud"
                  >
                    Listen
                  </Button>
                )}
              </div>
            )}
            {message.turn?.generative?.type === 'order-card' && (
              <div className="mt-3">
                <OrderCard
                  order={message.turn.generative.order}
                  onRefund={requestRefund}
                  refundDisabled={paused || escalated}
                />
              </div>
            )}
            {message.turn && <TraceView turn={message.turn} />}
          </li>
        ))}
      </ol>

      {pendingAction && (
        <ApprovalCard action={pendingAction} onApprove={approveAction} onReject={rejectPendingAction} />
      )}

      {paused && (
        <p role="status" className="rounded-md bg-amber/15 px-3 py-2 text-sm font-semibold text-amber-800">
          The conversation is paused while a human reviews this action.
        </p>
      )}

      {listening && (
        <p role="status" aria-live="polite" className="rounded-md bg-violet/15 px-3 py-2 text-sm font-semibold text-violet-700">
          Listening… speak now.
        </p>
      )}

      {voiceError && (
        <p role="alert" className="rounded-md bg-rose/15 px-3 py-2 text-sm font-semibold text-rose">
          {voiceError}
        </p>
      )}

      {modelError && (
        <p role="alert" className="rounded-md bg-rose/15 px-3 py-2 text-sm font-semibold text-rose">
          {modelError}
        </p>
      )}

      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTIONS.map((suggestion) => (
          <Button
            key={suggestion}
            variant="secondary"
            size="sm"
            onClick={() => void send(suggestion)}
            disabled={escalated || paused}
          >
            {suggestion}
          </Button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void send(input)
        }}
        className="flex items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <Input
            id="chat-input"
            label="Message the agent"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={
              escalated
                ? 'This conversation was handed off to a human.'
                : paused
                  ? 'Paused — decide on the action above first.'
                  : 'Ask about an order, a refund, a subscription…'
            }
            disabled={escalated || paused}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={!recognitionSupported || escalated || paused}
          title={
            recognitionSupported
              ? listening
                ? 'Stop voice input'
                : 'Dictate a message'
              : 'Voice input is not supported in this browser'
          }
          aria-label={listening ? 'Listening — stop voice input' : 'Voice input'}
          aria-pressed={listening}
          onClick={handleVoiceButton}
        >
          {listening ? 'Listening…' : 'Voice'}
        </Button>
        <Button type="submit" disabled={escalated || paused || input.trim() === ''}>
          Send
        </Button>
      </form>

      {escalated && (
        <p role="status" className="rounded-md bg-violet/15 px-3 py-2 text-sm font-semibold text-violet-700">
          This conversation was handed off to a human agent with the full trace attached.
        </p>
      )}
    </section>
  )
}
