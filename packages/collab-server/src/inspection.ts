import type { NodeType } from 'prosemirror-model'
import * as Y from 'yjs'
import {
  checkAttribute,
  checkChildren,
  checkInline,
  checkRemovable,
  checkRequired,
  checkTime,
  childNode,
} from './content-rules.js'
import { MovedText, type Piece, type Segment, segmentOf } from './moved-text.js'
import { type Part, Placement } from './placement.js'
import { refuse, WorkBudget } from './refusal.js'
import { countStructs } from './struct-count.js'
import {
  covers,
  deletedPart,
  firstAt,
  idKey,
  ordered,
  type Range,
  type Struct,
} from './struct-order.js'
import { type Place, StructPlaces } from './struct-places.js'
import { canonical, isAuthored, tagOf } from './struct-values.js'
import type { UpdateChecker, UpdateWriter } from './update-check.js'

interface Removed {
  marks: Map<string, Segment[]>
  blocks: Map<string, Segment[]>
  blockSources: Map<string, number>
}

interface Run {
  value: string
  text: string
  last: Part
}

interface Active {
  value: Record<string, unknown>
  inherited: boolean
}

const FRAGMENT = 'default'

const WORK_BUDGET = 50_000_000

const WORK_BASE = 1_000_000

const WORK_PER_STRUCT = 2000

const OPEN_AUTHORS = 256

export class Inspection {
  private readonly structs: StructPlaces
  private readonly elements: { item: Y.Item; node: NodeType }[] = []
  private readonly contents = new Map<Y.Item, Y.Item[]>()
  private readonly keys = new Map<Struct, Set<string>>()
  private readonly texts = new Map<Y.Item, Y.Item[]>()
  private readonly foreignMarks = new Set<string>()
  private readonly foreignBlocks: { owner: Struct; value: string }[] = []
  private readonly textsByOwner = new Map<Struct, Y.Item[]>()
  private readonly sequence = new Map<Y.Item, Y.Item[]>()
  private readonly replaced = new Set<Struct>()
  private readonly cleared: { item: Y.Item; place: Place; sub: string }[] = []
  private readonly anchors = new Map<Part, Y.Item | null>()
  private readonly restores = new Set<Y.Item>()
  private readonly authored = new Set<Y.Item>()
  private readonly sorted = new Map<number, Range[]>()
  private readonly touched = new Set<Y.XmlElement | Y.XmlFragment>()
  private readonly budget = new WorkBudget(WORK_BUDGET)
  private readonly placement: Placement

  constructor(
    private readonly checker: UpdateChecker,
    private readonly doc: Y.Doc,
    private readonly writer: UpdateWriter | null,
  ) {
    this.structs = new StructPlaces(checker, doc)
    this.placement = new Placement(
      (id, from) => this.structs.lookup(id, from),
      (item) => this.isNew(item),
      this.budget,
    )
  }

  run(update: Uint8Array): {
    structs: number
    clients: number[]
    parents: (Y.XmlElement | Y.XmlFragment)[]
  } {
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
    if (this.writer && structs.length > limits.updateStructs) refuse('structs')
    const finished = new Set<number>()
    let section: number | null = null
    for (const struct of structs) {
      const { client } = struct.id
      if (client !== section) {
        if (finished.has(client)) refuse('order')
        if (section !== null) finished.add(section)
        section = client
      }
      this.structs.add(struct)
    }
    const ends = new Map<number, number>()
    const clients: number[] = []
    for (const [client, list] of this.structs.byClient) {
      const stored = this.structs.stateOf(client)
      let end = stored
      for (const struct of list) {
        if (struct instanceof Y.Skip || struct.id.clock !== end) refuse('gap')
        end = struct.id.clock + struct.length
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
      const end = ends.get(client) ?? this.structs.stateOf(client)
      for (const item of items) if (item.clock + item.len > end) refuse('deletes')
      const list = [...items].sort((first, second) => first.clock - second.clock)
      let reached = 0
      for (const range of list) {
        if (range.len === 0 || range.clock < reached) refuse('deletes')
        reached = range.clock + range.len
      }
      this.sorted.set(client, list)
    }
    if (this.writer) this.budget.restrict(WORK_BASE + WORK_PER_STRUCT * (structs.length + ranges))
    for (const struct of structs) {
      if (!(struct instanceof Y.Item)) continue
      if (struct.id.clock + struct.length > this.structs.stateOf(struct.id.client))
        this.item(struct)
    }
    this.keepCleared()
    for (const { item, node } of this.elements) {
      checkRequired(node, this.keys.get(item))
      if (!this.isGone(item)) {
        checkChildren(
          this.checker,
          node,
          ordered(this.contents.get(item) ?? []),
          (child) => this.isGone(child),
          (text) => this.hasText(text),
        )
      }
    }
    for (const [owner, items] of this.sequence) this.placement.place(owner, items)
    for (const [owner, items] of this.texts) {
      if (items.some(isAuthoredFormat)) this.capAuthors(owner)
    }
    this.findRestores()
    this.checkPlacement()
    this.inherit()
    const removed = this.removed(ds.clients)
    for (const owner of this.authored) this.keepAuthors(owner)
    if (this.foreignMarks.size > 0 || this.foreignBlocks.length > 0) this.moved(removed)
    return { structs: structs.length, clients, parents: [...this.touched] }
  }

  private hasText(text: Y.Item): boolean {
    return (this.texts.get(text) ?? []).some(
      (item) => item.content instanceof Y.ContentString && !this.isGone(item),
    )
  }

  private isNew(item: Y.Item): boolean {
    return item.id.clock >= this.structs.stateOf(item.id.client)
  }

  private isGone(item: Y.Item): boolean {
    return item.deleted || covers(this.sorted.get(item.id.client), item.id.clock, 1)
  }

  private isRemoved(part: Part): boolean {
    return (
      part.item.deleted || covers(this.sorted.get(part.item.id.client), part.clock, part.length)
    )
  }

  private anchorOf(item: Y.Item): Y.Item | null {
    const chain: Part[] = []
    let current = this.placement.previous(this.placement.partsOf(item)[0] as Part)
    while (current && this.isNew(current.item) && !this.anchors.has(current)) {
      this.budget.spend(1)
      chain.push(current)
      current = this.placement.previous(current)
    }
    const anchor = !current
      ? null
      : this.isNew(current.item)
        ? (this.anchors.get(current) ?? null)
        : current.item
    for (const link of chain) this.anchors.set(link, anchor)
    return anchor
  }

  private applyFormat(active: Map<string, Active>, item: Y.Item): void {
    const { content } = item
    if (!(content instanceof Y.ContentFormat) || this.isGone(item)) return
    const value: unknown = content.value
    if (!isAuthored(value)) {
      active.delete(content.key)
      return
    }
    active.set(content.key, {
      value,
      inherited: !this.isNew(item) || this.restores.has(item),
    })
    if (active.size > OPEN_AUTHORS) refuse('inspection')
  }

  private capAuthors(owner: Y.Item): void {
    if (!this.writer) return
    const active = new Map<string, Active>()
    for (let part = this.placement.head(owner); part; part = this.placement.next(part)) {
      this.budget.spend(1)
      this.applyFormat(active, part.item)
    }
  }

  private findRestores(): void {
    for (const [owner, items] of this.texts) {
      if (this.isNew(owner)) continue
      const wanted = new Map<Y.Item, Y.Item[]>()
      for (const item of items) {
        const { content } = item
        if (!(content instanceof Y.ContentFormat) || !isAuthored(content.value)) continue
        const anchor = this.anchorOf(item)
        if (anchor) append(wanted, anchor, item)
      }
      const active = new Map<string, Active>()
      const { _start } = (owner.content as Y.ContentType).type as Y.AbstractType<unknown>
      for (let node = _start; node && wanted.size > 0; node = node.right) {
        this.budget.spend(1)
        this.applyFormat(active, node)
        const restoring = wanted.get(node)
        if (!restoring) continue
        wanted.delete(node)
        for (const item of restoring) {
          const { key, value } = item.content as Y.ContentFormat
          const before = active.get(key)
          if (before && isAuthored(value) && canonical(before.value) === canonical(value)) {
            this.restores.add(item)
          }
        }
      }
    }
  }

  private foreignFormat(part: Part): boolean {
    const { content } = part.item
    return (
      content instanceof Y.ContentFormat && !this.isGone(part.item) && this.isForeign(content.value)
    )
  }

  private checkPlacement(): void {
    const { placement } = this
    for (const owner of placement.mixed) {
      for (let node = placement.head(owner); node; node = placement.next(node)) {
        this.budget.spend(1)
        if (this.foreignFormat(node)) refuse('author')
      }
    }
  }

  private inherit(): void {
    for (const [owner, items] of this.texts) {
      let strings = 0
      for (const item of items) {
        const { content } = item
        if (content instanceof Y.ContentFormat && this.isForeign(content.value)) {
          if (!this.restores.has(item)) this.foreignMarks.add(tagOf(content.key, content.value))
          if (!this.isNew(owner)) this.authored.add(owner)
        }
        if (content instanceof Y.ContentString) strings += this.placement.partsOf(item).length
      }
      if (this.isNew(owner)) continue
      const active = new Map<string, Active>()
      let part = this.placement.head(owner)
      for (; part && strings > 0; part = this.placement.next(part)) {
        this.budget.spend(1)
        const { item } = part
        this.applyFormat(active, item)
        if (!this.isNew(item) || !(item.content instanceof Y.ContentString)) continue
        strings--
        if (this.isRemoved(part)) continue
        this.budget.spend(active.size)
        for (const [key, { value, inherited }] of active) {
          if (inherited && this.isForeign(value)) this.foreignMarks.add(tagOf(key, value))
        }
      }
    }
  }

  private keepAuthors(owner: Y.Item): void {
    const before = new Map<string, string>()
    const after = new Map<string, Active>()
    for (let part = this.placement.head(owner); part; part = this.placement.next(part)) {
      this.budget.spend(1)
      const { item } = part
      const { content } = item
      this.applyFormat(after, item)
      if (this.isNew(item)) continue
      if (content instanceof Y.ContentFormat) {
        if (item.deleted) continue
        const value: unknown = content.value
        if (isAuthored(value)) before.set(content.key, canonical(value))
        else before.delete(content.key)
        continue
      }
      if (!(content instanceof Y.ContentString) || this.isRemoved(part)) continue
      this.budget.spend(after.size)
      for (const [key, { value }] of after) {
        if (this.isForeign(value) && before.get(key) !== canonical(value)) refuse('author')
      }
    }
  }

  private textIn(owner: Y.Item): string {
    let text = ''
    for (let part = this.placement.head(owner); part; part = this.placement.next(part)) {
      this.budget.spend(1)
      if (part.item.content instanceof Y.ContentString && !this.isRemoved(part)) {
        text += this.placement.textOf(part)
      }
    }
    return text
  }

  private moved(removed: Removed): void {
    const blocks = new MovedText(removed.blocks, this.budget)
    const seen = new Set<string>()
    for (const { owner, value } of this.foreignBlocks) {
      const key = `${idKey(owner.id)} ${value}`
      if (seen.has(key)) continue
      seen.add(key)
      let empty = true
      for (const item of this.textsByOwner.get(owner) ?? []) {
        const text = this.textIn(item)
        if (text !== '') empty = false
        blocks.match([{ value, text }])
      }
      if (empty) {
        const left = removed.blockSources.get(value) ?? 0
        if (left === 0) refuse('author')
        removed.blockSources.set(value, left - 1)
      }
    }
    if (this.foreignMarks.size === 0) return
    for (const items of this.texts.values()) {
      for (let index = 0; index < items.length; index++) {
        const { content } = items[index] as Y.Item
        if (content instanceof Y.ContentFormat && this.opensForeign(items[index] as Y.Item)) {
          this.enclosed(items, index, content.key)
        }
      }
    }
    const marks = new MovedText(removed.marks, this.budget)
    const moved = new Set<string>()
    for (const [owner, items] of this.texts) {
      const pieces = this.pieces(owner, items)
      for (const { value, text } of pieces) if (text !== '') moved.add(value)
      marks.match(pieces)
    }
    for (const value of this.foreignMarks) if (!moved.has(value)) refuse('author')
  }

  private opensForeign(item: Y.Item): boolean {
    const { content } = item
    return (
      content instanceof Y.ContentFormat &&
      !this.restores.has(item) &&
      this.isForeign(content.value) &&
      this.foreignMarks.has(tagOf(content.key, content.value))
    )
  }

  private pieces(owner: Y.Item, items: readonly Y.Item[]): Piece[] {
    if (this.isNew(owner) && !items.some((item) => this.opensForeign(item))) return []
    const runs: Run[] = []
    const open = new Map<string, Run>()
    const formats = new Map<string, Active>()
    let previous: Part | null = null
    for (let part = this.placement.head(owner); part; part = this.placement.next(part)) {
      this.budget.spend(1)
      const { item } = part
      this.applyFormat(formats, item)
      if (this.isNew(item) && item.content instanceof Y.ContentString && !this.isRemoved(part)) {
        this.budget.spend(formats.size)
        const text = this.placement.textOf(part)
        for (const [name, { value }] of formats) {
          if (!this.isForeign(value)) continue
          const key = tagOf(name, value)
          const run = open.get(key)
          if (run && run.last === previous) {
            run.text += text
            run.last = part
          } else {
            const next = { value: key, text, last: part }
            runs.push(next)
            open.set(key, next)
          }
        }
      }
      previous = part
    }
    return runs
  }

  private enclosed(items: readonly Y.Item[], index: number, key: string): void {
    const opening = items[index] as Y.Item
    let previous = opening
    for (let next = index + 1; next < items.length; next++) {
      const item = items[next] as Y.Item
      const last = Y.createID(previous.id.client, previous.id.clock + previous.length - 1)
      if (
        !Y.compareIDs(item.origin, last) ||
        !Y.compareIDs(item.rightOrigin, opening.rightOrigin)
      ) {
        refuse('author')
      }
      const { content } = item
      if (content instanceof Y.ContentFormat && content.key === key) return
      if (!(content instanceof Y.ContentString) && !(content instanceof Y.ContentFormat)) {
        refuse('author')
      }
      previous = item
    }
    refuse('author')
  }

  private removed(clients: Map<number, Range[]>): Removed {
    const marks = new Map<string, Segment[]>()
    const blocks = new Map<string, Segment[]>()
    const blockSources = new Map<string, number>()
    const texts = new Set<Y.XmlText>()
    const { sorted } = this
    const needed = this.foreignMarks.size > 0 || this.foreignBlocks.length > 0
    for (const [client, items] of clients) {
      const ranges = sorted.get(client) ?? items
      const list = this.doc.store.clients.get(client) as Struct[] | undefined
      if (!list) continue
      for (const range of ranges) {
        for (let index = firstAt(list, range.clock); index < list.length; index++) {
          const struct = list[index] as Struct
          if (struct.id.clock >= range.clock + range.len) break
          if (!(struct instanceof Y.Item) || struct.deleted) continue
          this.keepRequired(struct)
          if (struct.content instanceof Y.ContentFormat && struct.parent instanceof Y.XmlText) {
            const owner = struct.parent._item
            if (owner) this.authored.add(owner)
          }
          if (struct.parentSub === null) {
            this.touch(
              struct.content instanceof Y.ContentType
                ? struct.parent
                : struct.parent instanceof Y.XmlText
                  ? struct.parent._item?.parent
                  : null,
            )
          }
          if (needed && struct.parent instanceof Y.XmlText) texts.add(struct.parent)
          if (needed && struct.parentSub === null && struct.content instanceof Y.ContentType) {
            const { type } = struct.content
            if (type instanceof Y.XmlElement) {
              for (const value of Object.values(type.getAttributes())) {
                if (!isAuthored(value)) continue
                const key = canonical(value)
                blockSources.set(key, (blockSources.get(key) ?? 0) + 1)
              }
            }
          }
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
      const underMarks = new Map<string, string>()
      const underBlock = new Map<string, string>()
      for (let node = text._start; node; node = node.right) {
        if (node.deleted) continue
        const { content } = node
        if (content instanceof Y.ContentFormat) {
          const value: unknown = content.value
          if (isAuthored(value)) active.set(content.key, tagOf(content.key, value))
          else active.delete(content.key)
          continue
        }
        if (!(content instanceof Y.ContentString)) continue
        const part = deletedPart(sorted.get(node.id.client), node.id.clock, content.str)
        if (part === '') continue
        for (const key of active.values()) underMarks.set(key, (underMarks.get(key) ?? '') + part)
        for (const key of owners) underBlock.set(key, (underBlock.get(key) ?? '') + part)
      }
      addSegments(marks, underMarks)
      addSegments(blocks, underBlock)
    }
    return { marks, blocks, blockSources }
  }

  private touchPlace(place: Place): void {
    if (place.kind === 'root') this.touch(this.doc.getXmlFragment(FRAGMENT))
    else if (place.kind === 'element' && !this.isNew(place.owner)) {
      this.touch((place.owner.content as Y.ContentType).type)
    }
  }

  private touch(type: unknown): void {
    if (type instanceof Y.XmlElement || type instanceof Y.XmlFragment) this.touched.add(type)
  }

  private keepRequired(item: Y.Item): void {
    const { parent, parentSub } = item
    if (parentSub === null || !(parent instanceof Y.XmlElement) || this.replaced.has(item)) return
    if (this.dropsWith(parent)) return
    checkRemovable(this.checker, parent.nodeName, parentSub)
  }

  private dropsWith(parent: unknown): boolean {
    for (let type: unknown = parent; type instanceof Y.AbstractType; type = type._item?.parent) {
      const own = type._item
      if (own && covers(this.sorted.get(own.id.client), own.id.clock, 1)) return true
    }
    return false
  }

  private keepCleared(): void {
    for (const { item, place, sub } of this.cleared) {
      if (this.replaced.has(item) || place.kind !== 'element' || this.isGone(place.owner)) continue
      const { type } = place.owner.content as Y.ContentType
      if (!this.isNew(place.owner) && this.dropsWith(type)) continue
      checkRemovable(this.checker, place.node.name, sub)
    }
  }

  private item(item: Y.Item): void {
    const { content } = item
    if (content instanceof Y.ContentDeleted) {
      this.placeDeleted(item)
      return
    }
    const spot = this.structs.spotOf(item)
    if (!spot) return
    const { place, sub } = spot
    if (sub !== null) {
      const owner = item.parent instanceof Y.ID ? this.structs.lookup(item.parent, item) : null
      const kept = !covers(this.sorted.get(item.id.client), item.id.clock, 1)
      if (item.origin) this.replaced.add(this.structs.lookup(item.origin, item))
      if (!kept) this.cleared.push({ item, place, sub })
      if (owner && kept) {
        const keys = this.keys.get(owner)
        if (keys) keys.add(sub)
        else this.keys.set(owner, new Set([sub]))
      }
      const value = checkAttribute(place, sub, content)
      checkTime(this.checker, this.writer, value)
      if (this.isForeign(value)) {
        const fresh = owner !== null && owner.id.clock >= this.structs.stateOf(owner.id.client)
        if (!fresh) refuse('author')
        this.foreignBlocks.push({ owner, value: canonical(value) })
      }
      return
    }
    if (content instanceof Y.ContentType && content.type instanceof Y.XmlText) {
      if (place.kind === 'element') append(this.textsByOwner, place.owner, item)
    }
    if (content instanceof Y.ContentType) this.touchPlace(place)
    else if (place.kind === 'text' && !this.isNew(place.owner)) this.touch(place.owner.parent)
    if (content instanceof Y.ContentType && place.kind === 'element') {
      const list = this.contents.get(place.owner)
      if (list) list.push(item)
      else this.contents.set(place.owner, [item])
    }
    if (place.kind === 'text') {
      checkInline(this.checker, this.writer, place.node, content)
      append(this.texts, place.owner, item)
      append(this.sequence, place.owner, item)
      return
    }
    if (!(content instanceof Y.ContentType)) refuse('content')
    const node = childNode(this.checker, place, content.type)
    if (node) this.elements.push({ item, node })
  }

  private placeDeleted(item: Y.Item): void {
    const spot = this.structs.spotOf(item)
    if (spot && spot.sub === null && spot.place.kind === 'text') {
      append(this.sequence, spot.place.owner, item)
    }
    if (!spot || spot.sub === null) return
    if (item.origin) this.replaced.add(this.structs.lookup(item.origin, item))
    this.cleared.push({ item, place: spot.place, sub: spot.sub })
  }

  private isForeign(value: unknown): value is Record<string, unknown> {
    if (!this.writer || !isAuthored(value)) return false
    return value.author !== this.writer.id || value.name !== this.writer.name
  }
}

function isAuthoredFormat(item: Y.Item): boolean {
  const { content } = item
  return content instanceof Y.ContentFormat && isAuthored(content.value)
}

function addSegments(target: Map<string, Segment[]>, parts: ReadonlyMap<string, string>): void {
  for (const [value, text] of parts) {
    const list = target.get(value)
    if (list) list.push(segmentOf(text))
    else target.set(value, [segmentOf(text)])
  }
}

function append<K, V>(target: Map<K, V[]>, key: K, value: V): void {
  const list = target.get(key)
  if (list) list.push(value)
  else target.set(key, [value])
}
