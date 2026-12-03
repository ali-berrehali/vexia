import { expect, test } from '@playwright/test'
import { toast } from './helpers'

test.describe('conversations, playbooks, and analytics', () => {
  test('conversations list shows all three, and the outcome filter narrows it', async ({ page }) => {
    await page.goto('/conversations')
    await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible()
    await expect(page.getByText('3 of 3 conversations.')).toBeVisible()
    await expect(page.getByText('Maya Chen')).toBeVisible()
    await expect(page.getByText('Jonas Weber')).toBeVisible()
    await expect(page.getByText('Priya Nair')).toBeVisible()

    await page.getByLabel('Outcome').selectOption('Handed off')
    await expect(page.getByText('1 of 3 conversations.')).toBeVisible()
    await expect(page.getByText('Jonas Weber')).toBeVisible()
    await expect(page.getByText('Maya Chen')).toHaveCount(0)
  })

  test('replaying a conversation shows its transcript, trace, and co-pilot', async ({ page }) => {
    await page.goto('/conversations')
    await page.getByRole('button', { name: 'View replay of CONV-301' }).click()
    const replay = page.getByRole('region', { name: 'Replay of CONV-301' })
    await expect(replay).toBeVisible()
    await expect(replay).toContainText('Where is my order ORD-1042?')
    await expect(replay).toContainText('Order ORD-1042 (Aurora Headphones) is shipped.')
    await page.getByRole('button', { name: /Show reasoning trace/ }).first().click()
    await expect(replay).toContainText('lookupOrder')
    // The co-pilot offers grounded drafts for the human agent.
    await expect(page.getByText('Agent Assist — co-pilot')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Accept', exact: true }).first()).toBeVisible()
  })

  test('co-pilot: accepting a suggested reply fills the human reply box, then sends it', async ({ page }) => {
    await page.goto('/conversations')
    await page.getByRole('button', { name: 'View replay of CONV-301' }).click()
    await page.getByRole('button', { name: 'Accept', exact: true }).first().click()
    const replyBox = page.getByLabel('Your reply as the human agent')
    await expect(replyBox).not.toHaveValue('')
    await expect(page.getByText('Accepted — the draft is in your reply box below.')).toBeVisible()
    await page.getByRole('button', { name: 'Send reply' }).click()
    await expect(toast(page)).toContainText('Reply sent to the customer.')
    await expect(page.getByText('You (human agent)')).toBeVisible()
  })

  test('a handed-off conversation can be marked as resolved', async ({ page }) => {
    await page.goto('/conversations')
    await page.getByRole('button', { name: 'View replay of CONV-302' }).click()
    await page.getByRole('button', { name: 'Mark as resolved' }).click()
    await expect(toast(page)).toContainText('CONV-302 marked as resolved.')
    await expect(page.getByText('CONV-302 marked as resolved.')).toBeVisible()
  })

  test('playbook dry-run shows the simulated trace before anything goes live', async ({ page }) => {
    await page.goto('/playbooks')
    await page.getByRole('tab', { name: 'Dry-run simulator' }).click()
    await expect(page.getByRole('button', { name: 'Run simulation' })).toBeVisible()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByText('SIMULATION — not a live run')).toBeVisible()
    await expect(page.getByText('Playbook: Refund within 30 days (version 1)')).toBeVisible()
    await expect(page.getByText('Sample message: Where is order ORD-1042?')).toBeVisible()
    await expect(page.getByText('Tools that would be called:')).toBeVisible()
    await expect(page.getByText('Guardrail checks:')).toBeVisible()
    await expect(page.getByText('Expected answer:')).toBeVisible()
  })

  test('creating a playbook adds it to the list with a saved-version toast', async ({ page }) => {
    await page.goto('/playbooks')
    await page.getByRole('button', { name: 'New playbook' }).click()
    await page.getByLabel('Title').fill('E2E test playbook')
    await page.getByLabel('Steps (one per line)').fill('Look up the order.\nConfirm the amount with the customer.')
    await page.getByRole('button', { name: 'Create playbook' }).click()
    await expect(toast(page)).toContainText('Playbook saved as version 1.')
    await expect(page.getByText('E2E test playbook')).toBeVisible()
  })

  test('analytics shows the computed sample and the CSV export has all 30 rows', async ({ page }) => {
    await page.goto('/analytics')
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
    await expect(page.getByText('Containment rate')).toBeVisible()
    await expect(page.getByText('Demo sample: 30 turns, 2026-11-27 – 2026-12-03.')).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download the underlying rows (CSV)' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('vexia-analytics.csv')
    const path = await download.path()
    expect(path).toBeTruthy()
    const { readFileSync } = await import('node:fs')
    const csv = readFileSync(path!, 'utf8')
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('conversation,date,channel,worker,grounded,escalated,resolved,first_reply_ms')
    expect(lines).toHaveLength(31) // header + 30 turn rows
  })

  test('experiments: adding a candidate version makes the A/B run show results', async ({ page }) => {
    await page.goto('/analytics')
    await page.getByRole('button', { name: 'Add a candidate version' }).click()
    await page.getByRole('button', { name: 'Save candidate version' }).click()
    await expect(toast(page)).toContainText('Candidate version 2 saved.')
    await page.getByLabel('Version B').selectOption('2')
    await page.getByRole('button', { name: 'Run experiment' }).click()
    await expect(page.getByText('Experiment results by version')).toBeVisible()
    await expect(page.getByText(/Version A wins|Version B wins|No clear winner/)).toBeVisible()
  })
})
