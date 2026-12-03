import type { Page } from '@playwright/test'

/** The chat input on the Agent workspace page. */
export const CHAT_INPUT_LABEL = 'Message the agent'

/**
 * Send a message to the agent from the Agent workspace. Starts from
 * the agent page (or stays there if already there), types the text,
 * and sends it.
 */
export async function askAgent(page: Page, text: string) {
  await page.goto('/')
  await page.getByLabel(CHAT_INPUT_LABEL).fill(text)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

/** The toast live region (the only role="status" with aria-live="polite"). */
export function toast(page: Page) {
  return page.locator('[aria-live="polite"][role="status"]')
}

/** The conversation region on the Agent workspace page. */
export function conversation(page: Page) {
  return page.getByLabel('Agent conversation')
}

/**
 * Seed workspace settings before the app loads, so a test can run
 * with a chosen refund auto-approval limit. The settings key and
 * shape match src/agent/settings.ts; every field is a valid default
 * except the limit under test.
 */
export async function withRefundLimit(page: Page, limitCents: number) {
  await page.addInitScript((cents: number) => {
    window.localStorage.setItem(
      'vexia-settings-v1',
      JSON.stringify({
        workspaceName: 'Vexia demo workspace',
        modelProvider: 'local',
        modelBaseUrl: 'http://localhost:8787',
        modelName: 'vexia-remote-1',
        refundApprovalLimitCents: cents,
        requireApprovalForCancellation: true,
        escalateOnUngrounded: false,
      }),
    )
  }, limitCents)
}
