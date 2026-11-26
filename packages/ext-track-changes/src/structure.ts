import type { MarkType, Node as ProseMirrorNode, Schema } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'

export const INSERTION = 'insertion'
export const DELETION = 'deletion'
export const BREAK_ATTRIBUTE = 'change'

export interface ChangeTypes {
  insertion: MarkType
  deletion: MarkType
  blocks: ReadonlySet<string>
}

export function changeTypes(schema: Schema, blocks: readonly string[]): ChangeTypes {
  const insertion = schema.marks[INSERTION]
  const deletion = schema.marks[DELETION]
  if (!insertion || !deletion) throw new Error('Track changes marks are missing from the schema.')
  return {
    insertion,
    deletion,
    blocks: new Set(blocks.filter((name) => schema.nodes[name]?.isTextblock)),
  }
}

export const isIsolating = (node: ProseMirrorNode): boolean =>
  node.type.spec.isolating === true || node.type.spec.tableRole !== undefined

export function previousTextblockEnd(doc: ProseMirrorNode, pos: number): number | null {
  let $pos = doc.resolve(pos)
  for (;;) {
    const index = $pos.index()
    const parent = $pos.parent
    if (index > 0) {
      let node = parent.child(index - 1)
      let end = $pos.pos - 1
      while (!node.isTextblock) {
        if (node.isLeaf || isIsolating(node) || node.childCount === 0) return null
        node = node.lastChild as ProseMirrorNode
        end -= 1
      }
      return end
    }
    if ($pos.depth === 0 || isIsolating(parent)) return null
    $pos = doc.resolve($pos.before())
  }
}

export function joinBefore(transaction: Transaction, blockPos: number): boolean {
  const end = previousTextblockEnd(transaction.doc, blockPos)
  if (end === null) return false
  const steps = transaction.steps.length
  try {
    transaction.delete(end, blockPos + 1)
  } catch {
    return false
  }
  return transaction.steps.length > steps
}

export function removeEmptyBlock(transaction: Transaction, blockPos: number): boolean {
  const node = transaction.doc.nodeAt(blockPos)
  if (!node || node.content.size > 0) return false
  const steps = transaction.steps.length
  try {
    transaction.delete(blockPos, blockPos + node.nodeSize)
  } catch {
    return false
  }
  return transaction.steps.length > steps
}
