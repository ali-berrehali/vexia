import { useState } from 'react'
import { runAgentTurn } from '../agent/engine'
import type { ChatMessage } from '../agent/types'
import TraceView from './TraceView'
import Button from './ui/Button'
import Input from './ui/Input'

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

/**
 * Chat panel — the agent workspace slice for Phase 1, restyled on the
 * Phase 2 component library (Input + Button). Every agent reply runs
 * through the demo engine, so it always carries its trace, citations,
 * and explanation. Voice input arrives in Phase 3; the button is
 * present but honestly disabled until then.
 */
export default function ChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>(SEED_MESSAGES)
  const [input, setInput] = useState('')
  const [escalated, setEscalated] = useState(false)

  function send(text: string) {
    const trimmed = text.trim()
    if (!trimmed || escalated) return
    const userMessage: ChatMessage = { id: `m-${Date.now()}-u`, role: 'user', text: trimmed }
    const turn = runAgentTurn(trimmed)
    const agentMessage: ChatMessage = {
      id: `m-${Date.now()}-a`,
      role: 'agent',
      text: turn.answer,
      turn,
    }
    setMessages((previous) => [...previous, userMessage, agentMessage])
    if (turn.escalated) setEscalated(true)
    setInput('')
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
            {message.turn && <TraceView turn={message.turn} />}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTIONS.map((suggestion) => (
          <Button key={suggestion} variant="secondary" size="sm" onClick={() => send(suggestion)} disabled={escalated}>
            {suggestion}
          </Button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          send(input)
        }}
        className="flex items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <Input
            id="chat-input"
            label="Message the agent"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={escalated ? 'This conversation was handed off to a human.' : 'Ask about an order, a refund, a subscription…'}
            disabled={escalated}
          />
        </div>
        <Button type="button" variant="secondary" disabled title="Voice input arrives in Phase 3" aria-label="Voice input (coming in Phase 3)">
          Voice
        </Button>
        <Button type="submit" disabled={escalated || input.trim() === ''}>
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
