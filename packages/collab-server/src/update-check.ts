import type { ContentMatch, MarkType, NodeType, Schema } from 'prosemirror-model'
import * as Y from 'yjs'
import { countStructs } from './struct-count.js'

export interface UpdateLimits {
  updateStructs: number
  deleteRanges: number
  stringLength: number
  depth: number
  clockSkew: number
}

export interface UpdateWriter {
  readonly id: string
  readonly name: string
  heldBy(client: number): string | null | undefined
}

interface AttributeRule {
  readonly hasDefault: boolean
  readonly default: unknown
  readonly validate?: ((value: unknown) => void) | undefined
}

type Rules = Readonly<Record<string, AttributeRule>>

type Struct = Y.Item | Y.GC | Y.Skip

type Content = Y.Item['content']

const rulesOf = (type: NodeType | MarkType): Rules => (type as unknown as { attrs: Rules }).attrs

type Place =
  | { kind: 'root'; depth: number }
  | { kind: 'element'; node: NodeType; depth: number; owner: Y.Item }
  | { kind: 'text'; node: NodeType; depth: number; owner: Y.Item }

interface Spot {
  place: Place
  sub: string | null
}

interface Range {
  clock: number
  len: number
}

interface Removed {
  marks: Map<string, string>
  blocks: Map<string, string>
}

interface Active {
  value: Record<string, unknown>
  inherited: boolean
}

type Formats = ReadonlyMap<string, Active>

const NO_FORMATS: Formats = new Map()

class Refused extends Error {}

export type UpdateVerdict =
  | { ok: true; structs: number; clients: readonly number[] }
  | { ok: false; tooLarge: boolean }

const SIZE_REASONS: ReadonlySet<string> = new Set(['structs', 'delete-ranges', 'string'])

function refuse(reason: string): never {
  throw new Refused(reason)
}

const FRAGMENT = 'default'
const PLAIN_DEPTH = 8
const MARK_SUFFIX = /--[a-zA-Z0-9+/=]{8}$/
const ROOT: Place = { kind: 'root', depth: 0 }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function isPlain(value: unknown, depth = 0): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || depth >= PLAIN_DEPTH) return false
  if (Array.isArray(value)) {
    return (
      Object.getPrototypeOf(value) === Array.prototype &&
      value.every((item) => isPlain(item, depth + 1))
    )
  }
  return (
    Object.getPrototypeOf(value) === Object.prototype &&
    !Object.hasOwn(value, '__proto__') &&
    Object.values(value).every((item) => isPlain(item, depth + 1))
  )
}

const isAuthored = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && Object.hasOwn(value, 'author')

const canonical = (value: Record<string, unknown>): string =>
  JSON.stringify(
    Object.keys(value)
      .sort()
      .map((key) => [key, value[key]]),
  )

export const markName = (key: string): string => key.replace(MARK_SUFFIX, '')

function passes(rule: AttributeRule, value: unknown): boolean {
  try {
    rule.validate?.(value)
    return true
  } catch {
    return false
  }
}

function search(list: readonly Struct[] | undefined, clock: number): Struct | null {
  if (!list) return null
  let low = 0
  let high = list.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const struct = list[middle] as Struct
    if (clock < struct.id.clock) high = middle - 1
    else if (clock >= struct.id.clock + struct.length) low = middle + 1
    else return struct
  }
  return null
}

function deletedPart(ranges: readonly Range[] | undefined, clock: number, text: string): string {
  if (!ranges) return ''
  let part = ''
  for (const range of ranges) {
    const from = Math.max(clock, range.clock)
    const to = Math.min(clock + text.length, range.clock + range.len)
    if (from < to) part += text.slice(from - clock, to - clock)
  }
  return part
}

function firstAt(list: readonly Struct[], clock: number): number {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    const struct = list[middle] as Struct
    if (struct.id.clock + struct.length <= clock) low = middle + 1
    else high = middle
  }
  return low
}

export class UpdateChecker {
  private readonly children = new Map<NodeType, Set<NodeType>>()

  constructor(
    readonly schema: Schema,
    readonly limits: UpdateLimits,
  ) {}

  check(doc: Y.Doc, update: Uint8Array, writer: UpdateWriter | null): UpdateVerdict {
    const inspection = new Inspection(this, doc, writer)
    try {
      return { ok: true, ...inspection.run(update) }
    } catch (error) {
      if (error instanceof Refused) {
        return { ok: false, tooLarge: SIZE_REASONS.has(error.message) }
      }
      throw error
    }
  }

  childrenOf(node: NodeType): Set<NodeType> {
    const cached = this.children.get(node)
    if (cached) return cached
    const found = new Set<NodeType>()
    const seen = new Set<ContentMatch>()
    const queue: ContentMatch[] = [node.contentMatch]
    for (let match = queue.pop(); match; match = queue.pop()) {
      if (seen.has(match)) continue
      seen.add(match)
      for (let index = 0; index < match.edgeCount; index++) {
        const edge = match.edge(index)
        found.add(edge.type)
        queue.push(edge.next)
      }
    }
    this.children.set(node, found)
    return found
  }

  nodeNamed(name: string): NodeType {
    const node = Object.hasOwn(this.schema.nodes, name) ? this.schema.nodes[name] : undefined
    if (!node || node.isText || node === this.schema.topNodeType) return refuse('node')
    return node
  }
}

class Inspection {
  private readonly byClient = new Map<number, Struct[]>()
  private readonly spots = new Map<Struct, Spot | null>()
  private readonly places = new Map<Y.AbstractType<unknown>, Place | null>()
  private readonly visiting = new Set<Struct>()
  private nesting = 0
  private readonly elements: { item: Y.Item; node: NodeType }[] = []
  private readonly contents = new Map<Y.Item, Y.Item[]>()
  private readonly keys = new Map<Struct, Set<string>>()
  private readonly texts = new Map<Y.Item, Y.Item[]>()
  private readonly foreignMarks = new Set<string>()
  private readonly foreignBlocks: { owner: Struct; value: string }[] = []
  private readonly parents = new Map<Y.Item, Y.Item>()
  private readonly replaced = new Set<Struct>()
  private readonly formats = new Map<Y.Item, Formats>()
  private readonly anchors = new Map<Y.Item, Struct | null>()
  private readonly placedBefore = new Map<Struct, Y.Item[]>()
  private readonly restores = new Set<Y.Item>()
  private readonly inheritedText = new Map<string, string>()
  private deletes: ReturnType<typeof Y.decodeUpdate>['ds'] | null = null
  private readonly fragment: Y.XmlFragment

  constructor(
    private readonly checker: UpdateChecker,
    private readonly doc: Y.Doc,
    private readonly writer: UpdateWriter | null,
  ) {
    this.fragment = doc.getXmlFragment(FRAGMENT)
  }

  run(update: Uint8Array): { structs: number; clients: number[] } {
    const { limits } = this.checker
    if (this.writer) {
      const counted = countStructs(update, limits.updateStructs)
      if (counted !== null && counted > limits.updateStructs) refuse('structs')
    }
    let decoded: ReturnType<typeof Y.decodeUpdate> | undefined
    try {
      decoded = Y.decodeUpdate(update)
    } catch {
      refuse('malformed')
    }
    const { structs, ds } = decoded as ReturnType<typeof Y.decodeUpdate>
    this.deletes = ds
    if (this.writer && structs.length > limits.updateStructs) refuse('structs')
    for (const struct of structs) {
      const list = this.byClient.get(struct.id.client)
      if (list) list.push(struct)
      else this.byClient.set(struct.id.client, [struct])
    }
    const ends = new Map<number, number>()
    const clients: number[] = []
    for (const [client, list] of this.byClient) {
      const stored = this.stateOf(client)
      let end = stored
      for (const struct of list) {
        if (struct instanceof Y.Skip || struct.id.clock > end) refuse('gap')
        end = Math.max(end, struct.id.clock + struct.length)
      }
      ends.set(client, end)
      if (end > stored) clients.push(client)
      if (end > stored && this.writer) {
        const held = this.writer.heldBy(client)
        if (held !== undefined && held !== this.writer.id) refuse('client')
      }
    }
    let ranges = 0
    for (const [client, items] of ds.clients) {
      ranges += items.length
      if (this.writer && ranges > limits.deleteRanges) refuse('delete-ranges')
      const end = ends.get(client) ?? this.stateOf(client)
      for (const item of items) if (item.clock + item.len > end) refuse('deletes')
    }
    for (const struct of structs) {
      if (!(struct instanceof Y.Item)) continue
      if (struct.id.clock + struct.length > this.stateOf(struct.id.client)) this.item(struct)
    }
    for (const { item, node } of this.elements) {
      const keys = this.keys.get(item)
      for (const [key, rule] of Object.entries(rulesOf(node))) {
        if (!rule.hasDefault && !keys?.has(key)) refuse('attribute')
      }
      if (!this.isGone(item)) this.checkContent(item, node)
    }
    this.inherit()
    const removed = this.removed(ds.clients)
    if (this.foreignMarks.size > 0 || this.foreignBlocks.length > 0) this.moved(removed)
    return { structs: structs.length, clients }
  }

  private checkContent(element: Y.Item, node: NodeType): void {
    const { schema } = this.checker
    let match: ContentMatch | null = node.contentMatch
    for (const child of ordered(this.contents.get(element) ?? [])) {
      if (this.isGone(child)) continue
      const { type } = child.content as Y.ContentType
      const kind =
        type instanceof Y.XmlText
          ? this.hasText(child)
            ? schema.nodes.text
            : null
          : this.checker.nodeNamed((type as Y.XmlElement).nodeName)
      if (!kind) continue
      match = match.matchType(kind)
      if (!match) refuse('content')
    }
    if (!match.validEnd) refuse('content')
  }

  private hasText(text: Y.Item): boolean {
    return (this.texts.get(text) ?? []).some(
      (item) => item.content instanceof Y.ContentString && !this.isGone(item),
    )
  }

  private isNew(item: Y.Item): boolean {
    return item.id.clock >= this.stateOf(item.id.client)
  }

  private isGone(item: Y.Item): boolean {
    return item.deleted || (this.deletes !== null && Y.isDeleted(this.deletes, item.id))
  }

  private leftOf(item: Y.Item): Struct | null {
    if (!this.isNew(item)) return item.left
    const before = this.placedBefore.get(item)
    if (before) {
      const origins = new Set(
        before.map((other) => other.origin && this.lookup(other.origin, other)),
      )
      const last = before.find((other) => !origins.has(other))
      if (last) return last
    }
    return item.origin ? this.lookup(item.origin, item) : null
  }

  private walk(start: Struct | null, stop: (item: Y.Item) => boolean): Y.Item[] {
    const chain: Y.Item[] = []
    const seen = new Set<Y.Item>()
    for (let current = start; current instanceof Y.Item && !stop(current); ) {
      if (seen.has(current)) refuse('cycle')
      seen.add(current)
      chain.push(current)
      current = this.leftOf(current)
    }
    return chain
  }

  private anchorOf(item: Y.Item): Struct | null {
    const chain = this.walk(item, (current) => !this.isNew(current) || this.anchors.has(current))
    const end = chain.length > 0 ? this.leftOf(chain[chain.length - 1] as Y.Item) : item
    const anchor = end instanceof Y.Item && this.isNew(end) ? (this.anchors.get(end) ?? null) : end
    for (const link of chain) this.anchors.set(link, anchor)
    return anchor
  }

  private formatsAfter(start: Struct | null): Formats {
    const chain = this.walk(start, (current) => this.formats.has(current))
    const end = chain.length > 0 ? this.leftOf(chain[chain.length - 1] as Y.Item) : start
    let formats = end instanceof Y.Item ? (this.formats.get(end) ?? NO_FORMATS) : NO_FORMATS
    for (let index = chain.length - 1; index >= 0; index--) {
      const item = chain[index] as Y.Item
      formats = this.applyFormat(formats, item)
      this.formats.set(item, formats)
    }
    return formats
  }

  private applyFormat(formats: Formats, item: Y.Item): Formats {
    const { content } = item
    if (!(content instanceof Y.ContentFormat) || this.isGone(item)) return formats
    const next = new Map(formats)
    const value: unknown = content.value
    if (!isAuthored(value)) {
      next.delete(content.key)
      return next
    }
    next.set(content.key, {
      value,
      inherited: !this.isNew(item) || this.restores.has(item),
    })
    return next
  }

  private inherit(): void {
    for (const [owner, items] of this.texts) {
      if (this.isNew(owner)) continue
      for (const item of items) {
        if (!item.rightOrigin) continue
        const right = this.lookup(item.rightOrigin, item)
        const list = this.placedBefore.get(right)
        if (list) list.push(item)
        else this.placedBefore.set(right, [item])
      }
    }
    for (const [owner, items] of this.texts) {
      if (this.isNew(owner)) continue
      for (const item of items) {
        const { content } = item
        if (!(content instanceof Y.ContentFormat) || !isAuthored(content.value)) continue
        const before = this.formatsAfter(this.anchorOf(item)).get(content.key)
        if (before && canonical(before.value) === canonical(content.value)) this.restores.add(item)
      }
    }
    for (const [owner, items] of this.texts) {
      for (const item of items) {
        const { content } = item
        if (
          content instanceof Y.ContentFormat &&
          !this.restores.has(item) &&
          this.isForeign(content.value)
        ) {
          this.foreignMarks.add(canonical(content.value))
        }
        if (this.isNew(owner) || !(content instanceof Y.ContentString) || this.isGone(item)) {
          continue
        }
        for (const { value, inherited } of this.formatsAfter(this.leftOf(item)).values()) {
          if (!inherited || !this.isForeign(value)) continue
          const key = canonical(value)
          this.foreignMarks.add(key)
          this.inheritedText.set(key, (this.inheritedText.get(key) ?? '') + content.str)
        }
      }
    }
  }

  private moved(removed: Removed): void {
    for (const { owner, value } of this.foreignBlocks) {
      let text = ''
      for (const [item, parent] of this.parents) {
        if (parent !== owner) continue
        for (const { content } of this.texts.get(item) ?? []) {
          if (content instanceof Y.ContentString) text += content.str
        }
      }
      if (text !== (removed.blocks.get(value) ?? '')) refuse('author')
    }
    const inserted = new Map(this.inheritedText)
    for (const items of this.texts.values()) {
      for (let index = 0; index < items.length; index++) {
        const opening = items[index] as Y.Item
        const { content } = opening
        if (this.restores.has(opening)) continue
        if (!(content instanceof Y.ContentFormat) || !isAuthored(content.value)) continue
        const value = canonical(content.value)
        if (!this.foreignMarks.has(value)) continue
        inserted.set(value, (inserted.get(value) ?? '') + this.enclosed(items, index, content.key))
      }
    }
    for (const value of this.foreignMarks) {
      const text = inserted.get(value) ?? ''
      if (text === '' || text !== removed.marks.get(value)) refuse('author')
    }
  }

  private enclosed(items: readonly Y.Item[], index: number, key: string): string {
    const opening = items[index] as Y.Item
    let previous = opening
    let text = ''
    for (let next = index + 1; next < items.length; next++) {
      const item = items[next] as Y.Item
      const last = Y.createID(previous.id.client, previous.id.clock + previous.length - 1)
      if (
        !Y.compareIDs(item.origin, last) ||
        !Y.compareIDs(item.rightOrigin, opening.rightOrigin)
      ) {
        return refuse('author')
      }
      const { content } = item
      if (content instanceof Y.ContentFormat && content.key === key) return text
      if (content instanceof Y.ContentString) text += content.str
      else if (!(content instanceof Y.ContentFormat)) refuse('author')
      previous = item
    }
    return refuse('author')
  }

  private removed(clients: Map<number, Range[]>): Removed {
    const marks = new Map<string, string>()
    const blocks = new Map<string, string>()
    const texts = new Set<Y.XmlText>()
    const sorted = new Map<number, Range[]>()
    const needed = this.foreignMarks.size > 0 || this.foreignBlocks.length > 0
    for (const [client, items] of clients) {
      const ranges = [...items].sort((first, second) => first.clock - second.clock)
      sorted.set(client, ranges)
      const list = this.doc.store.clients.get(client) as Struct[] | undefined
      if (!list) continue
      for (const range of ranges) {
        for (let index = firstAt(list, range.clock); index < list.length; index++) {
          const struct = list[index] as Struct
          if (struct.id.clock >= range.clock + range.len) break
          if (!(struct instanceof Y.Item) || struct.deleted) continue
          this.keepRequired(struct)
          if (needed && struct.parent instanceof Y.XmlText) texts.add(struct.parent)
        }
      }
    }
    for (const text of texts) {
      const element = text._item?.parent
      const owners =
        element instanceof Y.XmlElement
          ? Object.values(element.getAttributes()).filter(isAuthored).map(canonical)
          : []
      const active = new Map<string, string>()
      for (let node = text._start; node; node = node.right) {
        if (node.deleted) continue
        const { content } = node
        if (content instanceof Y.ContentFormat) {
          const value: unknown = content.value
          if (isAuthored(value)) active.set(content.key, canonical(value))
          else active.delete(content.key)
          continue
        }
        if (!(content instanceof Y.ContentString)) continue
        const part = deletedPart(sorted.get(node.id.client), node.id.clock, content.str)
        if (part === '') continue
        for (const key of active.values()) marks.set(key, (marks.get(key) ?? '') + part)
        for (const key of owners) blocks.set(key, (blocks.get(key) ?? '') + part)
      }
    }
    return { marks, blocks }
  }

  private keepRequired(item: Y.Item): void {
    const { parent, parentSub } = item
    if (parentSub === null || !(parent instanceof Y.XmlElement) || this.replaced.has(item)) return
    for (let type: unknown = parent; type instanceof Y.AbstractType; type = type._item?.parent) {
      const own = type._item
      if (own && this.deletes && Y.isDeleted(this.deletes, own.id)) return
    }
    const rules = rulesOf(this.checker.nodeNamed(parent.nodeName))
    const rule = Object.hasOwn(rules, parentSub) ? rules[parentSub] : undefined
    if (rule && !rule.hasDefault) refuse('attribute')
  }

  private stateOf(client: number): number {
    return Y.getState(this.doc.store, client)
  }

  private item(item: Y.Item): void {
    const { content } = item
    if (content instanceof Y.ContentDeleted) return
    const spot = this.spotOf(item)
    if (!spot) return
    const { place, sub } = spot
    if (sub !== null) {
      const owner = item.parent instanceof Y.ID ? this.lookup(item.parent, item) : null
      const kept = !(this.deletes && Y.isDeleted(this.deletes, item.id))
      if (item.origin && kept) this.replaced.add(this.lookup(item.origin, item))
      if (owner && kept) {
        const keys = this.keys.get(owner)
        if (keys) keys.add(sub)
        else this.keys.set(owner, new Set([sub]))
      }
      const value = this.attribute(place, sub, content)
      this.checkTime(value)
      if (this.isForeign(value)) {
        const fresh = owner !== null && owner.id.clock >= this.stateOf(owner.id.client)
        if (!fresh) refuse('author')
        this.foreignBlocks.push({ owner, value: canonical(value) })
      }
      return
    }
    if (content instanceof Y.ContentType && content.type instanceof Y.XmlText) {
      if (place.kind === 'element') this.parents.set(item, place.owner)
    }
    if (content instanceof Y.ContentType && place.kind === 'element') {
      const list = this.contents.get(place.owner)
      if (list) list.push(item)
      else this.contents.set(place.owner, [item])
    }
    if (place.kind === 'text') {
      this.inline(place.node, content)
      const list = this.texts.get(place.owner)
      if (list) list.push(item)
      else this.texts.set(place.owner, [item])
      return
    }
    if (!(content instanceof Y.ContentType)) refuse('content')
    const node = this.child(place, content.type)
    if (node) this.elements.push({ item, node })
  }

  private attribute(place: Place, key: string, content: Content): unknown {
    if (
      place.kind !== 'element' ||
      !(content instanceof Y.ContentAny) ||
      content.arr.length !== 1
    ) {
      refuse('attribute')
    }
    const rules = rulesOf(place.node)
    const rule = Object.hasOwn(rules, key) ? rules[key] : undefined
    const value: unknown = content.arr[0]
    if (!rule || !isPlain(value) || !passes(rule, value)) refuse('attribute')
    return value
  }

  private inline(node: NodeType, content: Content): void {
    if (content instanceof Y.ContentString) {
      if (content.str.length > this.checker.limits.stringLength) refuse('string')
      return
    }
    if (!(content instanceof Y.ContentFormat)) refuse('content')
    const { marks } = this.checker.schema
    const name = markName(content.key)
    const mark = Object.hasOwn(marks, name) ? marks[name] : undefined
    if (!mark || !node.allowsMarkType(mark)) refuse('mark')
    const value: unknown = content.value
    if (value === null) return
    if (!isRecord(value) || !isPlain(value)) refuse('mark')
    const rules = rulesOf(mark)
    if (Object.keys(value).some((key) => !Object.hasOwn(rules, key))) refuse('mark')
    for (const [key, rule] of Object.entries(rules)) {
      const given = Object.hasOwn(value, key)
      if (!given && !rule.hasDefault) refuse('mark')
      if (!passes(rule, given ? value[key] : rule.default)) refuse('mark')
    }
    this.checkTime(value)
  }

  private checkTime(value: unknown): void {
    if (!this.writer || !isAuthored(value) || typeof value.time !== 'string') return
    if (value.author !== this.writer.id) return
    const time = Date.parse(value.time)
    if (Number.isNaN(time) || time > Date.now() + this.checker.limits.clockSkew) refuse('time')
  }

  private child(place: Place, type: Y.AbstractType<unknown>): NodeType | null {
    const { schema, limits } = this.checker
    if (place.depth + 1 > limits.depth) refuse('depth')
    const allowed = this.checker.childrenOf(place.kind === 'root' ? schema.topNodeType : place.node)
    if (type instanceof Y.XmlText) {
      if (!allowed.has(schema.nodes.text as NodeType)) refuse('text')
      return null
    }
    if (!(type instanceof Y.XmlElement)) return refuse('type')
    const node = this.checker.nodeNamed(type.nodeName)
    if (!allowed.has(node)) refuse('node')
    return node
  }

  private isForeign(value: unknown): value is Record<string, unknown> {
    if (!this.writer || !isAuthored(value)) return false
    return value.author !== this.writer.id || value.name !== this.writer.name
  }

  private lookup(id: Y.ID, from: Y.Item): Struct {
    if (id.client === from.id.client && id.clock >= from.id.clock) refuse('order')
    if (id.clock < this.stateOf(id.client)) return Y.getItem(this.doc.store, id) as Struct
    return search(this.byClient.get(id.client), id.clock) ?? refuse('missing')
  }

  private spotOf(struct: Struct): Spot | null {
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

const idKey = (id: Y.ID): string => `${id.client}:${id.clock}`

function ordered(children: readonly Y.Item[]): Y.Item[] {
  const byId = new Map(children.map((child) => [idKey(child.id), child]))
  const next = new Map<Y.Item | null, Y.Item | null>([[null, null]])
  const previous = new Map<Y.Item | null, Y.Item | null>([[null, null]])
  const link = (left: Y.Item | null, child: Y.Item): void => {
    const right = next.get(left) ?? null
    next.set(left, child)
    next.set(child, right)
    previous.set(child, left)
    previous.set(right, child)
  }
  for (const child of children) {
    const left = child.origin ? byId.get(idKey(child.origin)) : undefined
    const right = child.rightOrigin ? byId.get(idKey(child.rightOrigin)) : undefined
    if (left && next.has(left)) link(left, child)
    else if (right && next.has(right)) link(previous.get(right) ?? null, child)
    else if (child.origin === null) link(null, child)
    else link(previous.get(null) ?? null, child)
  }
  const list: Y.Item[] = []
  for (let current = next.get(null) ?? null; current; current = next.get(current) ?? null) {
    list.push(current)
  }
  return list
}

function textJSON(text: Y.XmlText): Record<string, unknown>[] {
  const delta = text.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]
  return delta.flatMap((op) =>
    typeof op.insert === 'string' && op.insert.length > 0
      ? [
          {
            type: 'text',
            text: op.insert,
            marks: Object.entries(op.attributes ?? {}).map(([key, attrs]) => ({
              type: markName(key),
              attrs,
            })),
          },
        ]
      : [],
  )
}

function elementJSON(element: Y.XmlElement): Record<string, unknown> {
  return {
    type: element.nodeName,
    attrs: element.getAttributes(),
    content: childrenJSON(element),
  }
}

function childrenJSON(parent: Y.XmlFragment): Record<string, unknown>[] {
  return parent
    .toArray()
    .flatMap((child) =>
      child instanceof Y.XmlText
        ? textJSON(child)
        : child instanceof Y.XmlElement
          ? [elementJSON(child)]
          : [],
    )
}

export function fragmentFits(schema: Schema, fragment: Y.XmlFragment): boolean {
  if (fragment.length === 0) return true
  try {
    schema.nodeFromJSON({ type: schema.topNodeType.name, content: childrenJSON(fragment) }).check()
    return true
  } catch {
    return false
  }
}
