import type { Conversation, Customer, KnowledgeArticle, Order, Playbook } from '../agent/types'
import { customers, knowledgeBase, orders } from '../agent/demo'
import { InMemoryProvider } from './provider'
import type { DataProvider } from './provider'

export interface DemoStore {
  conversations: DataProvider<Conversation>
  customers: DataProvider<Customer>
  orders: DataProvider<Order>
  articles: DataProvider<KnowledgeArticle>
  playbooks: DataProvider<Playbook>
}

const SEED_CONVERSATIONS: Conversation[] = [
  { id: 'CONV-301', customerId: 'CUS-101', customer: 'Maya Chen', topic: 'Order ORD-1042 tracking', status: 'Resolved by agent', channel: 'Chat', startedAt: '2026-12-02' },
  { id: 'CONV-302', customerId: 'CUS-102', customer: 'Jonas Weber', topic: 'Refund for ORD-1044', status: 'Handed off', channel: 'Chat', startedAt: '2026-12-03' },
  { id: 'CONV-303', customerId: 'CUS-103', customer: 'Priya Nair', topic: 'Cancel subscription', status: 'Resolved by agent', channel: 'Voice', startedAt: '2026-12-01' },
]

export const SEED_PLAYBOOKS: Playbook[] = [
  {
    id: 'PB-1',
    title: 'Refund within 30 days',
    steps: [
      'Look up the order by its order number.',
      'If the order is already refunded, refuse a second refund and offer a handoff to a human.',
      'Otherwise confirm the amount and the 3–5 business day window, then ask the customer before issuing the refund.',
    ],
    status: 'live',
    version: 1,
    updatedAt: '2026-12-03T10:00:00Z',
    versions: [
      {
        version: 1,
        title: 'Refund within 30 days',
        steps: [
          'Look up the order by its order number.',
          'If the order is already refunded, refuse a second refund and offer a handoff to a human.',
          'Otherwise confirm the amount and the 3–5 business day window, then ask the customer before issuing the refund.',
        ],
        changeSummary: 'Initial version.',
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ],
  },
  {
    id: 'PB-2',
    title: 'Order tracking',
    steps: [
      'Ask for the order number when it is missing.',
      'Report the status and tracking number from the order record only.',
      'Never guess a delivery date.',
    ],
    status: 'live',
    version: 1,
    updatedAt: '2026-12-03T10:00:00Z',
    versions: [
      {
        version: 1,
        title: 'Order tracking',
        steps: [
          'Ask for the order number when it is missing.',
          'Report the status and tracking number from the order record only.',
          'Never guess a delivery date.',
        ],
        changeSummary: 'Initial version.',
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ],
  },
  {
    id: 'PB-3',
    title: 'Cancel a subscription',
    steps: [
      'Confirm the customer and plan first.',
      'Cancellation takes effect at the end of the billing period; say so plainly.',
      'No partial-period refund is issued.',
    ],
    status: 'live',
    version: 1,
    updatedAt: '2026-12-03T10:00:00Z',
    versions: [
      {
        version: 1,
        title: 'Cancel a subscription',
        steps: [
          'Confirm the customer and plan first.',
          'Cancellation takes effect at the end of the billing period; say so plainly.',
          'No partial-period refund is issued.',
        ],
        changeSummary: 'Initial version.',
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ],
  },
]

/**
 * Build a fresh demo store, seeded from the demo dataset in
 * src/agent/demo.ts. Every provider is in-memory and independent, so
 * tests can build a clean store per test.
 */
export function createDemoStore(): DemoStore {
  return {
    conversations: new InMemoryProvider<Conversation>(SEED_CONVERSATIONS, 'CONV'),
    customers: new InMemoryProvider<Customer>(customers, 'CUS'),
    orders: new InMemoryProvider<Order>(orders, 'ORD'),
    articles: new InMemoryProvider<KnowledgeArticle>(knowledgeBase, 'KB'),
    playbooks: new InMemoryProvider<Playbook>(SEED_PLAYBOOKS, 'PB'),
  }
}

/**
 * The shared demo store the app pages and the demo engine read from.
 * In-memory for the demo session only — nothing is persisted.
 * Tests should call `resetDemoStore()` (or build their own store with
 * `createDemoStore()`) to avoid leaking state between tests.
 */
export let demoStore: DemoStore = createDemoStore()

export function resetDemoStore(): DemoStore {
  demoStore = createDemoStore()
  return demoStore
}

/**
 * Reset only the order and customer records back to the seed data — the
 * records a conversation's approved actions are allowed to change.
 * Used by the chat's "New conversation" control; any playbook edits
 * made during the session are left alone.
 */
export function resetDemoRecords(): void {
  demoStore.orders = new InMemoryProvider<Order>(orders, 'ORD')
  demoStore.customers = new InMemoryProvider<Customer>(customers, 'CUS')
}
