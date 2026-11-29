import * as Y from 'yjs'
import { refuse, type WorkBudget } from './refusal.js'
import type { Struct } from './struct-order.js'

export interface Part {
  readonly item: Y.Item
  readonly clock: number
  length: number
  left: Part | null | undefined
  right: Part | null | undefined
}

export class Placement {
  readonly mixed: Set<Y.Item> = new Set()
  private readonly parts = new Map<Y.Item, Part[]>()
  private readonly heads = new Map<Y.Item, Part | null>()

  constructor(
    private readonly lookup: (id: Y.ID, from: Y.Item) => Struct,
    private readonly isNew: (item: Y.Item) => boolean,
    private readonly budget: WorkBudget,
  ) {}

  place(owner: Y.Item, items: readonly Y.Item[]): void {
    if (new Set(items.map((item) => item.id.client)).size > 1) this.mixed.add(owner)
    let pending = items
    while (pending.length > 0) {
      this.budget.spend(pending.length)
      const waiting: Y.Item[] = []
      for (const item of pending) {
        if (this.ready(item)) this.insert(owner, item)
        else waiting.push(item)
      }
      if (waiting.length === pending.length) refuse('order')
      pending = waiting
    }
  }

  head(owner: Y.Item): Part | null {
    const known = this.heads.get(owner)
    if (known !== undefined) return known
    const start = ((owner.content as Y.ContentType).type as Y.AbstractType<unknown>)._start
    const head = start ? this.first(start) : null
    this.heads.set(owner, head)
    return head
  }

  next(part: Part): Part | null {
    if (part.right !== undefined) return part.right
    const { right } = part.item
    part.right = right ? this.first(right) : null
    return part.right
  }

  previous(part: Part): Part | null {
    if (part.left !== undefined) return part.left
    const { left } = part.item
    part.left = left ? this.last(left) : null
    return part.left
  }

  partsOf(item: Y.Item): Part[] {
    const known = this.parts.get(item)
    if (known) return known
    const created = [
      { item, clock: item.id.clock, length: item.length, left: undefined, right: undefined },
    ]
    this.parts.set(item, created)
    return created
  }

  textOf(part: Part): string {
    const offset = part.clock - part.item.id.clock
    return (part.item.content as Y.ContentString).str.slice(offset, offset + part.length)
  }

  private first(item: Y.Item): Part {
    return this.partsOf(item)[0] as Part
  }

  private last(item: Y.Item): Part {
    const list = this.partsOf(item)
    return list[list.length - 1] as Part
  }

  private ready(item: Y.Item): boolean {
    for (const id of [item.origin, item.rightOrigin]) {
      if (!id) continue
      const struct = this.lookup(id, item)
      if (struct instanceof Y.Item && this.isNew(struct) && !this.parts.has(struct)) return false
    }
    return true
  }

  private insert(owner: Y.Item, item: Y.Item): void {
    const origin = item.origin ? this.endAt(item.origin, item) : null
    const right = item.rightOrigin ? this.startAt(item.rightOrigin, item) : null
    const first = origin ? this.next(origin) : this.head(owner)
    const left = first === right ? origin : this.resolve(item, origin, first, right)
    const next = left ? this.next(left) : this.head(owner)
    const part: Part = { item, clock: item.id.clock, length: item.length, left, right: next }
    if (left) left.right = part
    else this.heads.set(owner, part)
    if (next) next.left = part
    this.parts.set(item, [part])
  }

  private resolve(
    item: Y.Item,
    origin: Part | null,
    first: Part | null,
    right: Part | null,
  ): Part | null {
    let left = origin
    const conflicting = new Set<Part>()
    const beforeOrigin = new Set<Part>()
    for (let other = first; other && other !== right; other = this.next(other)) {
      this.budget.spend(1)
      beforeOrigin.add(other)
      conflicting.add(other)
      const otherOrigin = originOf(other)
      if (Y.compareIDs(item.origin, otherOrigin)) {
        if (other.item.id.client < item.id.client) {
          left = other
          conflicting.clear()
        } else if (Y.compareIDs(item.rightOrigin, other.item.rightOrigin)) break
      } else {
        const source = otherOrigin ? this.containing(otherOrigin, item) : null
        if (!source || !beforeOrigin.has(source)) break
        if (!conflicting.has(source)) {
          left = other
          conflicting.clear()
        }
      }
    }
    return left
  }

  private containing(id: Y.ID, from: Y.Item): Part | null {
    const struct = this.lookup(id, from)
    if (!(struct instanceof Y.Item)) return null
    const list = this.partsOf(struct)
    return list[indexAt(list, id.clock)] as Part
  }

  private endAt(id: Y.ID, from: Y.Item): Part {
    const part = this.partAt(id, from)
    if (part.clock + part.length - 1 > id.clock) this.split(part, id.clock + 1)
    return part
  }

  private startAt(id: Y.ID, from: Y.Item): Part {
    const part = this.partAt(id, from)
    return part.clock < id.clock ? this.split(part, id.clock) : part
  }

  private partAt(id: Y.ID, from: Y.Item): Part {
    const struct = this.lookup(id, from)
    if (!(struct instanceof Y.Item)) return refuse('missing')
    const list = this.partsOf(struct)
    return list[indexAt(list, id.clock)] as Part
  }

  private split(part: Part, at: number): Part {
    this.budget.spend(1)
    const right = this.next(part)
    const piece: Part = {
      item: part.item,
      clock: at,
      length: part.clock + part.length - at,
      left: part,
      right,
    }
    part.length = at - part.clock
    part.right = piece
    if (right) right.left = piece
    const list = this.partsOf(part.item)
    list.splice(indexAt(list, part.clock) + 1, 0, piece)
    return piece
  }
}

function originOf(part: Part): Y.ID | null {
  const { item } = part
  return part.clock === item.id.clock ? item.origin : Y.createID(item.id.client, part.clock - 1)
}

function indexAt(list: readonly Part[], clock: number): number {
  let low = 0
  let high = list.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if ((list[middle] as Part).clock <= clock) low = middle
    else high = middle - 1
  }
  return low
}
