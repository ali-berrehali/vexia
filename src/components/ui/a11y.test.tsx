import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import axe from 'axe-core'
import App from '../../App'
import { resetDemoStore } from '../../data/store'

/**
 * axe baseline — renders the real App at each route and runs axe-core
 * over it. Results are recorded in docs/A11Y.md. The agent page must
 * have 0 violations; the other pages are checked the same way.
 */
async function runAxeOnRoute(route: string) {
  const { container } = render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  )
  return axe.run(container)
}

describe('axe baseline', () => {
  beforeEach(() => {
    resetDemoStore()
    localStorage.clear()
  })

  it('agent page: 0 violations', async () => {
    const results = await runAxeOnRoute('/')
    expect(results.violations).toEqual([])
  })

  it('conversations page: 0 violations', async () => {
    const results = await runAxeOnRoute('/conversations')
    expect(results.violations).toEqual([])
  })

  it('playbooks page: 0 violations', async () => {
    const results = await runAxeOnRoute('/playbooks')
    expect(results.violations).toEqual([])
  })

  it('analytics page: 0 violations', async () => {
    const results = await runAxeOnRoute('/analytics')
    expect(results.violations).toEqual([])
  })

  it('settings page: 0 violations', async () => {
    const results = await runAxeOnRoute('/settings')
    expect(results.violations).toEqual([])
  })

  it('conversations page with a replay open: 0 violations', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <MemoryRouter initialEntries={['/conversations']}>
        <App />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'View replay of CONV-302' }))
    expect(screen.getByText('CONV-302 — Jonas Weber')).toBeInTheDocument()
    const results = await axe.run(container)
    expect(results.violations).toEqual([])
  })
})
