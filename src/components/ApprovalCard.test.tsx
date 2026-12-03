import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ApprovalCard from './ApprovalCard'
import type { PendingAction } from '../agent/types'

const REFUND_ACTION: PendingAction = {
  id: 'act-1',
  kind: 'refund',
  orderId: 'ORD-1042',
  amountCents: 12900,
  summary: 'Refund $129.00 for order ORD-1042 (Aurora Headphones) to the original payment method.',
  status: 'pending',
  createdAt: '2026-12-03T00:00:00Z',
}

const CANCEL_ACTION: PendingAction = {
  id: 'act-2',
  kind: 'cancel-subscription',
  customerId: 'CUS-101',
  summary: "Cancel Maya Chen's Growth plan subscription.",
  status: 'pending',
  createdAt: '2026-12-03T00:00:00Z',
}

describe('ApprovalCard', () => {
  it('shows the action summary and approves it', async () => {
    const onApprove = vi.fn()
    render(<ApprovalCard action={REFUND_ACTION} onApprove={onApprove} onReject={vi.fn()} />)
    expect(screen.getByText('Approval required')).toBeInTheDocument()
    expect(screen.getByText(/Refund \$129\.00 for order ORD-1042/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).toHaveBeenCalledTimes(1)
    expect(onApprove).toHaveBeenCalledWith(REFUND_ACTION)
  })

  it('rejects the action', async () => {
    const onReject = vi.fn()
    render(<ApprovalCard action={REFUND_ACTION} onApprove={vi.fn()} onReject={onReject} />)
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(onReject).toHaveBeenCalledTimes(1)
    expect(onReject).toHaveBeenCalledWith(REFUND_ACTION)
  })

  it('edits a refund to a partial amount before approving', async () => {
    const onApprove = vi.fn()
    render(<ApprovalCard action={REFUND_ACTION} onApprove={onApprove} onReject={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    const input = screen.getByLabelText('Refund amount (USD)')
    await userEvent.clear(input)
    await userEvent.type(input, '50.00')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).toHaveBeenCalledTimes(1)
    expect(onApprove.mock.calls[0][0].amountCents).toBe(5000)
  })

  it('refuses an amount above the order amount', async () => {
    const onApprove = vi.fn()
    render(<ApprovalCard action={REFUND_ACTION} onApprove={onApprove} onReject={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    const input = screen.getByLabelText('Refund amount (USD)')
    await userEvent.clear(input)
    await userEvent.type(input, '200.00')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).not.toHaveBeenCalled()
    expect(screen.getByText(/cannot be more than \$129\.00/)).toBeInTheDocument()
  })

  it('refuses a zero amount', async () => {
    const onApprove = vi.fn()
    render(<ApprovalCard action={REFUND_ACTION} onApprove={onApprove} onReject={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    const input = screen.getByLabelText('Refund amount (USD)')
    await userEvent.clear(input)
    await userEvent.type(input, '0')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).not.toHaveBeenCalled()
    expect(screen.getByText(/greater than \$0\.00/)).toBeInTheDocument()
  })

  it('has no amount editing for a cancellation', () => {
    render(<ApprovalCard action={CANCEL_ACTION} onApprove={vi.fn()} onReject={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Edit amount' })).toBeNull()
  })
})
