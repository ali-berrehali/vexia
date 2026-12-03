import { useMemo, useState } from 'react'
import { suggestReplies, type CopilotSuggestion } from '../agent/copilot'
import Button from './ui/Button'
import Card from './ui/Card'
import Input from './ui/Input'

export interface CoPilotPanelProps {
  lastCustomerMessage: string | undefined
  customer: string
  topic: string
  status: string
  /** Called with the accepted reply draft — the human sends it from their own reply box. */
  onAcceptReply: (text: string) => void
}

type SuggestionState = 'pending' | 'accepted' | 'rejected' | 'editing'

/**
 * Agent Assist co-pilot — the human's drafting helper. The agent
 * suggests a grounded reply draft and a context summary for the
 * handoff; the human accepts, edits, or rejects each one. Nothing
 * here sends a message: accepting a reply only fills the human's
 * reply box, and accepting a summary only marks it as noted.
 */
export default function CoPilotPanel({ lastCustomerMessage, customer, topic, status, onAcceptReply }: CoPilotPanelProps) {
  const suggestions = useMemo(
    () => suggestReplies(lastCustomerMessage, { customer, topic, status }),
    [lastCustomerMessage, customer, topic, status],
  )
  const [states, setStates] = useState<Record<string, SuggestionState>>({})
  const [edits, setEdits] = useState<Record<string, string>>({})

  function setState(id: string, state: SuggestionState) {
    setStates((previous) => ({ ...previous, [id]: state }))
  }

  function accept(suggestion: CopilotSuggestion) {
    const text = edits[suggestion.id] ?? suggestion.text
    setState(suggestion.id, 'accepted')
    if (suggestion.kind === 'reply') onAcceptReply(text)
  }

  if (suggestions.length === 0) {
    return (
      <Card title="Agent Assist — co-pilot">
        <p className="text-sm text-text-soft">No customer message to draft against yet.</p>
      </Card>
    )
  }

  return (
    <Card title="Agent Assist — co-pilot" description="Drafts from the agent. Accept, edit, or reject — nothing is sent until you send it.">
      <div className="space-y-4">
        {suggestions.map((suggestion) => {
          const state = states[suggestion.id] ?? 'pending'
          const draft = edits[suggestion.id] ?? suggestion.text
          return (
            <article key={suggestion.id} aria-label={suggestion.title} className="rounded-md border border-line bg-muted/60 p-3">
              <h3 className="text-sm font-semibold">{suggestion.title}</h3>
              {state === 'editing' ? (
                <div className="mt-2">
                  <Input
                    label="Edit the draft"
                    multiline
                    value={draft}
                    onChange={(event) => setEdits((previous) => ({ ...previous, [suggestion.id]: event.target.value }))}
                  />
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => setState(suggestion.id, 'pending')}>
                      Save edit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEdits((previous) => ({ ...previous, [suggestion.id]: suggestion.text }))
                        setState(suggestion.id, 'pending')
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 text-sm text-text-soft">{draft}</p>
              )}
              {suggestion.citations.length > 0 && (
                <p className="mt-2 text-xs text-text-faint">
                  Sources: {suggestion.citations.map((citation) => `${citation.id} (${citation.title})`).join(', ')}
                </p>
              )}
              {state === 'accepted' && (
                <p role="status" className="mt-2 text-sm font-semibold text-emerald-700">
                  {suggestion.kind === 'reply' ? 'Accepted — the draft is in your reply box below.' : 'Accepted — noted for the handoff.'}
                </p>
              )}
              {state === 'rejected' && (
                <p role="status" className="mt-2 text-sm font-semibold text-text-soft">
                  Rejected — you will write your own reply.
                </p>
              )}
              {state !== 'accepted' && state !== 'rejected' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => accept(suggestion)}>
                    Accept
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setState(suggestion.id, 'editing')}>
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setState(suggestion.id, 'rejected')}>
                    Reject
                  </Button>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </Card>
  )
}
