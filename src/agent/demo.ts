import type { Customer, KnowledgeArticle, Order } from './types'

/**
 * Demo workspace data. The agent may only cite records from this
 * dataset; anything outside it is ungrounded and must be refused.
 * This is the single source of truth for the Phase 1 demo engine.
 */

export const knowledgeBase: KnowledgeArticle[] = [
  {
    id: 'KB-1',
    title: 'Refund policy',
    body: 'Orders can be refunded within 30 days of delivery. Refunds are issued to the original payment method and take 3–5 business days. Orders already marked refunded cannot be refunded again.',
  },
  {
    id: 'KB-2',
    title: 'Order tracking',
    body: 'Every shipped order has a tracking number. Tracking updates appear within 24 hours of the parcel leaving the warehouse. Delivered orders show the delivery date and the name of the person who signed for the parcel.',
  },
  {
    id: 'KB-3',
    title: 'Cancelling a subscription',
    body: 'A subscription can be cancelled at any time from Settings → Billing. Cancellation takes effect at the end of the current billing period; no partial-period refunds are issued.',
  },
]

export const customers: Customer[] = [
  {
    id: 'CUS-101',
    name: 'Maya Chen',
    email: 'maya.chen@example.com',
    plan: 'Growth',
  },
  {
    id: 'CUS-102',
    name: 'Jonas Weber',
    email: 'jonas.weber@example.com',
    plan: 'Starter',
  },
  {
    id: 'CUS-103',
    name: 'Priya Nair',
    email: 'priya.nair@example.com',
    plan: 'Scale',
  },
]

export const orders: Order[] = [
  {
    id: 'ORD-1042',
    customerId: 'CUS-101',
    item: 'Aurora Headphones',
    amountCents: 12900,
    status: 'shipped',
    tracking: 'TRK-884120',
  },
  {
    id: 'ORD-1043',
    customerId: 'CUS-102',
    item: 'Nimbus Keyboard',
    amountCents: 8900,
    status: 'delivered',
    tracking: 'TRK-884121',
  },
  {
    id: 'ORD-1044',
    customerId: 'CUS-103',
    item: 'Aurora Headphones',
    amountCents: 12900,
    status: 'refunded',
    tracking: 'TRK-884122',
  },
]

export function formatAmount(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}
