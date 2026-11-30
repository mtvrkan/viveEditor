import { isAnnotationMark } from '@viveeditor/core'
import {
  Fragment,
  Mark,
  type MarkType,
  type Node as ProseMirrorNode,
  Slice,
} from 'prosemirror-model'
import { type EditorState, Selection, TextSelection, type Transaction } from 'prosemirror-state'
import {
  BREAK_ATTRIBUTE,
  type ChangeTypes,
  isIsolating,
  joinBefore,
  previousTextblockEnd,
  textblocks,
} from './structure.js'
import {
  type BreakChange,
  type ChangeAttrs,
  type ChangeAuthor,
  createChangeId,
} from './validate.js'

type Mapping = Transaction['mapping']

interface StepFields {
  from: number
  to: number
  slice: Slice
  mark?: Mark
}

class Refused extends Error {}

const refuse = (): never => {
  throw new Refused()
}

const stepType = (step: Transaction['steps'][number]): string =>
  (step.toJSON() as { stepType: string }).stepType

export function isAnnotationOnly(transaction: Transaction, types: ChangeTypes): boolean {
  return transaction.steps.every((step) => {
    const kind = stepType(step)
    if (kind !== 'addMark' && kind !== 'removeMark') return false
    const { mark } = step as unknown as StepFields
    return !!mark && isAnnotationMark(mark.type) && !isChangeType(mark.type, types)
  })
}

export const isChangeType = (type: MarkType, types: ChangeTypes): boolean =>
  type === types.insertion || type === types.deletion

export function dropInheritedChanges(
  transaction: Transaction,
  types: ChangeTypes,
  user: ChangeAuthor | null,
): Transaction | null {
  if (transaction.getMeta('uiEvent') === 'drop') return null
  const doc = transaction.doc
  const removals: [number, number, Mark][] = []
  transaction.mapping.maps.forEach((map, index) => {
    const before = transaction.docs[index]
    const later = transaction.mapping.slice(index + 1)
    if (!before) return
    map.forEach((oldStart, _oldEnd, newStart, newEnd) => {
      const from = later.map(newStart, 1)
      const to = later.map(newEnd, -1)
      if (to <= from) return
      const around = before.resolve(oldStart).marks()
      const foreign = around.filter(
        (mark) => isChangeType(mark.type, types) && mark.attrs.author !== user?.id,
      )
      if (foreign.length === 0) return
      doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isInline) return true
        for (const mark of foreign) {
          if (mark.isInSet(node.marks)) {
            removals.push([Math.max(pos, from), Math.min(pos + node.nodeSize, to), mark])
          }
        }
        return false
      })
    })
  })
  for (const [from, to, mark] of removals) transaction.removeMark(from, to, mark)
  return removals.length > 0 ? transaction : null
}

function stripFragment(fragment: Fragment, types: ChangeTypes): Fragment {
  const nodes: ProseMirrorNode[] = []
  let changed = false
  fragment.forEach((node) => {
    const content = stripFragment(node.content, types)
    const marks = types.deletion.removeFromSet(types.insertion.removeFromSet(node.marks))
    const attrs =
      node.attrs[BREAK_ATTRIBUTE] != null ? { ...node.attrs, [BREAK_ATTRIBUTE]: null } : node.attrs
    const same =
      content === node.content && marks.length === node.marks.length && attrs === node.attrs
    changed ||= !same
    nodes.push(
      same ? node : node.isText ? node.mark(marks) : node.type.create(attrs, content, marks),
    )
  })
  return changed ? Fragment.from(nodes) : fragment
}

export const stripChanges = (slice: Slice, types: ChangeTypes): Slice =>
  new Slice(stripFragment(slice.content, types), slice.openStart, slice.openEnd)

function checkSlice(fragment: Fragment, types: ChangeTypes): void {
  fragment.forEach((node) => {
    if (node.isText || (node.isInline && node.isLeaf)) return
    if (node.isInline || isIsolating(node)) refuse()
    if (node.isTextblock) {
      if (!types.blocks.has(node.type.name)) refuse()
      checkSlice(node.content, types)
      return
    }
    if (node.isLeaf) refuse()
    checkSlice(node.content, types)
  })
}

export function neighbourChange(
  doc: ProseMirrorNode,
  pos: number,
  type: MarkType,
  author: string,
  side: -1 | 1,
): ChangeAttrs | null {
  const $pos = doc.resolve(pos)
  const node = side < 0 ? $pos.nodeBefore : $pos.nodeAfter
  const mark = node ? type.isInSet(node.marks) : undefined
  return mark && mark.attrs.author === author ? (mark.attrs as ChangeAttrs) : null
}

interface Context {
  types: ChangeTypes
  user: ChangeAuthor
  time: string
}

function attrsFor(context: Context, id: string): ChangeAttrs {
  return { id, author: context.user.id, name: context.user.name, time: context.time }
}

function markDeleted(
  out: Transaction,
  from: number,
  to: number,
  context: Context,
): ChangeAttrs | null {
  const { types, user } = context
  const { doc } = out
  const marks: [number, number][] = []
  const real: [number, number, 'text' | 'join'][] = []
  const breaks: number[] = []
  doc.nodesBetween(from, to, (node, pos, parent) => {
    const end = pos + node.nodeSize
    const startInside = pos >= from && pos + 1 <= to
    const endInside = end - 1 >= from && end <= to
    if (node.isInline) {
      if (!parent?.isTextblock || !types.blocks.has(parent.type.name)) refuse()
      if (!node.isText && !node.isLeaf && !(pos >= from && end <= to)) refuse()
      const start = Math.max(pos, from)
      const stop = Math.min(end, to)
      const insertion = types.insertion.isInSet(node.marks)
      if (insertion && insertion.attrs.author === user.id) real.push([start, stop, 'text'])
      else if (!types.deletion.isInSet(node.marks)) marks.push([start, stop])
      return false
    }
    if (!startInside && !endInside) return true
    if (node.isTextblock) {
      if (!types.blocks.has(node.type.name)) refuse()
      if (startInside) {
        const change = node.attrs[BREAK_ATTRIBUTE] as BreakChange | null
        if (previousTextblockEnd(doc, pos) === null) return true
        if (change?.kind === 'insert' && change.author === user.id) {
          real.push([pos, pos, 'join'])
        } else if (!change) breaks.push(pos)
      }
      return true
    }
    if (node.isLeaf || isIsolating(node)) refuse()
    return true
  })
  if (marks.length === 0 && breaks.length === 0 && real.length === 0) return null
  const attrs =
    neighbourChange(doc, from, types.deletion, user.id, -1) ??
    neighbourChange(doc, to, types.deletion, user.id, 1) ??
    attrsFor(context, createChangeId())
  const mark = types.deletion.create(attrs)
  for (const [start, stop] of marks) out.addMark(start, stop, mark)
  for (const pos of breaks) out.setNodeAttribute(pos, BREAK_ATTRIBUTE, { kind: 'delete', ...attrs })
  const steps = out.steps.length
  for (const [start, stop, kind] of [...real].sort((a, b) => b[0] - a[0])) {
    const map = out.mapping.slice(steps)
    if (kind === 'join') {
      const blocks = textblocks(out.doc)
      if (!joinBefore(out, map.map(start)) || textblocks(out.doc) !== blocks - 1) refuse()
    } else {
      out.delete(map.map(start, 1), map.map(stop, -1))
    }
  }
  return attrs
}

function closesOnly(doc: ProseMirrorNode, from: number, to: number): boolean {
  if (to <= from) return false
  let content = false
  doc.nodesBetween(from, to, (node, pos) => {
    if (pos >= from || node.isInline) content = true
    return !content
  })
  if (content) return false
  const $from = doc.resolve(from)
  const depth = doc.resolve(to).depth
  for (let level = $from.depth; level > depth; level--) {
    if (isIsolating($from.node(level))) return false
  }
  return true
}

function blockBoundary(doc: ProseMirrorNode, at: number, slice: Slice): number {
  const $at = doc.resolve(at)
  const first = slice.content.firstChild
  const closed = slice.openStart === 0 && slice.openEnd === 0
  if (!$at.parent.isTextblock || !closed || !first?.isBlock) return at
  if (at === $at.end()) return $at.after()
  if (at === $at.start()) return $at.before()
  return at
}

function insertSlice(
  out: Transaction,
  position: number,
  slice: Slice,
  context: Context,
  shared: ChangeAttrs | null,
  until = position,
): void {
  const { types, user } = context
  const at = until === position ? blockBoundary(out.doc, position, slice) : position
  const end = until === position ? at : until
  const $at = out.doc.resolve(at)
  if ($at.parent.isTextblock && !types.blocks.has($at.parent.type.name)) refuse()
  if (!$at.parent.isTextblock && slice.openStart > 0) refuse()
  const clean = stripChanges(slice, types)
  checkSlice(clean.content, types)
  const attrs =
    shared ??
    neighbourChange(out.doc, at, types.insertion, user.id, -1) ??
    attrsFor(context, createChangeId())
  const steps = out.steps.length
  out.replace(at, end, clean)
  if (out.steps.length === steps) refuse()
  const map = out.mapping.slice(steps)
  const from = map.map(at, -1)
  const to = map.map(end, 1)
  out.addMark(from, to, types.insertion.create(attrs))
  out.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline) return false
    if (node.isTextblock && pos >= from && pos < to) {
      if (!types.blocks.has(node.type.name)) refuse()
      out.setNodeAttribute(pos, BREAK_ATTRIBUTE, { kind: 'insert', ...attrs })
    }
    return true
  })
}

interface Letter {
  char: string
  marks: readonly Mark[]
}

function lettersOf(fragment: Fragment, types: ChangeTypes): Letter[] | null {
  const letters: Letter[] = []
  let plain = true
  fragment.forEach((node) => {
    if (!node.isText || !node.text) {
      plain = false
      return
    }
    const marks = node.marks.filter((mark) => !isChangeType(mark.type, types))
    for (const char of node.text) letters.push({ char, marks })
  })
  return plain ? letters : null
}

const sameLetter = (a: Letter | undefined, b: Letter | undefined): boolean =>
  !!a && !!b && a.char === b.char && Mark.sameSet(a.marks, b.marks)

interface Replacement {
  from: number
  to: number
  slice: Slice
}

const sizeOf = (letters: readonly Letter[]): number =>
  letters.reduce((size, letter) => size + letter.char.length, 0)

function trimUnchanged(
  doc: ProseMirrorNode,
  replacement: Replacement,
  types: ChangeTypes,
): Replacement {
  const { from, to, slice } = replacement
  if (to <= from || slice.size === 0 || slice.openStart !== 0 || slice.openEnd !== 0) {
    return replacement
  }
  const $from = doc.resolve(from)
  if (!$from.parent.isTextblock || !$from.sameParent(doc.resolve(to))) return replacement
  const before = lettersOf(doc.slice(from, to).content, types)
  const after = lettersOf(slice.content, types)
  if (!before || !after || sizeOf(before) !== to - from) return replacement
  let start = 0
  while (sameLetter(before[start], after[start])) start += 1
  let end = 0
  while (
    end < before.length - start &&
    end < after.length - start &&
    sameLetter(before[before.length - 1 - end], after[after.length - 1 - end])
  ) {
    end += 1
  }
  if (start === 0 && end === 0) return replacement
  const head = sizeOf(before.slice(0, start))
  const kept = sizeOf(after.slice(0, after.length - end))
  return {
    from: from + head,
    to: to - sizeOf(before.slice(before.length - end)),
    slice: new Slice(slice.content.cut(head, kept), 0, 0),
  }
}

function hasInlineLeaf(fragment: Fragment): boolean {
  let found = false
  fragment.descendants((node) => {
    if (node.isInline && !node.isText) found = true
    return !found
  })
  return found
}

function copyMeta(from: Transaction, to: Transaction): void {
  const meta = (from as unknown as { meta: Record<string, unknown> }).meta
  for (const [key, value] of Object.entries(meta)) to.setMeta(key, value)
  if (from.storedMarksSet) to.setStoredMarks(from.storedMarks)
  if (from.scrolledIntoView) to.scrollIntoView()
}

function emptyMapping(transaction: Transaction): Mapping {
  const MappingClass = transaction.mapping.constructor as new () => Mapping
  return new MappingClass()
}

export function suggest(
  transaction: Transaction,
  state: EditorState,
  types: ChangeTypes,
  user: ChangeAuthor,
): Transaction | null {
  const out = state.tr
  const { selection } = transaction
  const context: Context = { types, user, time: new Date().toISOString() }
  let toOut = emptyMapping(transaction)
  try {
    for (const step of transaction.steps) {
      const kind = stepType(step)
      const fields = step as unknown as StepFields
      const start = out.steps.length
      if (kind === 'addMark' || kind === 'removeMark') {
        if (!fields.mark || !isAnnotationMark(fields.mark.type)) refuse()
        if (isChangeType((fields.mark as Mark).type, types)) refuse()
        const mapped = step.map(toOut)
        if (mapped) out.step(mapped)
      } else if (kind === 'replace') {
        const mappedFrom = toOut.map(fields.from, 1)
        const { from, to, slice } = trimUnchanged(
          out.doc,
          {
            from: mappedFrom,
            to: Math.max(mappedFrom, toOut.map(fields.to, -1)),
            slice: fields.slice,
          },
          types,
        )
        const reopen = slice.openStart > 0 && closesOnly(out.doc, from, to)
        const deleted = to > from && !reopen ? markDeleted(out, from, to, context) : null
        const onlyEmptyBlocks =
          slice.openStart === 0 &&
          slice.content.textBetween(0, slice.content.size) === '' &&
          !hasInlineLeaf(slice.content)
        if (slice.size > 0 && !(deleted && onlyEmptyBlocks)) {
          if (reopen) insertSlice(out, from, slice, context, null, to)
          else insertSlice(out, out.mapping.slice(start).map(to, -1), slice, context, deleted)
        }
      } else {
        refuse()
      }
      const next = emptyMapping(transaction)
      next.appendMap(step.getMap().invert())
      next.appendMapping(toOut)
      for (const map of out.mapping.maps.slice(start)) next.appendMap(map)
      toOut = next
    }
  } catch (error) {
    if (error instanceof Refused) return null
    throw error
  }
  copyMeta(transaction, out)
  const before = state.selection
  const only =
    transaction.steps.length === 1 ? (transaction.steps[0] as unknown as StepFields) : null
  const backward =
    before.empty && only !== null && only.slice?.size === 0 && only.to === before.head
  const assoc = backward ? -1 : 1
  try {
    if (selection instanceof TextSelection) {
      out.setSelection(
        TextSelection.between(
          out.doc.resolve(toOut.map(selection.anchor, assoc)),
          out.doc.resolve(toOut.map(selection.head, assoc)),
        ),
      )
    } else {
      out.setSelection(Selection.near(out.doc.resolve(toOut.map(selection.head, assoc))))
    }
  } catch {
    out.setSelection(Selection.near(out.doc.resolve(Math.min(out.doc.content.size, before.from))))
  }
  return out
}
