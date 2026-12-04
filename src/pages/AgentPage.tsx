import { SEED_TURN_RECORDS, computeAnalytics, formatRate } from '../agent/analytics'
import ChatPanel from '../components/ChatPanel'
import Wordmark from '../components/Wordmark'
import Card from '../components/ui/Card'

/**
 * Agent workspace — the Phase 1 slice. A live demo conversation with
 * the agent loop: grounded answers, reasoning trace, citations,
 * guardrails, and human handoff. Stats use the Phase 2 Card component
 * and the same computed demo sample as the Analytics page.
 */
export default function AgentPage() {
  const summary = computeAnalytics(SEED_TURN_RECORDS)
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Wordmark name="VEXIA" size="lg" />
        <h1 className="pt-3 text-2xl font-bold">Agent workspace</h1>
        <p className="max-w-2xl text-sm text-text-soft">
          A scripted demo agent — it routes by keyword over demo data
          rather than using a language model — that looks up records,
          uses tools, explains every answer, and hands off to a human.
          Try a suggestion below — every reply shows its reasoning
          trace.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Turns in the demo sample', value: String(summary.total) },
          { label: 'Contained by the agent', value: formatRate(summary.containmentRate) },
          { label: 'Handed off to humans', value: String(summary.escalated) },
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
