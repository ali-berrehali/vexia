import { useId, useState } from 'react'
import { createModelEngine, resolveModelConfig } from '../agent/model'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  resetSettings,
  saveSettings,
  validateSettings,
  type WorkspaceSettings,
} from '../agent/settings'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Input from '../components/ui/Input'
import Select from '../components/ui/Select'
import { useToast } from '../components/ui/useToast'

/**
 * Settings — Phase 4. Workspace name, model provider config, and
 * guardrail thresholds. These settings are real: the refund limit,
 * the cancellation approval, and the ungrounded-escalation rule are
 * read by the agent workers (see src/agent/workers.ts), and the
 * model provider fills in whatever the environment does not set.
 * The API key is never stored here — it only comes from the
 * environment, and the page shows only whether one is set.
 */
export default function SettingsPage() {
  const { pushToast } = useToast()
  const [form, setForm] = useState<WorkspaceSettings>(() => loadSettings())
  const [refundLimitDollars, setRefundLimitDollars] = useState(() => String(loadSettings().refundApprovalLimitCents / 100))
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({})
  const effective = resolveModelConfig()
  // The engine the chat will actually use: remote only when a remote
  // provider AND an environment key are both set (see createModelEngine).
  const engineInUse = createModelEngine(effective).name === 'remote' ? 'remote' : 'local'
  const cancelId = useId()
  const escalateId = useId()

  function setField<K extends keyof WorkspaceSettings>(key: K, value: WorkspaceSettings[K]) {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  function save() {
    const limit = Number(refundLimitDollars)
    const fieldErrors: Partial<Record<string, string>> = {}
    if (refundLimitDollars.trim() === '' || !Number.isFinite(limit) || limit < 0) {
      fieldErrors.refundApprovalLimitCents = 'Enter a whole-dollar amount of $0 or more.'
    }
    const candidate: WorkspaceSettings = {
      ...form,
      refundApprovalLimitCents: Number.isFinite(limit) && limit >= 0 ? Math.round(limit * 100) : 0,
    }
    const validation = validateSettings(candidate)
    const allErrors = { ...validation, ...fieldErrors }
    setErrors(allErrors)
    if (Object.keys(allErrors).length > 0) {
      pushToast('Check the highlighted settings and try again.', 'error')
      return
    }
    if (!saveSettings(candidate)) {
      pushToast('Settings could not be saved: this browser blocked storage (private mode or full). Nothing was changed.', 'error')
      return
    }
    setForm(candidate)
    pushToast('Settings saved.', 'success')
  }

  function reset() {
    resetSettings()
    const defaults = { ...DEFAULT_SETTINGS }
    setForm(defaults)
    setRefundLimitDollars(String(defaults.refundApprovalLimitCents / 100))
    setErrors({})
    pushToast('Settings reset to the defaults.', 'success')
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-text-soft">Workspace, model provider, and guardrail settings. Saved in this browser only.</p>
      </header>

      <Card title="Workspace">
        <Input
          label="Workspace name"
          value={form.workspaceName}
          error={errors.workspaceName}
          onChange={(event) => setField('workspaceName', event.target.value)}
        />
      </Card>

      <Card
        title="Model provider"
        description="The local demo engine answers offline with no key. A remote engine needs a provider and a key — the key comes from the environment (VITE_VEXIA_MODEL_API_KEY) and is never stored in these settings."
      >
        <div className="space-y-4">
          <Select
            label="Model provider"
            value={form.modelProvider}
            options={[
              { value: 'local', label: 'Local demo engine' },
              { value: 'remote', label: 'Remote provider' },
            ]}
            onChange={(event) => setField('modelProvider', event.target.value as 'local' | 'remote')}
          />
          <Input
            label="Remote base URL"
            value={form.modelBaseUrl}
            error={errors.modelBaseUrl}
            onChange={(event) => setField('modelBaseUrl', event.target.value)}
          />
          <Input
            label="Model name"
            value={form.modelName}
            error={errors.modelName}
            onChange={(event) => setField('modelName', event.target.value)}
          />
          <p className="rounded-md border border-line bg-muted/60 px-3 py-2 text-sm text-text-soft">
            Engine in use: <strong>{engineInUse === 'remote' ? 'remote model' : 'local demo engine'}</strong>.
            {effective.provider === 'remote' && engineInUse === 'local' && (
              <>
                {' '}
                The saved provider is remote, but no API key is set in the environment
                (VITE_VEXIA_MODEL_API_KEY), so the chat uses the local demo engine.
              </>
            )}{' '}
            Saved configuration: provider <strong>{effective.provider}</strong>, base URL{' '}
            <strong>{effective.baseUrl}</strong>, model <strong>{effective.model}</strong>, API key{' '}
            <strong>{effective.apiKey ? 'set (from the environment)' : 'not set'}</strong>.
          </p>
        </div>
      </Card>

      <Card
        title="Guardrails"
        description="These thresholds are read by the agent on every turn. A limit of $0 means every refund needs a human approval."
      >
        <div className="space-y-4">
          <Input
            label="Auto-approve refunds up to (dollars)"
            type="number"
            min={0}
            max={1000}
            step={1}
            value={refundLimitDollars}
            error={errors.refundApprovalLimitCents}
            hint="Refunds at or below this amount are issued without a human approval."
            onChange={(event) => setRefundLimitDollars(event.target.value)}
          />
          <div className="flex items-start gap-2">
            <input
              id={cancelId}
              type="checkbox"
              checked={form.requireApprovalForCancellation}
              onChange={(event) => setField('requireApprovalForCancellation', event.target.checked)}
              className="mt-1"
            />
            <label htmlFor={cancelId} className="text-sm font-semibold">
              Require a human approval for subscription cancellations
            </label>
          </div>
          <div className="flex items-start gap-2">
            <input
              id={escalateId}
              type="checkbox"
              checked={form.escalateOnUngrounded}
              onChange={(event) => setField('escalateOnUngrounded', event.target.checked)}
              className="mt-1"
            />
            <label htmlFor={escalateId} className="text-sm font-semibold">
              Hand ungrounded questions to a human instead of refusing them
            </label>
          </div>
        </div>
      </Card>

      <div className="flex gap-2">
        <Button onClick={save}>Save settings</Button>
        <Button variant="secondary" onClick={reset}>
          Reset to defaults
        </Button>
      </div>
    </div>
  )
}
