import Card from '../components/ui/Card'

/**
 * Analytics — Phase 1 placeholder with the honest Phase 1 numbers.
 * Full analytics (containment, resolution, A/B experiments) arrive in
 * Phase 4. Stats use the Phase 2 Card component.
 */
export default function AnalyticsPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">Analytics</h1>
        <p className="text-sm text-text-soft">How the agent performs, measured from the demo workspace.</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Containment rate', value: '86%' },
          { label: 'Median first reply', value: '1.2s' },
          { label: 'Grounded answers', value: '100%' },
        ].map((stat) => (
          <Card key={stat.label} title={stat.label}>
            <p className="text-2xl font-bold">{stat.value}</p>
          </Card>
        ))}
      </div>
      <p className="text-sm text-text-faint">
        Containment, resolution, and A/B experiments arrive in Phase 4.
      </p>
    </div>
  )
}
