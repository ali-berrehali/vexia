import { expect, test } from '@playwright/test'
import { askAgent, conversation, withFailingRecogniser } from './helpers'

test.describe('agent workspace', () => {
  test('agent page loads with stats, seed messages, and suggestions', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Agent workspace' })).toBeVisible()
    await expect(page.getByText('Turns in the demo sample')).toBeVisible()
    await expect(page.getByText('Contained by the agent')).toBeVisible()
    await expect(conversation(page)).toContainText('Hi, I need help with my order.')
    await expect(page.getByRole('button', { name: 'Where is order ORD-1042?' })).toBeVisible()
    await expect(page.getByLabel('Message the agent')).toBeVisible()
  })

  test('tracking question: grounded answer with citations and a visible trace', async ({ page }) => {
    await askAgent(page, 'Where is order ORD-1042?')
    const chat = conversation(page)
    await expect(chat).toContainText('Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.')
    // The order card renders inline (generative UI).
    await expect(chat).toContainText('Aurora Headphones')
    await expect(chat).toContainText('$129.00')
    // Citations: the order record and the tracking article.
    await expect(chat).toContainText('ORD-1042')
    await expect(chat).toContainText('KB-2')
    // The trace expands and shows the tool call and the worker.
    await page.getByRole('button', { name: /Show reasoning trace/ }).click()
    await expect(chat).toContainText('lookupOrder')
    await expect(chat).toContainText('Order tracking worker')
    await expect(chat).toContainText('Why this answer:')
  })

  test('refund policy question without an order number asks for it and cites KB-1', async ({ page }) => {
    await askAgent(page, 'I want a refund')
    const chat = conversation(page)
    await expect(chat).toContainText('Which order number is it')
    await expect(chat).toContainText('KB-1')
  })

  test('ungrounded question is refused honestly, never answered from invented facts', async ({ page }) => {
    await askAgent(page, 'What will the weather be tomorrow?')
    const chat = conversation(page)
    await expect(chat).toContainText('I do not have workspace data on that, so I will not guess.')
    await expect(chat).toContainText('Not grounded — the agent refused rather than guessing.')
  })

  test('suggestion chip sends the question and gets a grounded answer', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Where is order ORD-1042?' }).click()
    await expect(conversation(page)).toContainText('TRK-884120')
  })

  test('refund above the limit pauses for approval, then approval executes it', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1043')
    const chat = conversation(page)
    await expect(chat).toContainText('I can refund order ORD-1043 (Nimbus Keyboard, $89.00).')
    // The approval card appears and the conversation pauses.
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await expect(page.getByText('Refund $89.00 for order ORD-1043')).toBeVisible()
    await expect(page.getByText('The conversation is paused while a human reviews this action.')).toBeVisible()
    await expect(page.getByLabel('Message the agent')).toBeDisabled()

    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(chat).toContainText('Refund approved — $89.00 for order ORD-1043 (Nimbus Keyboard) was issued')
    await expect(page.getByRole('group', { name: 'Approval required' })).toHaveCount(0)
    // The order card now shows the order as refunded.
    await expect(page.getByRole('button', { name: 'Refunded', exact: true })).toBeVisible()
    await expect(page.getByLabel('Message the agent')).toBeEnabled()
  })

  test('rejecting a refund leaves the order unchanged', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1043')
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await page.getByRole('button', { name: 'Reject', exact: true }).click()
    await expect(conversation(page)).toContainText('the refund for order ORD-1043 was not issued. Nothing changed on the order.')
    await expect(page.getByRole('group', { name: 'Approval required' })).toHaveCount(0)
    // The order card still offers the refund.
    await expect(page.getByRole('button', { name: 'Refund $89.00' })).toBeVisible()
  })

  test('partial refund: editing the amount approves only the edited amount', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1043')
    await page.getByRole('button', { name: 'Edit amount' }).click()
    await page.getByLabel('Refund amount (USD)').fill('50.00')
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(conversation(page)).toContainText('Refund approved — $50.00 for order ORD-1043')
  })

  test('refund of an already-refunded order is refused, with no approval card', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1044')
    const chat = conversation(page)
    await expect(chat).toContainText('Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again.')
    await expect(page.getByRole('group', { name: 'Approval required' })).toHaveCount(0)
  })

  test('order-card Refund button routes through the approval gate', async ({ page }) => {
    await askAgent(page, 'Where is order ORD-1043?')
    await expect(conversation(page)).toContainText('Order ORD-1043 (Nimbus Keyboard) is delivered.')
    await page.getByRole('button', { name: 'Refund $89.00' }).click()
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await expect(page.getByText('Refund of $89.00 for order ORD-1043 is ready')).toBeVisible()
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(conversation(page)).toContainText('Refund approved — $89.00 for order ORD-1043')
  })

  test('subscription cancellation pauses for approval, then approval executes it', async ({ page }) => {
    await askAgent(page, 'Cancel Maya’s subscription')
    const chat = conversation(page)
    await expect(chat).toContainText('Maya Chen is on the Growth plan.')
    await expect(page.getByRole('group', { name: 'Approval required' })).toBeVisible()
    await expect(page.getByText(/Cancel Maya Chen's Growth plan subscription/)).toBeVisible()
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(chat).toContainText('Cancellation approved — Maya Chen\'s Growth plan stays active until the end of the current billing period')
  })

  test('asking for a human hands the conversation off and disables the input', async ({ page }) => {
    await askAgent(page, 'Talk to a human')
    const chat = conversation(page)
    await expect(chat).toContainText('handing this conversation to a human agent now')
    await expect(page.getByText(/marked for a human handoff\. In this demo the handoff is simulated/)).toBeVisible()
    await expect(page.getByLabel('Message the agent')).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  })

  test('a handoff survives a reload, and New conversation unlocks the workspace', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Talk to a human', exact: true }).click()
    await expect(page.getByLabel('Message the agent')).toBeDisabled()
    await page.reload()
    await expect(page.getByLabel('Message the agent')).toBeDisabled()
    await page.getByRole('button', { name: 'New conversation', exact: true }).click()
    await expect(page.getByLabel('Message the agent')).toBeEnabled()
    await expect(page.getByText(/This conversation was marked for a human handoff/)).toHaveCount(0)
    await page.reload()
    await expect(page.getByLabel('Message the agent')).toBeEnabled()
    // The workspace answers again after the reset.
    await page.getByLabel('Message the agent').fill('Where is order ORD-1042?')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(conversation(page)).toContainText('TRK-884120')
  })

  test('a 5-digit order id is never mapped onto a demo order', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-10431')
    await expect(conversation(page)).toContainText('I could not find order ORD-10431')
    await expect(page.getByText('Approval required')).toHaveCount(0)
  })

  test('voice input fails gracefully in a browser without a working recogniser', async ({ page }) => {
    // The recogniser here is the refusing stub (browsers disagree
    // about real voice input), so the app must answer the failure
    // with a polite alert instead of hanging in a listening state.
    await withFailingRecogniser(page)
    await page.goto('/')
    await page.getByRole('button', { name: 'Voice input' }).click()
    await expect(page.getByRole('alert')).toContainText('Voice input failed')
    await expect(page.getByText('Listening… speak now.')).toHaveCount(0)
    // The chat still works after the voice failure.
    await askAgent(page, 'Where is order ORD-1042?')
    await expect(conversation(page)).toContainText('TRK-884120')
  })

  test('read-aloud control is offered on agent replies', async ({ page }) => {
    await askAgent(page, 'Where is order ORD-1042?')
    await expect(page.getByRole('button', { name: 'Listen to this reply aloud' }).first()).toBeVisible()
  })

  test('approved refund survives a reload: checkpoint restores the conversation', async ({ page }) => {
    await askAgent(page, 'Refund order ORD-1043')
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(conversation(page)).toContainText('Refund approved — $89.00 for order ORD-1043')
    await page.reload()
    await expect(conversation(page)).toContainText('Refund approved — $89.00 for order ORD-1043')
    await expect(page.getByRole('button', { name: 'Refunded', exact: true })).toBeVisible()
    // The refunded order cannot be refunded again after the reload.
    await page.getByLabel('Message the agent').fill('Refund order ORD-1043')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(conversation(page)).toContainText('was already refunded, so I cannot refund it again.')
  })
})
