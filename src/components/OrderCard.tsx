import { refundedCents, remainingRefundCents } from '../agent/approval'
import { formatAmount } from '../agent/demo'
import type { Order } from '../agent/types'
import Badge, { type BadgeTone } from './ui/Badge'
import Button from './ui/Button'
import Card from './ui/Card'

const STATUS_TONE: Record<Order['status'], BadgeTone> = {
  shipped: 'info',
  processing: 'warning',
  delivered: 'success',
  refunded: 'neutral',
}

/**
 * Order card — the first generative-UI block (Phase 3). When the
 * agent handles an order-related turn it renders this card inline in
 * the conversation: the order summary, its status, and a Refund
 * action. The Refund button never executes anything itself — it asks
 * the chat for a human approval, and the refund only happens after
 * that approval. A refunded order shows a disabled "Refunded" state;
 * after a partial refund the card shows what has been refunded so
 * far and offers the remaining balance.
 */
export interface OrderCardProps {
  order: Order
  onRefund?: (order: Order) => void
  /** Disable the action while the conversation is paused or handed off. */
  refundDisabled?: boolean
}

export default function OrderCard({ order, onRefund, refundDisabled = false }: OrderCardProps) {
  const refunded = order.status === 'refunded'
  const partial = refunded ? 0 : refundedCents(order)
  const remaining = remainingRefundCents(order)
  return (
    <Card title={`Order ${order.id}`}>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">Item</dt>
          <dd className="text-text-soft">{order.item}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">Amount</dt>
          <dd className="text-text-soft">{formatAmount(order.amountCents)}</dd>
        </div>
        {partial > 0 && (
          <div className="flex justify-between gap-4">
            <dt className="font-semibold">Refunded so far</dt>
            <dd className="text-text-soft">{formatAmount(partial)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">Status</dt>
          <dd>
            <Badge tone={STATUS_TONE[order.status]}>{order.status}</Badge>
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">Tracking</dt>
          <dd className="font-mono text-[13px] text-text-soft">{order.tracking}</dd>
        </div>
      </dl>
      {onRefund && (
        <div className="mt-3">
          <Button
            variant="danger"
            size="sm"
            disabled={refunded || refundDisabled}
            onClick={() => onRefund(order)}
          >
            {refunded ? 'Refunded' : `Refund ${formatAmount(remaining)}`}
          </Button>
          {!refunded && (
            <p className="mt-2 text-xs text-text-faint">A refund needs a human approval before it is issued.</p>
          )}
        </div>
      )}
    </Card>
  )
}
