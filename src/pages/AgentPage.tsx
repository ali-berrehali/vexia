import ChatPanel from '../components/ChatPanel'
import Wordmark from '../components/Wordmark'
import Card from '../components/ui/Card'

/**
 * Agent workspace — the Phase 1 slice. A live demo conversation with
 * the agent loop: grounded answers, reasoning trace, citations,
 * guardrails, and human handoff. Stats use the Phase 2 Card component.
 */
export default function AgentPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Wordmark name="VEXIA" size="lg" />
        <h1 className="pt-3 text-2xl font-bold">Agent workspace</h1>
        <p className="max-w-2xl text-sm text-text-soft">
          A conversational agent that looks up records, uses tools, explains
          every answer, and hands off to a human when it should. Try a
          suggestion below — every reply shows its reasoning trace.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Conversations today', value: '128' },
          { label: 'Resolved by the agent', value: '86%' },
          { label: 'Handed off to humans', value: '14' },
        ].map((stat) => (
          <Card key={stat.label} title={stat.label}>
            <p className="text-2xl font-bold">{stat.value}</p>
          </Card>
        ))}
      </div>

      <ChatPanel />
    </div>
  )
}
