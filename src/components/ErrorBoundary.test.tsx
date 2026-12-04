import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBoundary from './ErrorBoundary'

function Boom(): never {
  throw new Error('bad record')
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('renders its children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>All good</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('All good')).toBeInTheDocument()
  })

  it('shows a recoverable message instead of a blank page, and Start over clears the saved conversation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    window.localStorage.setItem('vexia.chat.checkpoint.v1', '{"version":1}')
    const onReset = vi.fn()
    render(
      <ErrorBoundary onReset={onReset}>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on this page')
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(window.localStorage.getItem('vexia.chat.checkpoint.v1')).toBeNull()
    expect(onReset).toHaveBeenCalledTimes(1)
  })
})
