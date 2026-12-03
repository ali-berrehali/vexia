import { beforeEach, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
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
})
