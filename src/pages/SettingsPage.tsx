/**
 * Settings — Phase 1 placeholder. Workspace settings, the model
 * provider configuration, and guardrail thresholds arrive in Phase 4.
 */
export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-text-soft">Workspace, model provider, and guardrail settings.</p>
      </header>
      <p className="rounded-lg border border-line bg-surface p-4 text-sm text-text-soft">
        Settings arrive in Phase 4: workspace name, the provider-agnostic
        model engine (local demo engine first, pluggable remote engine
        behind an environment key, never committed), and guardrail
        thresholds for refunds, escalations, and handoffs.
      </p>
    </div>
  )
}
