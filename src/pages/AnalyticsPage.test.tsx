import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AnalyticsPage from './AnalyticsPage'
import { ToastProvider } from '../components/ui/Toast'
import { resetDemoStore } from '../data/store'

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AnalyticsPage />
      </ToastProvider>
    </MemoryRouter>,
  )
}

describe('AnalyticsPage', () => {
  beforeEach(() => {
    resetDemoStore()
    localStorage.clear()
  })

  it('shows the computed metrics, not hard-coded numbers', () => {
    renderPage()
    expect(screen.getByText('Containment rate')).toBeInTheDocument()
    // 80% appears twice: the containment card and the 1 Dec row.
    expect(screen.getAllByText('80%')).toHaveLength(2)
    expect(screen.getAllByText('90%')).toHaveLength(2)
    expect(screen.getByText('1.2s')).toBeInTheDocument()
    expect(screen.getByText('20%')).toBeInTheDocument()
    expect(screen.getByText(/Demo sample: 30 turns, 2026-11-27 – 2026-12-03/)).toBeInTheDocument()
  })

  it('shows the per-worker and per-day tables', () => {
    renderPage()
    const byWorker = screen.getByRole('table', { name: 'Performance by worker' })
    expect(within(byWorker).getByText('Order tracking')).toBeInTheDocument()
    expect(within(byWorker).getAllByText('100%').length).toBeGreaterThan(0)
    const byDay = screen.getByRole('table', { name: 'Containment by day, as data' })
    expect(within(byDay).getByText('2026-12-03')).toBeInTheDocument()
    expect(within(byDay).getByText('60%')).toBeInTheDocument()
  })

  it('downloads the underlying rows as CSV', async () => {
    const user = userEvent.setup()
    let captured: Blob | undefined
    const createObjectURL = vi.fn((blob: Blob) => {
      captured = blob
      return 'blob:fake'
    })
    const revokeObjectURL = vi.fn()
    const click = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const originalCreateElement = document.createElement.bind(document)
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = originalCreateElement(tag as 'a')
      if (tag === 'a') {
        element.click = click
      }
      return element
    }) as never)

    renderPage()
    await user.click(screen.getByRole('button', { name: 'Download the underlying rows (CSV)' }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(captured?.type).toBe('text/csv')
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake')
    expect(screen.getByRole('status')).toHaveTextContent('Analytics CSV downloaded.')
    const text = await captured?.text()
    expect(text).toContain('conversation,date,channel,worker,grounded,escalated,resolved,first_reply_ms')
    expect(text).toContain('CONV-301,2026-12-02,Chat,tracking,true,false,true,1150')
    createElementSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it('runs an A/B experiment after adding a candidate version', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByText(/only one version, so there is nothing to compare yet/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a candidate version' }))
    expect(screen.getByLabelText('Candidate title')).toHaveValue('Refund within 30 days')
    await user.click(screen.getByRole('button', { name: 'Save candidate version' }))
    expect(screen.getByRole('status')).toHaveTextContent('Candidate version 2 saved.')
    await user.selectOptions(screen.getByLabelText('Version B'), '2')
    await user.click(screen.getByRole('button', { name: 'Run experiment' }))
    const results = screen.getByRole('table', { name: 'Experiment results by version' })
    expect(within(results).getByText('Version 1')).toBeInTheDocument()
    expect(within(results).getByText('Version 2')).toBeInTheDocument()
    // The toast container is also role="status", so check all of them.
    const statuses = screen.getAllByRole('status')
    expect(statuses.some((element) => /wins|No clear winner/.test(element.textContent ?? ''))).toBe(true)
  })
})
