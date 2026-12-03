import { useState } from 'react'
import { formatAmount } from '../agent/demo'
import type { PendingAction } from '../agent/types'
import Button from './ui/Button'
import Input from './ui/Input'

/**
 * Approval card (Phase 3). The conversation pauses on this card:
 * a mutating action the agent prepared — a refund, a subscription
 * cancellation — waits here until a human approves, rejects, or
 * edits it. Approving executes the action; rejecting leaves the
 * workspace untouched; editing a refund adjusts the amount (a partial
 * refund, never more than the order amount). The turn resumes only
 * after the decision.
 */
export interface ApprovalCardProps {
  action: PendingAction
  onApprove: (action: PendingAction) => void
  onReject: (action: PendingAction) => void
}

export default function ApprovalCard({ action, onApprove, onReject }: ApprovalCardProps) {
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState(() => ((action.amountCents ?? 0) / 100).toFixed(2))
  const [error, setError] = useState<string | null>(null)

  const isRefund = action.kind === 'refund'
  const maxCents = action.amountCents ?? 0

  function approve() {
    if (!isRefund || !editing) {
      onApprove(action)
      return
    }
    const parsed = Number(amount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter an amount greater than $0.00.')
      return
    }
    const cents = Math.round(parsed * 100)
    if (cents > maxCents) {
      setError(`The refund cannot be more than ${formatAmount(maxCents)}.`)
      return
    }
    setError(null)
    onApprove({ ...action, amountCents: cents })
  }

  return (
    <div
      role="group"
      aria-label="Approval required"
      className="rounded-lg border border-amber/60 bg-amber/10 p-4"
    >
      <p className="text-sm font-bold">Approval required</p>
      <p className="mt-1 text-sm leading-relaxed">{action.summary}</p>
      <p className="mt-1 text-xs text-text-soft">
        The conversation is paused. Nothing happens until you decide — approving executes the action, rejecting leaves
        everything unchanged.
      </p>

      {isRefund && editing && (
        <div className="mt-3 max-w-xs">
          <Input
            id="approval-amount"
            label="Refund amount (USD)"
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            error={error ?? undefined}
            hint={`Full refund: ${formatAmount(maxCents)}.`}
          />
        </div>
      )}
      {error && !editing && (
        <p role="alert" className="mt-2 text-xs font-semibold text-rose">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onClick={approve}>
          Approve
        </Button>
        <Button variant="danger" size="sm" onClick={() => onReject(action)}>
          Reject
        </Button>
        {isRefund && (
          <Button variant="secondary" size="sm" onClick={() => setEditing((value) => !value)}>
            {editing ? 'Cancel edit' : 'Edit amount'}
          </Button>
        )}
      </div>
    </div>
  )
}
