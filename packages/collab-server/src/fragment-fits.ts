import { holdsAttrRules } from '@viveeditor/core'
import type { Schema } from 'prosemirror-model'
import * as Y from 'yjs'
import { markName } from './struct-values.js'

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
    const doc = schema.nodeFromJSON({
      type: schema.topNodeType.name,
      content: childrenJSON(fragment),
    })
    doc.check()
    return holdsAttrRules(doc)
  } catch {
    return false
  }
}
