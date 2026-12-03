import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OrderCard from './OrderCard'
import type { Order } from '../agent/types'

const ORDER: Order = {
  id: 'ORD-1042',
  customerId: 'CUS-101',
  item: 'Aurora Headphones',
  amountCents: 12900,
  status: 'shipped',
  tracking: 'TRK-884120',
}

describe('OrderCard', () => {
  it('renders the order summary, status, and tracking number', () => {
    render(<OrderCard order={ORDER} />)
    expect(screen.getByText('Order ORD-1042')).toBeInTheDocument()
    expect(screen.getByText('Aurora Headphones')).toBeInTheDocument()
    expect(screen.getByText('$129.00')).toBeInTheDocument()
    expect(screen.getByText('shipped')).toBeInTheDocument()
    expect(screen.getByText('TRK-884120')).toBeInTheDocument()
  })

  it('calls onRefund with the order when Refund is clicked', async () => {
    const onRefund = vi.fn()
    render(<OrderCard order={ORDER} onRefund={onRefund} />)
    await userEvent.click(screen.getByRole('button', { name: 'Refund $129.00' }))
    expect(onRefund).toHaveBeenCalledTimes(1)
    expect(onRefund).toHaveBeenCalledWith(ORDER)
  })

  it('disables the Refund button for an already-refunded order', () => {
    render(<OrderCard order={{ ...ORDER, status: 'refunded' }} onRefund={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Refunded' })
    expect(button).toBeDisabled()
  })

  it('disables the Refund button while the conversation is paused', () => {
    render(<OrderCard order={ORDER} onRefund={vi.fn()} refundDisabled />)
    expect(screen.getByRole('button', { name: 'Refund $129.00' })).toBeDisabled()
  })

  it('renders no action button without onRefund', () => {
    render(<OrderCard order={ORDER} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
