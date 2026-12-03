import { useState } from 'react'
import { WORKER_LABELS, type ChatMessage, type Conversation, type WorkerName } from '../agent/types'
import { conversationWorkers, getTranscript, lastCustomerMessage } from '../data/history'
import { demoStore } from '../data/store'
import CoPilotPanel from '../components/CoPilotPanel'
import TraceView from '../components/TraceView'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Select from '../components/ui/Select'
import Table from '../components/ui/Table'
import { useToast } from '../components/ui/useToast'

type StatusFilter = 'all' | Conversation['status']

/** Conversation history — filters, full trace replay, and the Agent Assist co-pilot for the human handling it. */
export default function ConversationsPage() {
  const { pushToast } = useToast()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [workerFilter, setWorkerFilter] = useState<'all' | WorkerName>('all')
  const [dateFilter, setDateFilter] = useState<string>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [humanReplies, setHumanReplies] = useState<Record<string, ChatMessage[]>>({})
  const [conversations, setConversations] = useState<Conversation[]>(() => demoStore.conversations.list())

  const dates = [...new Set(conversations.map((row) => row.startedAt))].sort()

  const filtered = conversations.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) return false
    if (dateFilter !== 'all' && row.startedAt !== dateFilter) return false
    if (workerFilter !== 'all' && !conversationWorkers(row.id).includes(workerFilter)) return false
    return true
  })

  const selected = selectedId ? conversations.find((row) => row.id === selectedId) : undefined
  const transcript = selected ? [...getTranscript(selected.id), ...(humanReplies[selected.id] ?? [])] : []

  function sendHumanReply() {
    if (!selected || replyDraft.trim() === '') return
    const reply: ChatMessage = { id: `human-${Date.now()}`, role: 'agent', text: replyDraft.trim() }
    setHumanReplies((previous) => ({ ...previous, [selected.id]: [...(previous[selected.id] ?? []), reply] }))
    setReplyDraft('')
    pushToast('Reply sent to the customer.', 'success')
  }

  function markResolved() {
    if (!selected) return
    demoStore.conversations.update(selected.id, { status: 'Resolved by agent' })
    setConversations(demoStore.conversations.list())
    pushToast(`${selected.id} marked as resolved.`, 'success')
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">Conversations</h1>
        <p className="text-sm text-text-soft">Every conversation the agent handled, with its outcome and channel. Select one to replay its trace.</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <Select
          label="Outcome"
          value={statusFilter}
          options={[
            { value: 'all', label: 'All outcomes' },
            { value: 'Resolved by agent', label: 'Resolved by agent' },
            { value: 'Handed off', label: 'Handed off' },
          ]}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
        />
        <Select
          label="Worker"
          value={workerFilter}
          options={[
            { value: 'all', label: 'All workers' },
            ...(['refund', 'tracking', 'subscription', 'escalation', 'fallback'] as WorkerName[]).map((worker) => ({
              value: worker,
              label: WORKER_LABELS[worker],
            })),
          ]}
          onChange={(event) => setWorkerFilter(event.target.value as 'all' | WorkerName)}
        />
        <Select
          label="Date"
          value={dateFilter}
          options={[{ value: 'all', label: 'All dates' }, ...dates.map((date) => ({ value: date, label: date }))]}
          onChange={(event) => setDateFilter(event.target.value)}
        />
      </div>

      <p aria-live="polite" className="text-sm text-text-soft">
        {filtered.length} of {conversations.length} conversations.
      </p>

      <Table
        caption="Conversations handled by the agent"
        rows={filtered}
        columns={[
          { key: 'id', header: 'Conversation', render: (row) => <span className="font-mono text-[13px]">{row.id}</span> },
          { key: 'customer', header: 'Customer', render: (row) => row.customer },
          { key: 'topic', header: 'Topic', render: (row) => row.topic },
          {
            key: 'worker',
            header: 'Worker',
            render: (row) => conversationWorkers(row.id).map((worker) => WORKER_LABELS[worker as WorkerName]).join(', '),
          },
          { key: 'startedAt', header: 'Started', render: (row) => <span className="font-mono text-[13px]">{row.startedAt}</span> },
          {
            key: 'status',
            header: 'Outcome',
            render: (row) =>
              row.status === 'Resolved by agent' ? <Badge tone="success">{row.status}</Badge> : <Badge tone="info">{row.status}</Badge>,
          },
          { key: 'channel', header: 'Channel', render: (row) => row.channel },
          {
            key: 'view',
            header: 'Replay',
            render: (row) => (
              <Button size="sm" variant="secondary" onClick={() => setSelectedId(row.id)} aria-label={`View replay of ${row.id}`}>
                View
              </Button>
            ),
          },
        ]}
      />

      {selected && (
        <section aria-label={`Replay of ${selected.id}`} className="space-y-4 rounded-lg border border-line bg-surface p-4">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">
                {selected.id} — {selected.customer}
              </h2>
              <p className="text-sm text-text-soft">
                {selected.topic} · {selected.channel} · started {selected.startedAt} · {selected.status}
              </p>
            </div>
            <div className="flex gap-2">
              {selected.status === 'Handed off' && (
                <Button size="sm" onClick={markResolved}>
                  Mark as resolved
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setSelectedId(null)}>
                Close replay
              </Button>
            </div>
          </header>

          <ol className="space-y-4">
            {transcript.map((message) => (
              <li
                key={message.id}
                className={`max-w-2xl rounded-lg px-4 py-3 ${
                  message.role === 'user' ? 'ml-auto bg-violet text-white' : 'border border-line bg-muted/60'
                }`}
              >
                <p className="text-xs font-semibold">
                  {message.role === 'user' ? selected.customer : message.id.startsWith('human-') ? 'You (human agent)' : 'Vexia'}
                </p>
                <p className="mt-1 text-sm leading-relaxed">{message.text}</p>
                {message.turn && <TraceView turn={message.turn} />}
              </li>
            ))}
          </ol>

          <CoPilotPanel
            lastCustomerMessage={lastCustomerMessage(selected.id)}
            customer={selected.customer}
            topic={selected.topic}
            status={selected.status}
            onAcceptReply={(text) => setReplyDraft(text)}
          />

          <form
            onSubmit={(event) => {
              event.preventDefault()
              sendHumanReply()
            }}
            className="flex items-end gap-2"
          >
            <div className="min-w-0 flex-1">
              <Input
                id="human-reply"
                label="Your reply as the human agent"
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                placeholder="Write the reply you will send…"
              />
            </div>
            <Button type="submit" disabled={replyDraft.trim() === ''}>
              Send reply
            </Button>
          </form>
        </section>
      )}
    </div>
  )
}
