import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import ChatPanel from './ChatPanel'
import { demoStore, resetDemoStore } from '../data/store'
import type { SpeechRecognitionLike } from '../agent/voice'

class FakeRecognition implements SpeechRecognitionLike {
  static instances: FakeRecognition[] = []
  lang = ''
  interimResults = false
  continuous = false
  onresult: SpeechRecognitionLike['onresult'] = null
  onend: SpeechRecognitionLike['onend'] = null
  onerror: SpeechRecognitionLike['onerror'] = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()

  constructor() {
    FakeRecognition.instances.push(this)
  }
}

class FakeUtterance {
  text: string
  lang = ''
  onend: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(text: string) {
    this.text = text
  }
}

async function sendMessage(text: string) {
  await userEvent.type(screen.getByLabelText('Message the agent'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
}

describe('ChatPanel — Phase 3', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetDemoStore()
    FakeRecognition.instances = []
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('disables voice input when the browser has no speech support', () => {
    render(<ChatPanel />)
    const voiceButton = screen.getByRole('button', { name: 'Voice input' })
    expect(voiceButton).toBeDisabled()
    expect(voiceButton).toHaveAttribute('title', 'Voice input is not supported in this browser')
  })

  it('dictates a message through the Voice button', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    render(<ChatPanel />)
    const voiceButton = screen.getByRole('button', { name: 'Voice input' })
    expect(voiceButton).toBeEnabled()
    await userEvent.click(voiceButton)
    expect(screen.getByText('Listening… speak now.')).toBeInTheDocument()
    FakeRecognition.instances[0].onresult?.({
      results: [{ 0: { transcript: 'Where is order ORD-1042?' }, isFinal: true, length: 1 }],
      resultIndex: 0,
    })
    expect(await screen.findByDisplayValue('Where is order ORD-1042?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/is shipped\. Tracking number TRK-884120/)).toBeInTheDocument()
  })

  it('reads a reply aloud and stops on request', async () => {
    const speak = vi.fn()
    const cancel = vi.fn()
    vi.stubGlobal('speechSynthesis', { speak, cancel })
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    render(<ChatPanel />)
    const listenButton = screen.getByRole('button', { name: 'Listen to this reply aloud' })
    await userEvent.click(listenButton)
    expect(speak).toHaveBeenCalledTimes(1)
    expect((speak.mock.calls[0][0] as FakeUtterance).text).toContain('Hi Maya')
    expect(screen.getByRole('button', { name: 'Stop reading this reply aloud' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Stop reading this reply aloud' }))
    expect(cancel).toHaveBeenCalled()
  })

  it('renders an order card and pauses on an approval for a refund', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    expect(await screen.findByText('Order ORD-1042')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refund $129.00' })).toBeInTheDocument()
    expect(screen.getByText('Approval required')).toBeInTheDocument()
    expect(screen.getByText('The conversation is paused while a human reviews this action.')).toBeInTheDocument()
    expect(screen.getByLabelText('Message the agent')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('approves a refund, updates the order, and resumes the conversation', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/Refund approved — \$129\.00 for order ORD-1042/)).toBeInTheDocument()
    expect(screen.queryByText('Approval required')).toBeNull()
    expect(screen.getByRole('button', { name: 'Refunded' })).toBeDisabled()
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
    expect(screen.getByLabelText('Message the agent')).toBeEnabled()
  })

  it('approves a partial refund after editing the amount', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    await userEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    const input = screen.getByLabelText('Refund amount (USD)')
    await userEvent.clear(input)
    await userEvent.type(input, '50.00')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/Refund approved — \$50\.00 for order ORD-1042/)).toBeInTheDocument()
  })

  it('rejects a refund without changing the order', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(await screen.findByText(/was not issued\. Nothing changed on the order/)).toBeInTheDocument()
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
    expect(screen.getByLabelText('Message the agent')).toBeEnabled()
  })

  it('approves a cancellation prepared by the agent', async () => {
    render(<ChatPanel />)
    await sendMessage("Cancel Maya's subscription")
    expect(await screen.findByText('Approval required')).toBeInTheDocument()
    expect(screen.getByText(/Cancel Maya Chen's Growth plan subscription/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/Cancellation approved — Maya Chen's Growth plan/)).toBeInTheDocument()
  })

  it('refunding from the order card also goes through approval', async () => {
    render(<ChatPanel />)
    await sendMessage('Where is order ORD-1042?')
    expect(await screen.findByText('Order ORD-1042')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Refund $129.00' }))
    expect(await screen.findByText('Approval required')).toBeInTheDocument()
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
  })

  it('restores the checkpoint after a reload, including a waiting approval', async () => {
    const { unmount } = render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    expect(window.localStorage.getItem('vexia.chat.checkpoint.v1')).toContain('ORD-1042')
    unmount()
    render(<ChatPanel />)
    expect(screen.getByText('Approval required')).toBeInTheDocument()
    expect(screen.getByText(/Refund \$129\.00 for order ORD-1042/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message the agent')).toBeDisabled()
  })

  it('shows which worker handled the turn in the trace', async () => {
    render(<ChatPanel />)
    await sendMessage('Where is order ORD-1042?')
    await userEvent.click(await screen.findByRole('button', { name: /Show reasoning trace/ }))
    expect(screen.getByText(/Handled by the/)).toBeInTheDocument()
    expect(screen.getByText(/Supervisor: Order tracking worker/)).toBeInTheDocument()
    expect(screen.getAllByText(/Order tracking worker/).length).toBeGreaterThanOrEqual(2)
  })

  it('approval state: 0 axe violations', async () => {
    const { container } = render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    const results = await axe.run(container)
    expect(results.violations).toEqual([])
  })

  it('a handoff survives a reload, and New conversation unlocks the chat', async () => {
    const { unmount } = render(<ChatPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Talk to a human' }))
    expect(await screen.findByText(/This conversation was marked for a human handoff/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message the agent')).toBeDisabled()
    unmount()
    render(<ChatPanel />)
    expect(screen.getByLabelText('Message the agent')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(screen.getByLabelText('Message the agent')).toBeEnabled()
    expect(screen.queryByText(/This conversation was marked for a human handoff/)).toBeNull()
    expect(JSON.parse(window.localStorage.getItem('vexia.chat.checkpoint.v1')!).escalated).toBe(false)
  })

  it('"agent" alone does not hand the conversation off', async () => {
    render(<ChatPanel />)
    await sendMessage('Is this agent any good?')
    expect(await screen.findByText(/I do not have workspace data on that/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message the agent')).toBeEnabled()
  })

  it('New conversation also resets refunded orders', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await screen.findByText(/Refund approved/)
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('refunded')
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
    expect(screen.queryByText(/Refund approved/)).toBeNull()
  })

  it('shows a partial refund on the order card and offers the rest', async () => {
    render(<ChatPanel />)
    await sendMessage('Refund order ORD-1042')
    await screen.findByText('Approval required')
    await userEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    const input = screen.getByLabelText('Refund amount (USD)')
    await userEvent.clear(input)
    await userEvent.type(input, '50.00')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/\$79\.00 of the order remains refundable/)).toBeInTheDocument()
    expect(screen.getByText('Refunded so far')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refund $79.00' })).toBeEnabled()
  })

  it('discards a corrupt checkpoint instead of crashing', () => {
    window.localStorage.setItem(
      'vexia.chat.checkpoint.v1',
      JSON.stringify({
        version: 1,
        messages: [{ id: 'x', role: 'agent', text: 'bad', turn: { trace: [null] } }],
        pendingAction: null,
        escalated: false,
        executedActions: [],
      }),
    )
    render(<ChatPanel />)
    expect(screen.getByText(/Hi Maya/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message the agent')).toBeEnabled()
  })

  it('tells the user when the conversation cannot be saved', async () => {
    const realSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      render(<ChatPanel />)
      expect(await screen.findByText(/not saving the conversation/)).toBeInTheDocument()
    } finally {
      Storage.prototype.setItem = realSetItem
    }
  })

  it('disables input while a remote turn is in flight', async () => {
    vi.stubEnv('VITE_VEXIA_MODEL_PROVIDER', 'remote')
    vi.stubEnv('VITE_VEXIA_MODEL_API_KEY', 'test-key-123')
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
    try {
      render(<ChatPanel />)
      await sendMessage('Hello there')
      expect(await screen.findByText('The agent is answering…')).toBeInTheDocument()
      expect(screen.getByLabelText('Message the agent')).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Where is order ORD-1042?' })).toBeDisabled()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('in remote mode, sends the conversation and records an approval without touching demo records', async () => {
    vi.stubEnv('VITE_VEXIA_MODEL_PROVIDER', 'remote')
    vi.stubEnv('VITE_VEXIA_MODEL_API_KEY', 'test-key-123')
    const remoteTurn = {
      answer: 'I prepared a refund of $129.00 for ORD-1042. A human has to approve it.',
      grounded: true,
      citations: [{ id: 'ORD-1042', kind: 'order', title: 'Aurora Headphones' }],
      trace: [{ kind: 'guardrail', label: 'Approval required', detail: 'Refund held.' }],
      tools: [],
      explanation: 'Refund policy allows it.',
      escalated: false,
      worker: 'refund',
      requiresApproval: true,
      pendingAction: {
        id: 'action-remote-1',
        kind: 'refund',
        orderId: 'ORD-1042',
        amountCents: 12900,
        summary: 'Refund $129.00 for ORD-1042',
        status: 'pending',
        createdAt: '2026-12-15T00:00:00Z',
      },
    }
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => remoteTurn })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<ChatPanel />)
      await sendMessage('Refund ORD-1042 please')
      await screen.findByText('Approval required')
      const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as {
        history?: Array<{ role: string }>
      }
      expect(body.history?.length).toBeGreaterThan(0)
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
      expect(await screen.findByText(/Vexia does not move money: issue the \$129\.00 refund for order ORD-1042/)).toBeInTheDocument()
      expect(demoStore.orders.getOne('ORD-1042')!.status).toBe('shipped')
      expect(screen.getByLabelText('Message the agent')).toBeEnabled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
