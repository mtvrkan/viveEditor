import type { NodeType } from 'prosemirror-model'
import * as Y from 'yjs'
import { refuse } from './refusal.js'
import { type Struct, search } from './struct-order.js'
import type { UpdateChecker } from './update-check.js'

export type Place =
  | { kind: 'root'; depth: number }
  | { kind: 'element'; node: NodeType; depth: number; owner: Y.Item }
  | { kind: 'text'; node: NodeType; depth: number; owner: Y.Item }

export interface Spot {
  place: Place
  sub: string | null
}

const FRAGMENT = 'default'
const ROOT: Place = { kind: 'root', depth: 0 }

export class StructPlaces {
  readonly byClient: Map<number, Struct[]> = new Map()
  private readonly spots = new Map<Struct, Spot | null>()
  private readonly places = new Map<Y.AbstractType<unknown>, Place | null>()
  private readonly visiting = new Set<Struct>()
  private nesting = 0
  private readonly fragment: Y.XmlFragment

  constructor(
    private readonly checker: UpdateChecker,
    private readonly doc: Y.Doc,
  ) {
    this.fragment = doc.getXmlFragment(FRAGMENT)
  }

  add(struct: Struct): void {
    const list = this.byClient.get(struct.id.client)
    if (list) list.push(struct)
    else this.byClient.set(struct.id.client, [struct])
  }

  stateOf(client: number): number {
    return Y.getState(this.doc.store, client)
  }

  lookup(id: Y.ID, from: Y.Item): Struct {
    if (id.client === from.id.client && id.clock >= from.id.clock) refuse('order')
    if (id.clock < this.stateOf(id.client)) return Y.getItem(this.doc.store, id) as Struct
    return search(this.byClient.get(id.client), id.clock) ?? refuse('missing')
  }

  spotOf(struct: Struct): Spot | null {
    const chain: Y.Item[] = []
    let current: Struct = struct
    let spot: Spot | null = null
    for (;;) {
      if (!(current instanceof Y.Item)) break
      if (this.spots.has(current)) {
        spot = this.spots.get(current) ?? null
        break
      }
      if (this.visiting.has(current)) refuse('cycle')
      this.visiting.add(current)
      chain.push(current)
      const step = this.resolve(current)
      if (step instanceof Y.Item || step instanceof Y.GC || step instanceof Y.Skip) {
        current = step
        continue
      }
      spot = step
      break
    }
    for (const item of chain) {
      this.visiting.delete(item)
      this.spots.set(item, spot)
    }
    return spot
  }

  private resolve(item: Y.Item): Spot | Struct | null {
    const parent: unknown = item.parent
    if (parent instanceof Y.AbstractType) {
      const place = this.placeOf(parent)
      return place && { place, sub: item.parentSub }
    }
    const left = item.origin ? this.lookup(item.origin, item) : null
    const right = item.rightOrigin ? this.lookup(item.rightOrigin, item) : null
    if (left instanceof Y.GC || right instanceof Y.GC) return null
    if (typeof parent === 'string') {
      if (parent !== FRAGMENT) refuse('root')
      return { place: ROOT, sub: item.parentSub }
    }
    if (parent instanceof Y.ID) {
      const place = this.containerOf(this.lookup(parent, item))
      return place && { place, sub: item.parentSub }
    }
    if (parent !== null) return refuse('parent')
    return left ?? right ?? refuse('origin')
  }

  private containerOf(struct: Struct): Place | null {
    if (struct instanceof Y.GC) return null
    if (!(struct instanceof Y.Item)) return refuse('parent')
    const { content } = struct
    if (content instanceof Y.ContentDeleted) return null
    if (!(content instanceof Y.ContentType)) return refuse('parent')
    if (this.nesting > this.checker.limits.depth) refuse('depth')
    this.nesting += 1
    try {
      const spot = this.spotOf(struct)
      if (!spot) return null
      if (spot.sub !== null) return refuse('parent')
      return this.inside(spot.place, content.type, struct)
    } finally {
      this.nesting -= 1
    }
  }

  private placeOf(type: Y.AbstractType<unknown>): Place | null {
    if (type === this.fragment) return ROOT
    if (this.places.has(type)) return this.places.get(type) ?? null
    const own = type._item
    const place = own ? this.containerOf(own) : refuse('root')
    this.places.set(type, place)
    return place
  }

  private inside(place: Place, type: Y.AbstractType<unknown>, owner: Y.Item): Place {
    const depth = place.depth + 1
    if (type instanceof Y.XmlText) {
      if (place.kind !== 'element') return refuse('text')
      return { kind: 'text', node: place.node, depth, owner }
    }
    if (!(type instanceof Y.XmlElement) || place.kind === 'text') return refuse('type')
    return { kind: 'element', node: this.checker.nodeNamed(type.nodeName), depth, owner }
  }
}
