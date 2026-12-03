import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoStore } from './store'
import { describePlaybookChange, savePlaybook } from './playbooks'

describe('InMemoryProvider — CRUD for every entity', () => {
  const store = createDemoStore()
  const cases = [
    { name: 'conversations', provider: store.conversations, seedId: 'CONV-301', seedCount: 3 },
    { name: 'customers', provider: store.customers, seedId: 'CUS-101', seedCount: 3 },
    { name: 'orders', provider: store.orders, seedId: 'ORD-1042', seedCount: 3 },
    { name: 'articles', provider: store.articles, seedId: 'KB-1', seedCount: 3 },
    { name: 'playbooks', provider: store.playbooks, seedId: 'PB-1', seedCount: 3 },
  ] as const

  for (const { name, provider, seedId, seedCount } of cases) {
    describe(name, () => {
      it('lists the seeded records', () => {
        expect(provider.list()).toHaveLength(seedCount)
      })

      it('gets one record by id, and undefined for a missing id', () => {
        expect(provider.getOne(seedId)?.id).toBe(seedId)
        expect(provider.getOne('NOPE-0')).toBeUndefined()
      })

      it('creates, updates, and deletes a record', () => {
        const created = provider.create({ ...(provider.getOne(seedId) as object), id: undefined } as never)
        expect(created.id).toBeTruthy()
        expect(provider.list()).toHaveLength(seedCount + 1)
        const updated = provider.update(created.id, { title: 'Changed' } as never)
        expect(updated).toBeDefined()
        expect(provider.delete(created.id)).toBe(true)
        expect(provider.getOne(created.id)).toBeUndefined()
        expect(provider.list()).toHaveLength(seedCount)
      })

      it('returns undefined/false for update/delete of a missing id', () => {
        expect(provider.update('NOPE-0', {} as never)).toBeUndefined()
        expect(provider.delete('NOPE-0')).toBe(false)
      })

      it('returns copies, so caller edits cannot mutate the store', () => {
        const listed = provider.list()
        const first = listed[0] as unknown as Record<string, unknown>
        first.title = 'Tampered'
        expect(provider.getOne(seedId)).not.toMatchObject({ title: 'Tampered' })
      })
    })
  }
})

describe('InMemoryProvider — isolation', () => {
  it('builds independent stores from the same seed', () => {
    const a = createDemoStore()
    const b = createDemoStore()
    a.orders.delete('ORD-1042')
    expect(a.orders.list()).toHaveLength(2)
    expect(b.orders.list()).toHaveLength(3)
  })
})

describe('savePlaybook — versioning', () => {
  let store: ReturnType<typeof createDemoStore>

  beforeEach(() => {
    store = createDemoStore()
  })

  it('creates a playbook at version 1 with one history entry', () => {
    const created = savePlaybook(store.playbooks, {
      title: 'Handle a late delivery',
      steps: ['Look up the order.', 'Offer a replacement or a refund.'],
      status: 'draft',
    })
    expect(created.version).toBe(1)
    expect(created.versions).toHaveLength(1)
    expect(created.versions[0].changeSummary).toBe('Initial version.')
    expect(store.playbooks.getOne(created.id)?.title).toBe('Handle a late delivery')
  })

  it('creates a new version on every save, keeping the history', () => {
    const created = savePlaybook(
      store.playbooks,
      { title: 'Handle a late delivery', steps: ['Look up the order.'], status: 'draft' },
      undefined,
      '2026-12-03T10:00:00Z',
    )
    const saved = savePlaybook(
      store.playbooks,
      { title: 'Handle a late delivery, updated', steps: ['Look up the order.', 'Apologise and offer a replacement.'], status: 'live' },
      created.id,
      '2026-12-03T11:00:00Z',
    )
    expect(saved.version).toBe(2)
    expect(saved.status).toBe('live')
    expect(saved.versions).toHaveLength(2)
    expect(saved.versions[1].changeSummary).toContain('Title changed')
    expect(saved.versions[1].changeSummary).toContain('Step 2 added')
    expect(saved.versions[0].title).toBe('Handle a late delivery')
  })

  it('throws when saving an unknown playbook id', () => {
    expect(() =>
      savePlaybook(store.playbooks, { title: 'X', steps: ['Y'], status: 'draft' }, 'PB-999'),
    ).toThrow('Playbook PB-999 not found.')
  })
})

describe('describePlaybookChange', () => {
  it('reports no change for identical content', () => {
    const playbook = { title: 'T', steps: ['A', 'B'] }
    expect(describePlaybookChange(playbook, playbook)).toBe('No content change.')
  })

  it('reports removed and changed steps', () => {
    const summary = describePlaybookChange(
      { title: 'T', steps: ['Keep this.', 'Change this.', 'Drop this.'] },
      { title: 'T', steps: ['Keep this.', 'Changed now.'] },
    )
    expect(summary).toContain('Step 2 changed from "Change this." to "Changed now."')
    expect(summary).toContain('Step 3 removed: "Drop this."')
  })
})
