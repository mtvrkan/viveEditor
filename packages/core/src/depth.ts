import { Fragment, type NodeType, type Node as ProseMirrorNode } from 'prosemirror-model'
import type { Command, Transaction } from 'prosemirror-state'

export const MAX_EDIT_DEPTH = 32

const OUT_OF_ROOM = MAX_EDIT_DEPTH + 1

export function reach(node: ProseMirrorNode, from: number, to: number, depth = 0): number {
  if (node.isLeaf) return depth
  let deepest = depth + 1
  let offset = 0
  for (let index = 0; index < node.childCount && offset < to; index++) {
    const child = node.child(index)
    const end = offset + child.nodeSize
    if (end > from) {
      deepest = Math.max(deepest, reach(child, from - offset - 1, to - offset - 1, depth + 1))
    }
    offset = end
  }
  return deepest
}

function changedRange(transaction: Transaction): { from: number; to: number } | null {
  let from = -1
  let to = -1
  for (const map of transaction.mapping.maps) {
    if (from >= 0) {
      from = map.map(from, -1)
      to = map.map(to, 1)
    }
    map.forEach((_oldStart, _oldEnd, start, end) => {
      from = from < 0 ? start : Math.min(from, start)
      to = Math.max(to, end)
    })
  }
  return from < 0 ? null : { from, to }
}

export function deepens(before: ProseMirrorNode, transaction: Transaction): boolean {
  if (!transaction.docChanged) return false
  const range = changedRange(transaction)
  if (!range) return false
  const after = reach(transaction.doc, range.from, range.to)
  if (after <= MAX_EDIT_DEPTH) return false
  const back = transaction.mapping.invert()
  return after > reach(before, back.map(range.from, -1), back.map(range.to, 1))
}

const needs = new WeakMap<NodeType, number>()

function need(type: NodeType, steps = 0): number {
  const known = needs.get(type)
  if (known !== undefined) return known
  if (steps > MAX_EDIT_DEPTH) return OUT_OF_ROOM
  const inner = type.contentMatch.defaultType
  const value = type.isLeaf
    ? 1
    : type.inlineContent || !inner
      ? 2
      : Math.min(OUT_OF_ROOM, 1 + need(inner, steps + 1))
  needs.set(type, value)
  return value
}

function harvest(node: ProseMirrorNode, out: ProseMirrorNode[]): void {
  node.descendants((child) => {
    if (!child.isTextblock && !child.isAtom) return true
    out.push(child)
    return false
  })
}

function wrapped(kid: ProseMirrorNode, wrapping: readonly NodeType[]): ProseMirrorNode | null {
  let current: ProseMirrorNode | null = kid
  for (let index = wrapping.length - 1; index >= 0 && current; index--) {
    current = wrapping[index]?.createAndFill(null, current) ?? null
  }
  return current
}

function placed(
  type: NodeType,
  kids: readonly ProseMirrorNode[],
  room: number,
): ProseMirrorNode[] | null {
  let match = type.contentMatch
  const content: ProseMirrorNode[] = []
  for (const kid of kids) {
    const direct = match.matchType(kid.type)
    if (direct) {
      content.push(kid)
      match = direct
      continue
    }
    const wrapping = match.findWrapping(kid.type)
    const outer = wrapping?.[0]
    const wrap =
      outer && wrapping.length + reach(kid, 0, kid.content.size, 1) <= room
        ? wrapped(kid, wrapping)
        : null
    const textType = match.defaultType
    const node =
      wrap ??
      (kid.isTextblock && textType?.isTextblock ? textType.createAndFill(null, kid.content) : null)
    const next = node && match.matchType(node.type)
    if (!node || !next) return null
    content.push(node)
    match = next
  }
  return content
}

function fitChildren(node: ProseMirrorNode, room: number): ProseMirrorNode | null {
  const kids: ProseMirrorNode[] = []
  node.forEach((child) => {
    fitNode(child, room, kids)
  })
  if (kids.length === node.childCount && kids.every((kid, index) => kid === node.child(index))) {
    return node
  }
  const content = placed(node.type, kids, room)
  return content && node.type.createAndFill(node.attrs, content, node.marks)
}

function fitNode(node: ProseMirrorNode, room: number, out: ProseMirrorNode[]): void {
  if (node.isTextblock || node.isAtom || node.isInline) {
    out.push(node)
    return
  }
  const kept = room >= need(node.type) ? fitChildren(node, room - 1) : null
  if (kept) out.push(kept)
  else harvest(node, out)
}

export function fitDepth(fragment: Fragment, room: number): Fragment {
  const out: ProseMirrorNode[] = []
  fragment.forEach((child) => {
    fitNode(child, Math.max(room, 2), out)
  })
  if (
    out.length === fragment.childCount &&
    out.every((kid, index) => kid === fragment.child(index))
  ) {
    return fragment
  }
  return Fragment.from(out)
}

export function limitDepth(command: Command): Command {
  return (state, dispatch, view) => {
    const captured: Transaction[] = []
    if (!command(state, (transaction) => captured.push(transaction), view)) return false
    if (captured.some((transaction) => deepens(transaction.before, transaction))) return false
    if (dispatch) for (const transaction of captured) dispatch(transaction)
    return true
  }
}
