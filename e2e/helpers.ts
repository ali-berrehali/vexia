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

/**
 * Replace the speech recogniser with one that always fails, before
 * the app loads. Browsers disagree about voice input: some Chromium
 * builds refuse the request outright, while Playwright's headless
 * shell accepts it and keeps listening. The voice-failure tests
 * install this stub so they exercise the app's error path the same
 * way on every machine.
 */
export async function withFailingRecogniser(page: Page) {
  await page.addInitScript(() => {
    // A recogniser that refuses every request. The app constructs it
    // with `new`, so this is a factory function that hands back the
    // same refusing object each time.
    function refusingRecognition() {
      const rec = {
        lang: 'en-US',
        interimResults: false,
        continuous: false,
        onresult: null as ((event: unknown) => void) | null,
        onend: null as (() => void) | null,
        onerror: null as ((event: { error: string }) => void) | null,
        start() {
          setTimeout(() => {
            rec.onerror?.({ error: 'network' })
            rec.onend?.()
          }, 0)
        },
        stop() {},
        abort() {},
      }
      return rec
    }
    const w = window as unknown as Record<string, unknown>
    w.SpeechRecognition = refusingRecognition
    w.webkitSpeechRecognition = refusingRecognition
  })
}
