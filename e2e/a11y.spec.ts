import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { askAgent, withFailingRecogniser } from './helpers'

/**
 * Full WCAG 2.2 AA browser audit (Phase 5). Unlike the jsdom axe run
 * in the Vitest suite, this runs in real Chromium with layout and
 * applied styles, so colour-contrast and visibility-dependent rules
 * are actually evaluated. Results are recorded in docs/A11Y.md.
 */
async function expectNoViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze()
  expect(
    results.violations,
    `${label}: axe violations:\n${JSON.stringify(results.violations, null, 2)}`,
  ).toEqual([])
}

test.describe('browser axe audit', () => {
  test('agent workspace', async ({ page }) => {
    await page.goto('/')
    await expectNoViolations(page, 'Agent workspace')
  })

  test('agent workspace with the approval card open', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1043')
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await expectNoViolations(page, 'Approval card')
  })

  test('conversations list', async ({ page }) => {
    await page.goto('/conversations')
    await expectNoViolations(page, 'Conversations')
  })

  test('conversations with a trace replay and co-pilot open', async ({ page }) => {
    await page.goto('/conversations')
    await page.getByRole('button', { name: 'View replay of CONV-301' }).click()
    await page.getByRole('button', { name: /Show reasoning trace/ }).first().click()
    await expectNoViolations(page, 'Conversations replay')
  })

  test('playbooks list and dry-run result', async ({ page }) => {
    await page.goto('/playbooks')
    await expectNoViolations(page, 'Playbooks list')
    await page.getByRole('tab', { name: 'Dry-run simulator' }).click()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByText('SIMULATION — not a live run')).toBeVisible()
    await expectNoViolations(page, 'Playbooks dry-run result')
  })

  test('agent workspace with an ungrounded answer and a voice error', async ({ page }) => {
    await withFailingRecogniser(page)
    await askAgent(page, 'What will the weather be tomorrow?')
    await page.getByRole('button', { name: /Show reasoning trace/ }).click()
    await expect(page.getByText('Not grounded — the agent refused rather than guessing.')).toBeVisible()
    await page.getByRole('button', { name: 'Voice input' }).click()
    await expect(page.getByRole('alert')).toContainText('Voice input failed')
    await expectNoViolations(page, 'Ungrounded answer and voice error')
  })

  test('analytics', async ({ page }) => {
    await page.goto('/analytics')
    await expectNoViolations(page, 'Analytics')
  })

  test('settings', async ({ page }) => {
    await page.goto('/settings')
    await expectNoViolations(page, 'Settings')
  })
})
