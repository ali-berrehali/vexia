import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import SettingsPage from './SettingsPage'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../agent/settings'
import { ToastProvider } from '../components/ui/Toast'

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    </MemoryRouter>,
  )
}

describe('SettingsPage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('shows the defaults and the effective model config', () => {
    renderPage()
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Vexia demo workspace')
    expect(screen.getByLabelText('Auto-approve refunds up to (dollars)')).toHaveValue(0)
    // The config line mixes plain text and <strong> values, so assert
    // on the values themselves.
    expect(screen.getByText('local')).toBeInTheDocument()
    expect(screen.getByText('vexia-remote-1')).toBeInTheDocument()
    expect(screen.getByText('not set')).toBeInTheDocument()
  })

  it('saves valid settings', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.clear(screen.getByLabelText('Workspace name'))
    await user.type(screen.getByLabelText('Workspace name'), 'Acme support')
    await user.clear(screen.getByLabelText('Auto-approve refunds up to (dollars)'))
    await user.type(screen.getByLabelText('Auto-approve refunds up to (dollars)'), '150')
    await user.click(screen.getByLabelText('Hand ungrounded questions to a human instead of refusing them'))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(screen.getByRole('status')).toHaveTextContent('Settings saved.')
    const saved = loadSettings()
    expect(saved.workspaceName).toBe('Acme support')
    expect(saved.refundApprovalLimitCents).toBe(15000)
    expect(saved.escalateOnUngrounded).toBe(true)
  })

  it('rejects a negative refund limit', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.clear(screen.getByLabelText('Auto-approve refunds up to (dollars)'))
    await user.type(screen.getByLabelText('Auto-approve refunds up to (dollars)'), '-5')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole-dollar amount of $0 or more.')
    expect(loadSettings().refundApprovalLimitCents).toBe(DEFAULT_SETTINGS.refundApprovalLimitCents)
  })

  it('rejects a refund limit above $1,000', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.clear(screen.getByLabelText('Auto-approve refunds up to (dollars)'))
    await user.type(screen.getByLabelText('Auto-approve refunds up to (dollars)'), '2000')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Keep the auto-approval limit at $1,000 or less.')
  })

  it('resets to the defaults', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.clear(screen.getByLabelText('Workspace name'))
    await user.type(screen.getByLabelText('Workspace name'), 'Changed')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(loadSettings().workspaceName).toBe('Changed')
    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Vexia demo workspace')
    expect(loadSettings().workspaceName).toBe('Vexia demo workspace')
    expect(screen.getByRole('status')).toHaveTextContent('Settings reset to the defaults.')
  })

  it('says the chat uses the local engine when remote is saved without an API key', () => {
    saveSettings({ ...DEFAULT_SETTINGS, modelProvider: 'remote' })
    renderPage()
    expect(screen.getByText('local demo engine')).toBeInTheDocument()
    expect(screen.getByText(/no API key is set in the environment/)).toBeInTheDocument()
  })

  it('does not claim "Settings saved." when the browser blocks storage', async () => {
    const user = userEvent.setup()
    renderPage()
    const realSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      await user.click(screen.getByRole('button', { name: 'Save settings' }))
      expect(await screen.findByText(/Settings could not be saved/)).toBeInTheDocument()
      expect(screen.queryByText('Settings saved.')).toBeNull()
    } finally {
      Storage.prototype.setItem = realSetItem
    }
  })
})
