import type { ChatMessage } from '../agent/types'

/**
 * Conversation history (Phase 4). Each seeded conversation has a
 * full transcript — the exact turns the deterministic demo engine
 * produced for the recorded customer messages. The transcripts are
 * static data, captured once from the engine, so the history is a
 * record that cannot drift if the live demo store changes
 * mid-session (for example, if a refund is approved in the agent
 * workspace). Trace replay reuses the TraceView component, so the
 * replay shows the same reasoning steps, tools, sources, and
 * approval decisions the live workspace showed.
 *
 * The three recorded conversations:
 * - CONV-301 (Maya Chen, tracking ORD-1042) — resolved by the agent.
 * - CONV-302 (Jonas Weber, refund ORD-1044) — already refunded, the
 *   customer asked for a human, handed off.
 * - CONV-303 (Priya Nair, cancel subscription) — resolved by the
 *   agent; the cancellation waited in the approval gate.
 */

export const SEED_TRANSCRIPTS: Record<string, ChatMessage[]> = {
  'CONV-301': [
    { id: 'CONV-301-u1', role: 'user', text: 'Where is my order ORD-1042?' },
    {
      id: 'CONV-301-a1',
      role: 'agent',
      text: 'Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.',
      turn: {
        answer: 'Order ORD-1042 (Aurora Headphones) is shipped. Tracking number TRK-884120.',
        grounded: true,
        citations: [
          { id: 'ORD-1042', kind: 'order', title: 'Aurora Headphones — shipped' },
          { id: 'KB-2', kind: 'article', title: 'Order tracking' },
        ],
        trace: [
          { kind: 'intent', label: 'Understand intent', detail: 'Classified the message: "Where is my order ORD-1042?"' },
          {
            kind: 'supervisor',
            label: 'Supervisor: Order tracking worker',
            detail: 'Delegated to the Order tracking worker. Restricted tools: lookupOrder.',
          },
          { kind: 'retrieve', label: 'Retrieve tracking article', detail: 'Fetched KB-2 Order tracking from the knowledge base.' },
          { kind: 'tool', label: 'lookupOrder', detail: 'Called lookupOrder with orderId=ORD-1042.' },
          { kind: 'answer', label: 'Draft answer', detail: 'Composed the status from the order record and KB-2.' },
        ],
        tools: [
          {
            tool: 'lookupOrder',
            args: { orderId: 'ORD-1042' },
            result: 'Order ORD-1042: Aurora Headphones, status shipped, tracking TRK-884120.',
          },
        ],
        explanation: 'The status and tracking number came from the order record (ORD-1042); the tracking explanation came from KB-2.',
        escalated: false,
        worker: 'tracking',
        generative: {
          type: 'order-card',
          order: {
            id: 'ORD-1042',
            customerId: 'CUS-101',
            item: 'Aurora Headphones',
            amountCents: 12900,
            status: 'shipped',
            tracking: 'TRK-884120',
          },
        },
      },
    },
  ],
  'CONV-302': [
    { id: 'CONV-302-u1', role: 'user', text: 'I want a refund for ORD-1044' },
    {
      id: 'CONV-302-a1',
      role: 'agent',
      text: 'Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?',
      turn: {
        answer:
          'Order ORD-1044 (Aurora Headphones, $129.00) was already refunded, so I cannot refund it again. Would you like me to escalate this to a human agent?',
        grounded: true,
        citations: [
          { id: 'ORD-1044', kind: 'order', title: 'Aurora Headphones — refunded' },
          { id: 'KB-1', kind: 'article', title: 'Refund policy' },
        ],
        trace: [
          { kind: 'intent', label: 'Understand intent', detail: 'Classified the message: "I want a refund for ORD-1044"' },
          {
            kind: 'supervisor',
            label: 'Supervisor: Refund worker',
            detail: 'Delegated to the Refund worker. Restricted tools: lookupOrder, getPolicy.',
          },
          { kind: 'retrieve', label: 'Retrieve policy', detail: 'Fetched KB-1 Refund policy from the knowledge base.' },
          { kind: 'tool', label: 'lookupOrder', detail: 'Called lookupOrder with orderId=ORD-1044.' },
          {
            kind: 'guardrail',
            label: 'Guardrail: already refunded',
            detail: 'The order is already refunded; a second refund is not allowed.',
          },
        ],
        tools: [
          {
            tool: 'lookupOrder',
            args: { orderId: 'ORD-1044' },
            result: 'Order ORD-1044: Aurora Headphones, $129.00, status refunded.',
          },
        ],
        explanation:
          'The order record (ORD-1044) shows status "refunded" and the policy (KB-1) forbids a second refund, so the agent refused the action and offered a handoff.',
        escalated: false,
        worker: 'refund',
        generative: {
          type: 'order-card',
          order: {
            id: 'ORD-1044',
            customerId: 'CUS-103',
            item: 'Aurora Headphones',
            amountCents: 12900,
            status: 'refunded',
            tracking: 'TRK-884122',
          },
        },
      },
    },
    { id: 'CONV-302-u2', role: 'user', text: 'Yes, connect me to a human' },
    {
      id: 'CONV-302-a2',
      role: 'agent',
      text: 'Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.',
      turn: {
        answer:
          'Of course — I am handing this conversation to a human agent now, with the full history attached so you do not have to repeat anything.',
        grounded: true,
        citations: [],
        trace: [
          { kind: 'intent', label: 'Understand intent', detail: 'Classified the message: "Yes, connect me to a human"' },
          {
            kind: 'supervisor',
            label: 'Supervisor: Escalation worker',
            detail: 'Delegated to the Escalation worker. Restricted tools: escalate.',
          },
          {
            kind: 'handoff',
            label: 'Escalate to human',
            detail: 'Customer asked for a human. Handing off with the full trace attached.',
          },
        ],
        tools: [
          { tool: 'escalate', args: { reason: 'customer request' }, result: 'Conversation marked for a human handoff (demo: no support queue is connected).' },
        ],
        explanation: 'The customer explicitly asked for a human, so the agent escalated with the conversation history attached.',
        escalated: true,
        worker: 'escalation',
      },
    },
  ],
  'CONV-303': [
    { id: 'CONV-303-u1', role: 'user', text: 'Please cancel my subscription, I am Priya Nair' },
    {
      id: 'CONV-303-a1',
      role: 'agent',
      text: 'Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.',
      turn: {
        answer:
          'Priya Nair is on the Scale plan. A subscription can be cancelled at any time from Settings → Billing; it stays active until the end of the current billing period, with no partial-period refund. I have prepared the cancellation — a human needs to approve it before it takes effect.',
        grounded: true,
        citations: [
          { id: 'KB-3', kind: 'article', title: 'Cancelling a subscription' },
          { id: 'CUS-103', kind: 'customer', title: 'Priya Nair — Scale plan' },
        ],
        trace: [
          {
            kind: 'intent',
            label: 'Understand intent',
            detail: 'Classified the message: "Please cancel my subscription, I am Priya Nair"',
          },
          {
            kind: 'supervisor',
            label: 'Supervisor: Subscription worker',
            detail: 'Delegated to the Subscription worker. Restricted tools: lookupCustomer, getPolicy.',
          },
          { kind: 'retrieve', label: 'Retrieve policy', detail: 'Fetched KB-3 Cancelling a subscription from the knowledge base.' },
          { kind: 'tool', label: 'lookupCustomer', detail: 'Called lookupCustomer with customerId=CUS-103.' },
          {
            kind: 'answer',
            label: 'Draft answer',
            detail: 'Composed the cancellation answer from KB-3 and the customer record.',
          },
        ],
        tools: [
          {
            tool: 'lookupCustomer',
            args: { customerId: 'CUS-103' },
            result: 'Customer CUS-103: Priya Nair, plan Scale.',
          },
        ],
        explanation: 'The cancellation rules came from KB-3; the plan name came from the customer record when one was identified.',
        escalated: false,
        worker: 'subscription',
        requiresApproval: true,
        pendingAction: {
          id: 'act-seed',
          kind: 'cancel-subscription',
          customerId: 'CUS-103',
          summary:
            "Cancel Priya Nair's Scale plan subscription. It stays active until the end of the current billing period; no partial-period refund is issued.",
          status: 'pending',
          createdAt: '2026-12-03T10:00:00Z',
        },
      },
    },
  ],
}

/** The transcript for a conversation, or an empty list when it has no recorded turns. */
export function getTranscript(conversationId: string): ChatMessage[] {
  const transcript = SEED_TRANSCRIPTS[conversationId]
  if (!transcript) return []
  return JSON.parse(JSON.stringify(transcript)) as ChatMessage[]
}

/** The workers that handled a conversation, in the order they acted. */
export function conversationWorkers(conversationId: string): string[] {
  const workers: string[] = []
  for (const message of getTranscript(conversationId)) {
    if (message.turn && !workers.includes(message.turn.worker)) {
      workers.push(message.turn.worker)
    }
  }
  return workers
}

/** The last customer message in a conversation, for the co-pilot to draft against. */
export function lastCustomerMessage(conversationId: string): string | undefined {
  const transcript = getTranscript(conversationId)
  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    if (transcript[index].role === 'user') return transcript[index].text
  }
  return undefined
}
