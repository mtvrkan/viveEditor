import {
  type AttributeSpec,
  type MarkType,
  type NodeType,
  DOMParser as ProseMirrorDOMParser,
  type Node as ProseMirrorNode,
  type Schema,
} from 'prosemirror-model'
import type { EditorContent, JSONContent } from './editor.js'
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

type AttrsCleaner = (attrs: Readonly<Record<string, unknown>>) => unknown

const attrsCleaner = (type: NodeType): AttrsCleaner | null => {
  const { cleanAttrs } = type.spec as { cleanAttrs?: unknown }
  return typeof cleanAttrs === 'function' ? (cleanAttrs as AttrsCleaner) : null
}

function cleanWhole(type: NodeType, given: Readonly<Record<string, unknown>>): JSONObject | null {
  const clean = attrsCleaner(type)
  if (!clean) return null
  const specs = (type.spec.attrs ?? {}) as Record<string, AttributeSpec>
  const filled: JSONObject = Object.create(null)
  for (const [name, spec] of Object.entries(specs)) {
    filled[name] = Object.hasOwn(given, name) ? given[name] : spec.default
  }
  let next: unknown
  try {
    next = clean(Object.freeze(filled))
  } catch {
    next = null
  }
  if (!isObject(next)) return null
  const result: JSONObject = Object.create(null)
  for (const name of Object.keys(specs)) {
    if (Object.hasOwn(next, name) && passes(specs[name] as AttributeSpec, next[name])) {
      result[name] = next[name]
    } else return null
  }
  return result
}

function repairWhole(type: NodeType, attrs: unknown): unknown {
  if (!attrsCleaner(type)) return attrs
  const cleaned = cleanWhole(type, isObject(attrs) ? attrs : {})
  if (!cleaned) return null
  return { ...cleaned }
}

export function holdsAttrRules(node: ProseMirrorNode): boolean {
  let holds = true
  const check = (child: ProseMirrorNode): boolean => {
    if (!holds) return false
    if (attrsCleaner(child.type)) {
      const cleaned = cleanWhole(child.type, child.attrs)
      holds =
        cleaned !== null &&
        Object.keys(cleaned).every((name) => Object.is(cleaned[name], child.attrs[name]))
    }
    return holds
  }
  if (check(node)) node.descendants(check)
  return holds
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

export const MAX_CONTENT_DEPTH = 256

export function repairContent(schema: Schema, node: unknown): unknown {
  return repairNode(schema, node, 0)
}

function repairNode(schema: Schema, node: unknown, depth: number): unknown {
  if (!isObject(node)) return node
  if (depth > MAX_CONTENT_DEPTH) {
    throw new ViveEditorError(
      'INVALID_CONTENT',
      `Content is nested more than ${MAX_CONTENT_DEPTH} levels deep.`,
    )
  }
  const type = typeof node.type === 'string' ? schema.nodes[node.type] : null
  if (!type) return node
  const own = 'attrs' in node ? repairAttrs(type, node.attrs) : node.attrs
  if (own === null) return null
  const attrs = repairWhole(type, own)
  if (attrs === null) return null
  const repaired: JSONObject = { ...node }
  if ('attrs' in node || attrs !== own) repaired.attrs = attrs
  if ('marks' in node) {
    const marks = repairMarks(schema, node.marks)
    if (marks === null) return null
    repaired.marks = marks
  }
  if (Array.isArray(node.content)) {
    repaired.content = node.content
      .map((child) => repairNode(schema, child, depth + 1))
      .filter((child) => child !== null)
  }
  return repaired
}

const plainCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export function isEmptyDocument(doc: ProseMirrorNode): boolean {
  return (
    doc.childCount === 1 &&
    doc.firstChild?.isTextblock === true &&
    doc.firstChild.content.size === 0
  )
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
    const node = schema.nodeFromJSON(repairContent(schema, plainCopy(content)))
    node.check()
    return node
  } catch (cause) {
    throw new ViveEditorError('INVALID_CONTENT', 'Content does not match the editor schema.', {
      cause,
    })
  }
}

export function parseDocument(schema: Schema, content: EditorContent | undefined): ProseMirrorNode {
  const doc = parseContent(schema, content)
  if (doc.type !== schema.topNodeType) {
    throw new ViveEditorError(
      'INVALID_CONTENT',
      `Content must be a ${schema.topNodeType.name} node, not ${doc.type.name}.`,
    )
  }
  return doc
}

export function docToJSON(doc: ProseMirrorNode): JSONContent {
  const { type, ...rest } = plainCopy(doc.toJSON()) as JSONContent
  return { type, schemaVersion: SCHEMA_VERSION, ...rest }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

const isEmptyText = (value: unknown): boolean =>
  isObject(value) && value.type === 'text' && value.text === ''

function storable(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD')
  }
  if (Array.isArray(value)) {
    return value.map(storable).filter((child) => !isEmptyText(child))
  }
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, storable(child)]))
  }
  return value
}

export function cleanContent(schema: Schema, content: unknown): JSONContent | null {
  if (content === null) return null
  if (!isObject(content)) {
    throw new ViveEditorError('INVALID_CONTENT', 'Content must be a JSON object or null.')
  }
  const doc = parseDocument(schema, content as unknown as JSONContent)
  const kept = parseDocument(schema, storable(doc.toJSON()) as JSONContent)
  return isEmptyDocument(kept) ? null : docToJSON(kept)
}
