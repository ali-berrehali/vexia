# Components — Vexia design-system library

All components live in `src/components/ui/`. Each one is keyboard
accessible, carries a visible focus state (3px violet outline, from
`src/index.css`), and keeps text contrast at WCAG 2.2 AA (4.5:1).
Colour is never the only signal: status is always real text.

## Button — `src/components/ui/Button.tsx`

Native `<button>` semantics: Enter/Space activation, platform focus,
inert when disabled.

Props: `variant` (`primary` | `secondary` | `ghost` | `danger`,
default `primary`), `size` (`sm` | `md`, default `md`), plus all
native button props (`type`, `disabled`, `onClick`, `aria-label`, …).

```tsx
import Button from './components/ui/Button'

<Button variant="secondary" onClick={openEdit}>Edit</Button>
<Button type="submit" disabled={saving}>Save new version</Button>
```

Used in: `ChatPanel` (suggestions, Voice, Send), `PlaybooksPage`
(New playbook, Edit, History, Run simulation, form actions), `Modal`
(Close).

## Input — `src/components/ui/Input.tsx`

Labelled text field; `multiline` renders a `<textarea>` instead.
The label is always visible text linked with `htmlFor`/`id`, never
placeholder-only. Errors link with `aria-describedby` and set
`aria-invalid`, and are announced with `role="alert"`.

Props: `label` (required), `hint`, `error`, `multiline`, plus all
native input/textarea props.

```tsx
import Input from './components/ui/Input'

<Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} error={error} />
<Input label="Steps (one per line)" multiline value={steps} onChange={(e) => setSteps(e.target.value)} hint="Each line becomes one numbered step." />
```

Used in: `ChatPanel` (message input), `PlaybooksPage` (playbook form).

## Select — `src/components/ui/Select.tsx`

Labelled native `<select>`: arrows, Enter, and Escape all work from
the platform, with correct screen-reader announcements.

Props: `label` (required), `options: { value, label }[]`, plus all
native select props.

```tsx
import Select from './components/ui/Select'

<Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }]} />
```

Used in: `PlaybooksPage` (status, dry-run playbook/version/message).

## Badge — `src/components/ui/Badge.tsx`

A short status label. Tone only reinforces the words — the status
itself is text, so it reads without colour.

Props: `tone` (`neutral` | `success` | `warning` | `danger` | `info`,
default `neutral`).

```tsx
import Badge from './components/ui/Badge'

<Badge tone="success">Live</Badge>
<Badge tone="warning">SIMULATION — not a live run</Badge>
```

Used in: `ConversationsPage` (outcome), `PlaybooksPage` (status,
simulation label).

## Table — `src/components/ui/Table.tsx`

A semantic `<table>` with `scope="col"` headers and a visually
hidden `<caption>` naming the table. Rows render through
caller-supplied functions, so cells stay typed.

Props: `columns: { key, header, render(row) }[]`, `rows: T[]`
(`T extends { id: string }`), `caption`, `emptyMessage`.

```tsx
import Table from './components/ui/Table'

<Table
  caption="Conversations handled by the agent"
  rows={conversations}
  columns={[
    { key: 'id', header: 'Conversation', render: (row) => <span className="font-mono text-[13px]">{row.id}</span> },
    { key: 'customer', header: 'Customer', render: (row) => row.customer },
  ]}
/>
```

Used in: `ConversationsPage`, `PlaybooksPage` (playbook list).

## Modal — `src/components/ui/Modal.tsx`

An accessible dialog: `role="dialog"` + `aria-modal`, labelled by
its visible title. Escape closes it, focus moves into the dialog on
open and returns to the opener on close, Tab is trapped inside, and
clicking the overlay closes it.

Props: `open`, `title`, `onClose`, `children`.

```tsx
import Modal from './components/ui/Modal'

<Modal open={editing} title="Edit playbook PB-1" onClose={closeForm}>
  <form>…</form>
</Modal>
```

Used in: `PlaybooksPage` (create/edit playbook form).

## Toast — `src/components/ui/Toast.tsx`, `useToast.ts`, `toast-context.ts`

`ToastProvider` wraps the app (`src/App.tsx`) and renders one live
region (`role="status"`, `aria-live="polite"`) that announces
feedback toasts. Toasts dismiss after 4 seconds or with their
Dismiss button. Call `useToast().pushToast(message, tone)` from any
child component. The hook and the context live in their own files so
`Toast.tsx` only exports the provider component (the linter's
only-export-components rule).

```tsx
import { useToast } from './components/ui/useToast'

const { pushToast } = useToast()
pushToast('Playbook saved as version 2.', 'success')
```

Tones: `success` | `info` | `error` (default `info`).
Used in: `PlaybooksPage` (playbook saved, dry-run finished).

## Tabs — `src/components/ui/Tabs.tsx`

`tablist` / `tab` / `tabpanel` with roving tabindex: only the
selected tab is in the tab order. ArrowRight/ArrowLeft move between
tabs, Home/End jump to the first/last. Panels link with
`aria-controls` / `aria-labelledby`.

Props: `tabs: { id, label, panel }[]`, `label` (accessible name for
the tab list).

```tsx
import Tabs from './components/ui/Tabs'

<Tabs label="Playbook views" tabs={[
  { id: 'list', label: 'Playbooks', panel: <PlaybookList /> },
  { id: 'dryrun', label: 'Dry-run simulator', panel: <DryRun /> },
]} />
```

Used in: `PlaybooksPage` (Playbooks / Dry-run simulator).

## Progress — `src/components/ui/Progress.tsx`

A labelled progressbar (`role="progressbar"` with
`aria-valuenow`/`min`/`max`). The numeric value is always shown as
text next to the bar, so the state reads without colour.

Props: `value` (0–100), `label`.

```tsx
import Progress from './components/ui/Progress'

<Progress value={86} label="Resolved by the agent" />
```

Not yet used on a page — ready for Analytics in Phase 4.

## Card — `src/components/ui/Card.tsx`

A bordered surface grouping related content, with an optional
heading that names the group for assistive technology.

Props: `title`, `description`, `children`.

```tsx
import Card from './components/ui/Card'

<Card title="Conversations today">
  <p className="text-2xl font-bold">128</p>
</Card>
```

Used in: `AgentPage` and `AnalyticsPage` (stat cards),
`PlaybooksPage` (version history, dry-run simulator, result).
