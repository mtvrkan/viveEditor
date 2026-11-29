import type { ContentMatch, NodeType, Schema } from 'prosemirror-model'
import type * as Y from 'yjs'
import { Inspection } from './inspection.js'
import { Refused, refuse } from './refusal.js'

export { fragmentFits } from './fragment-fits.js'
export { markName } from './struct-values.js'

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

export type UpdateVerdict =
  | {
      ok: true
      structs: number
      clients: readonly number[]
      parents: readonly (Y.XmlElement | Y.XmlFragment)[]
    }
  | { ok: false; tooLarge: boolean }

const SIZE_REASONS: ReadonlySet<string> = new Set([
  'structs',
  'delete-ranges',
  'string',
  'inspection',
])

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
