import {
  type AttributeSpec,
  type MarkType,
  type NodeType,
  DOMParser as ProseMirrorDOMParser,
  type Node as ProseMirrorNode,
  type Schema,
} from 'prosemirror-model'
import type { EditorContent } from './editor.js'
import { ViveEditorError } from './errors.js'
import { withRestoredSpaces } from './whitespace.js'

export const SCHEMA_VERSION = 1

function assertReadableVersion(content: unknown): void {
  if (typeof content !== 'object' || content === null) return
  const version: unknown = Reflect.get(content, 'schemaVersion')
  if (version === undefined) return
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new ViveEditorError(
      'INVALID_CONTENT',
      'schemaVersion must be a whole number of 0 or more.',
    )
  }
  if (version > SCHEMA_VERSION) {
    throw new ViveEditorError(
      'SCHEMA_TOO_NEW',
      `Content was saved with schema version ${version}; this editor reads versions up to ${SCHEMA_VERSION}.`,
    )
  }
}

type JSONObject = Record<string, unknown>

const isObject = (value: unknown): value is JSONObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function passes(spec: AttributeSpec, value: unknown): boolean {
  const { validate } = spec
  if (typeof validate === 'string') {
    return validate.split('|').includes(value === null ? 'null' : typeof value)
  }
  if (typeof validate !== 'function') return true
  try {
    validate(value)
    return true
  } catch {
    return false
  }
}

function cleaned(spec: AttributeSpec, value: unknown): { value: unknown } | null {
  const { clean } = spec as { clean?: unknown }
  if (typeof clean !== 'function') return null
  try {
    const next: unknown = clean(value)
    return next !== null && next !== undefined && passes(spec, next) ? { value: next } : null
  } catch {
    return null
  }
}

function repairAttrs(type: NodeType | MarkType, attrs: unknown): unknown {
  if (!isObject(attrs)) return attrs
  const specs = (type.spec.attrs ?? {}) as Record<string, AttributeSpec>
  let repaired: JSONObject | null = null
  for (const [name, spec] of Object.entries(specs)) {
    if (!Object.hasOwn(attrs, name) || passes(spec, attrs[name])) continue
    const fixed = cleaned(spec, attrs[name])
    if (!fixed && !Object.hasOwn(spec, 'default')) return null
    repaired ??= { ...attrs }
    repaired[name] = fixed ? fixed.value : spec.default
  }
  return repaired ?? attrs
}

function repairMarks(schema: Schema, marks: unknown): unknown {
  if (!Array.isArray(marks)) return marks
  const kept: unknown[] = []
  for (const mark of marks) {
    const type = isObject(mark) && typeof mark.type === 'string' ? schema.marks[mark.type] : null
    if (!type || !isObject(mark) || !('attrs' in mark)) {
      kept.push(mark)
      continue
    }
    const attrs = repairAttrs(type, mark.attrs)
    if (attrs === null && type.spec.dropContentWhenInvalid === true) return null
    if (attrs !== null) kept.push(attrs === mark.attrs ? mark : { ...mark, attrs })
  }
  return kept
}

export function repairContent(schema: Schema, node: unknown): unknown {
  if (!isObject(node)) return node
  const type = typeof node.type === 'string' ? schema.nodes[node.type] : null
  if (!type) return node
  const attrs = 'attrs' in node ? repairAttrs(type, node.attrs) : node.attrs
  if (attrs === null) return null
  const repaired: JSONObject = { ...node }
  if ('attrs' in node) repaired.attrs = attrs
  if ('marks' in node) {
    const marks = repairMarks(schema, node.marks)
    if (marks === null) return null
    repaired.marks = marks
  }
  if (Array.isArray(node.content)) {
    repaired.content = node.content
      .map((child) => repairContent(schema, child))
      .filter((child) => child !== null)
  }
  return repaired
}

export function parseContent(schema: Schema, content: EditorContent | undefined): ProseMirrorNode {
  if (content === undefined || content === '') {
    return schema.topNodeType.createAndFill() as ProseMirrorNode
  }
  if (typeof content !== 'string') assertReadableVersion(content)
  try {
    if (typeof content === 'string') {
      const body = new DOMParser().parseFromString(content, 'text/html').body
      return withRestoredSpaces(ProseMirrorDOMParser.fromSchema(schema).parse(body))
    }
    const node = schema.nodeFromJSON(repairContent(schema, content))
    node.check()
    return node
  } catch (cause) {
    throw new ViveEditorError('INVALID_CONTENT', 'Content does not match the editor schema.', {
      cause,
    })
  }
}
