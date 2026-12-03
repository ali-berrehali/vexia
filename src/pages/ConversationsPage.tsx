import { demoStore } from '../data/store'
import Badge from '../components/ui/Badge'
import Table from '../components/ui/Table'

/** Conversation history — reads through the typed data provider. */
export default function ConversationsPage() {
  const rows = demoStore.conversations.list()
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">Conversations</h1>
        <p className="text-sm text-text-soft">Every conversation the agent handled, with its outcome and channel.</p>
      </header>
      <Table
        caption="Conversations handled by the agent"
        rows={rows}
        columns={[
          { key: 'id', header: 'Conversation', render: (row) => <span className="font-mono text-[13px]">{row.id}</span> },
          { key: 'customer', header: 'Customer', render: (row) => row.customer },
          { key: 'topic', header: 'Topic', render: (row) => row.topic },
          {
            key: 'status',
            header: 'Outcome',
            render: (row) =>
              row.status === 'Resolved by agent' ? <Badge tone="success">{row.status}</Badge> : <Badge tone="info">{row.status}</Badge>,
          },
          { key: 'channel', header: 'Channel', render: (row) => row.channel },
        ]}
      />
    </div>
  )
}
