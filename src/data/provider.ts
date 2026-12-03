/**
 * Typed data-provider interface — the same shape for every entity in
 * the workspace (conversations, customers, orders, articles,
 * playbooks). A provider is a small typed CRUD store; the demo ships
 * an in-memory implementation backed by the seed data, and a remote
 * provider can replace it later without changing callers.
 */

export interface DataProvider<T extends { id: string }> {
  list(): T[]
  getOne(id: string): T | undefined
  create(item: Omit<T, 'id'> & { id?: string }): T
  update(id: string, patch: Partial<Omit<T, 'id'>>): T | undefined
  delete(id: string): boolean
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * In-memory provider. Every read returns a copy, so callers cannot
 * mutate the store by accident; every write stores a copy, so later
 * caller edits cannot leak in either.
 */
export class InMemoryProvider<T extends { id: string }> implements DataProvider<T> {
  private items: T[]
  private nextId: number
  private idPrefix: string

  constructor(seed: T[], idPrefix = 'id') {
    this.items = seed.map((item) => clone(item))
    this.nextId = seed.length + 1
    this.idPrefix = idPrefix
  }

  list(): T[] {
    return this.items.map((item) => clone(item))
  }

  getOne(id: string): T | undefined {
    const found = this.items.find((item) => item.id === id)
    return found ? clone(found) : undefined
  }

  create(item: Omit<T, 'id'> & { id?: string }): T {
    const created = { ...clone(item), id: item.id ?? `${this.idPrefix}-${this.nextId}` } as T
    this.nextId += 1
    this.items.push(clone(created))
    return clone(created)
  }

  update(id: string, patch: Partial<Omit<T, 'id'>>): T | undefined {
    const index = this.items.findIndex((item) => item.id === id)
    if (index === -1) return undefined
    this.items[index] = clone({ ...this.items[index], ...patch })
    return clone(this.items[index])
  }

  delete(id: string): boolean {
    const before = this.items.length
    this.items = this.items.filter((item) => item.id !== id)
    return this.items.length < before
  }
}
