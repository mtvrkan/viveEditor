import type { Node as ProseMirrorNode } from 'prosemirror-model'
import type { EditorState, Transaction } from 'prosemirror-state'
import {
  BREAK_ATTRIBUTE,
  type ChangeTypes,
  joinBefore,
  previousTextblockEnd,
  removeEmptyBlock,
} from './structure.js'
import type { BreakChange, ChangeAttrs } from './validate.js'

export type ChangeKind = 'insert' | 'delete' | 'replace'

export interface TrackedChange {
  id: string
  kind: ChangeKind
  author: string
  name: string
  time: string
  from: number
  to: number
  inserted: string
  deleted: string
}

interface Segment {
  from: number
  to: number
  kind: 'insert' | 'delete'
  attrs: ChangeAttrs
  text: string
}

interface ChangeIndex {
  changes: readonly TrackedChange[]
  segments: ReadonlyMap<string, readonly Segment[]>
}

const MAX_TEXT = 200
const BREAK_TEXT = '\n'
const cache = new WeakMap<ProseMirrorNode, ChangeIndex>()

function clip(text: string): string {
  return text.length <= MAX_TEXT ? text : [...text].slice(0, MAX_TEXT).join('')
}

function collect(doc: ProseMirrorNode, types: ChangeTypes): Map<string, Segment[]> {
  const segments = new Map<string, Segment[]>()
  const add = (segment: Segment): void => {
    const list = segments.get(segment.attrs.id) ?? []
    const last = list.at(-1)
    if (last && last.kind === segment.kind && last.to === segment.from && last.from !== last.to) {
      last.to = segment.to
      last.text += segment.text
    } else {
      list.push(segment)
    }
    segments.set(segment.attrs.id, list)
  }
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const change = node.attrs[BREAK_ATTRIBUTE] as BreakChange | null | undefined
      if (change) add({ from: pos, to: pos, kind: change.kind, attrs: change, text: BREAK_TEXT })
      return true
    }
    if (!node.isInline) return true
    const text = node.isText ? (node.text ?? '') : ''
    for (const [type, kind] of [
      [types.insertion, 'insert'],
      [types.deletion, 'delete'],
    ] as const) {
      const mark = type.isInSet(node.marks)
      if (mark) {
        add({ from: pos, to: pos + node.nodeSize, kind, attrs: mark.attrs as ChangeAttrs, text })
      }
    }
    return false
  })
  return segments
}

export function indexChanges(doc: ProseMirrorNode, types: ChangeTypes): ChangeIndex {
  const cached = cache.get(doc)
  if (cached) return cached
  const segments = collect(doc, types)
  const changes: TrackedChange[] = []
  for (const [id, list] of segments) {
    const first = list[0] as Segment
    const inserted = list.filter((segment) => segment.kind === 'insert')
    const deleted = list.filter((segment) => segment.kind === 'delete')
    changes.push(
      Object.freeze({
        id,
        kind: inserted.length > 0 && deleted.length > 0 ? 'replace' : first.kind,
        author: first.attrs.author,
        name: first.attrs.name,
        time: first.attrs.time,
        from: list.reduce((least, segment) => Math.min(least, segment.from), first.from),
        to: list.reduce((most, segment) => Math.max(most, segment.to), first.to),
        inserted: clip(inserted.map((segment) => segment.text).join('')),
        deleted: clip(deleted.map((segment) => segment.text).join('')),
      }),
    )
  }
  changes.sort((a, b) => a.from - b.from || a.to - b.to)
  const index: ChangeIndex = { changes: Object.freeze(changes), segments }
  cache.set(doc, index)
  return index
}

export function changesAt(state: EditorState, types: ChangeTypes): string[] {
  const { from, to, $from } = state.selection
  const ids = new Set<string>()
  const block = $from.parent.attrs[BREAK_ATTRIBUTE] as BreakChange | null | undefined
  if (block && $from.parentOffset === 0) ids.add(block.id)
  const nodes: ProseMirrorNode[] = []
  if (from === to) {
    if ($from.nodeBefore) nodes.push($from.nodeBefore)
    if ($from.nodeAfter) nodes.push($from.nodeAfter)
  } else {
    state.doc.nodesBetween(from, to, (node) => {
      if (node.isInline) nodes.push(node)
      return true
    })
  }
  for (const node of nodes) {
    for (const type of [types.insertion, types.deletion]) {
      const mark = type.isInSet(node.marks)
      if (mark) ids.add(String(mark.attrs.id))
    }
  }
  return [...ids]
}

type Operation =
  | { at: number; kind: 'unmark'; to: number; insert: boolean }
  | { at: number; kind: 'remove'; to: number }
  | { at: number; kind: 'clear' }
  | { at: number; kind: 'join' }
  | { at: number; kind: 'dropBlock' }

function operations(segments: readonly Segment[], accept: boolean): Operation[] {
  const result: Operation[] = []
  for (const segment of segments) {
    const keep = (segment.kind === 'insert') === accept
    if (segment.from === segment.to) {
      if (keep) result.push({ at: segment.from, kind: 'clear' })
      else result.push({ at: segment.from, kind: segment.kind === 'insert' ? 'dropBlock' : 'join' })
    } else if (keep) {
      result.push({
        at: segment.from,
        kind: 'unmark',
        to: segment.to,
        insert: segment.kind === 'insert',
      })
    } else {
      result.push({ at: segment.from, kind: 'remove', to: segment.to })
    }
  }
  return result
}

const ORDER: Record<Operation['kind'], number> = {
  unmark: 0,
  clear: 1,
  remove: 2,
  join: 3,
  dropBlock: 3,
}

export function resolveChanges(
  transaction: Transaction,
  types: ChangeTypes,
  ids: readonly string[] | null,
  accept: boolean,
): boolean {
  const { segments } = indexChanges(transaction.doc, types)
  const chosen = ids === null ? [...segments.keys()] : ids.filter((id) => segments.has(id))
  if (chosen.length === 0) return false
  const ops = chosen.flatMap((id) => operations(segments.get(id) ?? [], accept))
  ops.sort((a, b) => b.at - a.at || ORDER[a.kind] - ORDER[b.kind])
  const start = transaction.steps.length
  for (const op of ops) {
    const map = transaction.mapping.slice(start)
    const at = map.map(op.at, 1)
    switch (op.kind) {
      case 'unmark':
        transaction.removeMark(
          map.map(op.at, 1),
          map.map(op.to, -1),
          op.insert ? types.insertion : types.deletion,
        )
        break
      case 'remove': {
        const from = map.map(op.at, 1)
        const to = map.map(op.to, -1)
        if (to > from) transaction.delete(from, to)
        break
      }
      case 'clear':
        clearBreak(transaction, at)
        break
      case 'join':
        if (!joinBefore(transaction, at)) clearBreak(transaction, at)
        break
      case 'dropBlock':
        if (previousTextblockEnd(transaction.doc, at) !== null) {
          if (!joinBefore(transaction, at)) clearBreak(transaction, at)
        } else if (!removeEmptyBlock(transaction, at)) {
          clearBreak(transaction, at)
        }
        break
    }
  }
  return transaction.steps.length > start
}

function clearBreak(transaction: Transaction, pos: number): void {
  const node = transaction.doc.nodeAt(pos)
  if (node?.isTextblock && node.attrs[BREAK_ATTRIBUTE]) {
    transaction.setNodeAttribute(pos, BREAK_ATTRIBUTE, null)
  }
}
