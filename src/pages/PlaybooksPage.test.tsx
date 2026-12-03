import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import PlaybooksPage from './PlaybooksPage'
import { ToastProvider } from '../components/ui/Toast'
import { demoStore, resetDemoStore } from '../data/store'

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <PlaybooksPage />
      </ToastProvider>
    </MemoryRouter>,
  )
}

describe('PlaybooksPage', () => {
  beforeEach(() => {
    resetDemoStore()
  })

  it('lists the seeded playbooks with status and version', () => {
    renderPage()
    expect(screen.getByText('Refund within 30 days')).toBeInTheDocument()
    expect(screen.getAllByText('v1')).toHaveLength(3)
    expect(screen.getAllByText('Live')).toHaveLength(3)
  })

  it('creates a playbook and shows the saved toast', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'New playbook' }))
    await user.type(screen.getByLabelText('Title'), 'Handle a late delivery')
    await user.type(screen.getByLabelText('Steps (one per line)'), 'Look up the order.\nOffer a replacement.')
    await user.click(screen.getByRole('button', { name: 'Create playbook' }))
    expect(screen.getByText('Handle a late delivery')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Playbook saved as version 1.')
    expect(demoStore.playbooks.list()).toHaveLength(4)
  })

  it('requires a title and at least one step', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'New playbook' }))
    await user.click(screen.getByRole('button', { name: 'Create playbook' }))
    expect(screen.getByRole('alert')).toHaveTextContent('A title is required.')
    expect(demoStore.playbooks.list()).toHaveLength(3)
  })

  it('edits a playbook and creates version 2 with history', async () => {
    const user = userEvent.setup()
    renderPage()
    const rows = screen.getAllByRole('button', { name: 'Edit' })
    await user.click(rows[0])
    const dialog = screen.getByRole('dialog', { name: 'Edit playbook PB-1' })
    const titleField = within(dialog).getByLabelText('Title')
    await user.clear(titleField)
    await user.type(titleField, 'Refund within 30 days, updated')
    await user.click(within(dialog).getByRole('button', { name: 'Save new version' }))
    expect(screen.getByText('Refund within 30 days, updated')).toBeInTheDocument()
    expect(screen.getByText('v2')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'History' })[0])
    expect(screen.getByText(/Title changed from/)).toBeInTheDocument()
    expect(screen.getByText('Version 2')).toBeInTheDocument()
    expect(screen.getByText('Version 1')).toBeInTheDocument()
  })

  it('runs a dry-run simulation labelled as a simulation', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('tab', { name: 'Dry-run simulator' }))
    await user.selectOptions(screen.getByLabelText('Sample message'), 'Refund order ORD-1044')
    await user.click(screen.getByRole('button', { name: 'Run simulation' }))
    expect(screen.getByText('SIMULATION — not a live run')).toBeInTheDocument()
    expect(screen.getByText(/was already refunded, so I cannot refund it again/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Dry-run simulation finished.')
  })
})
