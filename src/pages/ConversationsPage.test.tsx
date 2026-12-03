import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import ConversationsPage from './ConversationsPage'
import { ToastProvider } from '../components/ui/Toast'
import { demoStore, resetDemoStore } from '../data/store'

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <ConversationsPage />
      </ToastProvider>
    </MemoryRouter>,
  )
}

describe('ConversationsPage', () => {
  beforeEach(() => {
    resetDemoStore()
    localStorage.clear()
  })

  it('lists the seeded conversations', () => {
    renderPage()
    expect(screen.getByText('3 of 3 conversations.')).toBeInTheDocument()
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()
    expect(screen.getByText('Jonas Weber')).toBeInTheDocument()
    expect(screen.getByText('Priya Nair')).toBeInTheDocument()
  })

  it('filters by outcome, worker, and date', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.selectOptions(screen.getByLabelText('Outcome'), 'Handed off')
    expect(screen.getByText('1 of 3 conversations.')).toBeInTheDocument()
    expect(screen.getByText('Jonas Weber')).toBeInTheDocument()
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Outcome'), 'all')
    await user.selectOptions(screen.getByLabelText('Worker'), 'subscription')
    expect(screen.getByText('1 of 3 conversations.')).toBeInTheDocument()
    expect(screen.getByText('Priya Nair')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Worker'), 'all')
    await user.selectOptions(screen.getByLabelText('Date'), '2026-12-03')
    expect(screen.getByText('1 of 3 conversations.')).toBeInTheDocument()
    expect(screen.getByText('Jonas Weber')).toBeInTheDocument()
  })

  it('replays a conversation trace', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'View replay of CONV-302' }))
    expect(screen.getByText('CONV-302 — Jonas Weber')).toBeInTheDocument()
    expect(screen.getByText('I want a refund for ORD-1044')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show reasoning trace (5 steps)' }))
    expect(screen.getByText('Guardrail: already refunded.')).toBeInTheDocument()
    expect(screen.getByText(/The order is already refunded; a second refund is not allowed/)).toBeInTheDocument()
  })

  it('lets the co-pilot fill the human reply, then sends it', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'View replay of CONV-302' }))
    expect(screen.getByText('Suggested handoff reply')).toBeInTheDocument()
    const draft = screen.getByRole('article', { name: 'Suggested handoff reply' })
    await user.click(within(draft).getByRole('button', { name: 'Accept' }))
    const replyBox = screen.getByLabelText('Your reply as the human agent')
    expect(replyBox).toHaveValue('Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(screen.getByText('You (human agent)')).toBeInTheDocument()
    // The co-pilot's accepted note is also role="status", so check all of them.
    const statuses = screen.getAllByRole('status')
    expect(statuses.some((element) => element.textContent?.includes('Reply sent to the customer.'))).toBe(true)
  })

  it('marks a handed-off conversation as resolved', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'View replay of CONV-302' }))
    await user.click(screen.getByRole('button', { name: 'Mark as resolved' }))
    expect(screen.getByRole('status')).toHaveTextContent('CONV-302 marked as resolved.')
    expect(demoStore.conversations.getOne('CONV-302')?.status).toBe('Resolved by agent')
    expect(screen.getByText('CONV-302 — Jonas Weber')).toBeInTheDocument()
  })
})
