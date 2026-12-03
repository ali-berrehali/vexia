import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Badge from '../ui/Badge'
import Card from '../ui/Card'
import Progress from '../ui/Progress'
import Table from '../ui/Table'
import Modal from '../ui/Modal'
import Tabs from '../ui/Tabs'
import { ToastProvider } from '../ui/Toast'
import { useToast } from '../ui/useToast'

describe('Button', () => {
  it('fires onClick when enabled', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Save</Button>)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('is inert when disabled', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('activates with Enter and Space', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Go</Button>)
    const button = screen.getByRole('button', { name: 'Go' })
    button.focus()
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})

describe('Input', () => {
  it('links its label and shows an error as an alert', () => {
    render(<Input label="Title" value="" onChange={() => {}} error="A title is required." />)
    const field = screen.getByLabelText('Title')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('A title is required.')
  })

  it('renders a textarea when multiline', () => {
    render(<Input label="Steps" multiline value="one" onChange={() => {}} />)
    expect(screen.getByLabelText('Steps').tagName).toBe('TEXTAREA')
  })
})

describe('Select', () => {
  it('renders options and reports the chosen value', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Select label="Status" options={[{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }]} onChange={onChange} />,
    )
    await user.selectOptions(screen.getByLabelText('Status'), 'live')
    expect(onChange).toHaveBeenCalled()
  })
})

describe('Badge, Card, Progress', () => {
  it('renders badge text', () => {
    render(<Badge tone="success">Live</Badge>)
    expect(screen.getByText('Live')).toBeInTheDocument()
  })

  it('renders a card with its title and children', () => {
    render(
      <Card title="Conversations today">
        <p>128</p>
      </Card>,
    )
    expect(screen.getByText('Conversations today')).toBeInTheDocument()
    expect(screen.getByText('128')).toBeInTheDocument()
  })

  it('exposes progressbar semantics with the numeric value', () => {
    render(<Progress value={86} label="Resolved by the agent" />)
    const bar = screen.getByRole('progressbar', { name: 'Resolved by the agent' })
    expect(bar).toHaveAttribute('aria-valuenow', '86')
    expect(screen.getByText('86%')).toBeInTheDocument()
  })
})

describe('Table', () => {
  const rows = [
    { id: 'CONV-301', customer: 'Maya Chen' },
    { id: 'CONV-302', customer: 'Jonas Weber' },
  ]
  const columns = [
    { key: 'id', header: 'Conversation', render: (row: (typeof rows)[number]) => row.id },
    { key: 'customer', header: 'Customer', render: (row: (typeof rows)[number]) => row.customer },
  ]

  it('renders headers and rows', () => {
    render(<Table caption="Conversations" rows={rows} columns={columns} />)
    expect(screen.getByRole('columnheader', { name: 'Conversation' })).toBeInTheDocument()
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()
    expect(screen.getByText('Jonas Weber')).toBeInTheDocument()
  })

  it('shows the empty message when there are no rows', () => {
    render(<Table caption="Conversations" rows={[]} columns={columns} emptyMessage="Nothing here yet." />)
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument()
  })
})

describe('Modal', () => {
  it('renders nothing when closed', () => {
    render(
      <Modal open={false} title="Edit playbook" onClose={() => {}}>
        <p>Form</p>
      </Modal>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('focuses the dialog on open and closes on Escape', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Modal open title="Edit playbook" onClose={onClose}>
        <p>Form</p>
      </Modal>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Edit playbook' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes from the Close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Modal open title="Edit playbook" onClose={onClose}>
        <p>Form</p>
      </Modal>,
    )
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('Tabs', () => {
  const tabs = [
    { id: 'one', label: 'First', panel: <p>First panel</p> },
    { id: 'two', label: 'Second', panel: <p>Second panel</p> },
    { id: 'three', label: 'Third', panel: <p>Third panel</p> },
  ]

  it('shows the first panel and moves with ArrowRight', async () => {
    const user = userEvent.setup()
    render(<Tabs label="Views" tabs={tabs} />)
    expect(screen.getByText('First panel')).toBeInTheDocument()
    const firstTab = screen.getByRole('tab', { name: 'First' })
    firstTab.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Second' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Second panel')).toBeInTheDocument()
  })

  it('moves with ArrowLeft, Home, and End', async () => {
    const user = userEvent.setup()
    render(<Tabs label="Views" tabs={tabs} />)
    const firstTab = screen.getByRole('tab', { name: 'First' })
    firstTab.focus()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Third' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Second' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Home}')
    expect(screen.getByRole('tab', { name: 'First' })).toHaveAttribute('aria-selected', 'true')
  })

  it('switches panels on click', async () => {
    const user = userEvent.setup()
    render(<Tabs label="Views" tabs={tabs} />)
    await user.click(screen.getByRole('tab', { name: 'Third' }))
    expect(screen.getByText('Third panel')).toBeInTheDocument()
    expect(screen.queryByText('First panel')).not.toBeInTheDocument()
  })
})

describe('Toast', () => {
  function Harness() {
    const { pushToast } = useToast()
    return <Button onClick={() => pushToast('Playbook saved as version 2.', 'success')}>Save</Button>
  }

  it('appears in the live region after pushToast', async () => {
    const user = userEvent.setup()
    render(
      <ToastProvider>
        <Harness />
      </ToastProvider>,
    )
    expect(screen.queryByText('Playbook saved as version 2.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent('Playbook saved as version 2.')
  })

  it('throws useToast outside a provider', () => {
    function NoProvider() {
      useToast()
      return null
    }
    expect(() => render(<NoProvider />)).toThrow('useToast must be used inside a ToastProvider')
  })
})
