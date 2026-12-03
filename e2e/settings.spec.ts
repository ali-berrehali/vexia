import { expect, test } from '@playwright/test'
import { askAgent, conversation, toast, withRefundLimit } from './helpers'

test.describe('settings', () => {
  test('settings page loads with the defaults', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByLabel('Workspace name')).toHaveValue('Vexia demo workspace')
    await expect(page.getByLabel('Auto-approve refunds up to (dollars)')).toHaveValue('0')
    await expect(page.getByRole('combobox', { name: 'Model provider' })).toHaveValue('local')
    await expect(page.getByText('API key not set')).toBeVisible()
  })

  test('changing the refund limit saves and persists across a reload', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Auto-approve refunds up to (dollars)').fill('100')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(toast(page)).toContainText('Settings saved.')
    await page.reload()
    await expect(page.getByLabel('Auto-approve refunds up to (dollars)')).toHaveValue('100')
  })

  test('a saved refund limit is honoured: refunds within it skip the approval gate', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Auto-approve refunds up to (dollars)').fill('100')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(toast(page)).toContainText('Settings saved.')

    // ORD-1043 costs $89.00, inside the new $100 limit.
    await askAgent(page, 'Refund order ORD-1043')
    await expect(page.getByRole('group', { name: 'Approval required' })).toHaveCount(0)
    await expect(conversation(page)).toContainText('Refund approved — $89.00 for order ORD-1043 (Nimbus Keyboard) was issued')
    await expect(conversation(page)).toContainText('within the workspace auto-approval limit ($100.00)')
  })

  test('a refund above the saved limit still pauses for approval', async ({ page }) => {
    // $100 limit, ORD-1042 costs $129.00 — above the limit.
    await withRefundLimit(page, 10_000)
    await askAgent(page, 'Refund order ORD-1042')
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await expect(conversation(page)).toContainText('I can refund order ORD-1042 (Aurora Headphones, $129.00).')
  })

  test('an invalid refund limit is rejected and the old value stays', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Auto-approve refunds up to (dollars)').fill('-5')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('alert')).toContainText('Enter a whole-dollar amount of $0 or more.')
    await page.reload()
    await expect(page.getByLabel('Auto-approve refunds up to (dollars)')).toHaveValue('0')
  })

  test('reset to defaults restores the $0 refund limit', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Auto-approve refunds up to (dollars)').fill('100')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(toast(page)).toContainText('Settings saved.')
    await page.getByRole('button', { name: 'Reset to defaults' }).click()
    await expect(toast(page)).toContainText('Settings reset to the defaults.')
    await expect(page.getByLabel('Auto-approve refunds up to (dollars)')).toHaveValue('0')
  })

  test('renaming the workspace saves and persists', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Workspace name').fill('Support desk')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(toast(page)).toContainText('Settings saved.')
    await page.reload()
    await expect(page.getByLabel('Workspace name')).toHaveValue('Support desk')
  })
})
