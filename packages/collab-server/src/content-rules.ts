import type { ContentMatch, NodeType } from 'prosemirror-model'
import * as Y from 'yjs'
import { refuse } from './refusal.js'
import type { Place } from './struct-places.js'
import { isAuthored, isPlain, isRecord, markName, passes, rulesOf } from './struct-values.js'
import type { UpdateChecker, UpdateWriter } from './update-check.js'

type Content = Y.Item['content']

export function checkRequired(node: NodeType, keys: ReadonlySet<string> | undefined): void {
  for (const [key, rule] of Object.entries(rulesOf(node))) {
    if (!rule.hasDefault && !keys?.has(key)) refuse('attribute')
  }
}

export function checkChildren(
  checker: UpdateChecker,
  node: NodeType,
  children: readonly Y.Item[],
  isGone: (item: Y.Item) => boolean,
  hasText: (text: Y.Item) => boolean,
): void {
  const { schema } = checker
  let match: ContentMatch | null = node.contentMatch
  for (const child of children) {
    if (isGone(child)) continue
    const { type } = child.content as Y.ContentType
    const kind =
      type instanceof Y.XmlText
        ? hasText(child)
          ? schema.nodes.text
          : null
        : checker.nodeNamed((type as Y.XmlElement).nodeName)
    if (!kind) continue
    match = match.matchType(kind)
    if (!match) refuse('content')
  }
  if (!match.validEnd) refuse('content')
}

export interface WalkBudget {
  left: number
}

export function contentHolds(
  checker: UpdateChecker,
  type: Y.XmlElement | Y.XmlFragment,
  budget: WalkBudget,
): boolean | null {
  try {
    const node =
      type instanceof Y.XmlElement ? checker.nodeNamed(type.nodeName) : checker.schema.topNodeType
    let match: ContentMatch | null = node.contentMatch
    for (let item = type._start; item; item = item.right) {
      if (--budget.left < 0) return null
      if (item.deleted || !(item.content instanceof Y.ContentType)) continue
      const child = item.content.type
      const kind =
        child instanceof Y.XmlText
          ? child.length > 0
            ? checker.schema.nodes.text
            : null
          : child instanceof Y.XmlElement
            ? checker.nodeNamed(child.nodeName)
            : null
      if (!kind) continue
      match = match.matchType(kind)
      if (!match) return false
    }
    return match.validEnd
  } catch {
    return false
  }
}

export function checkRemovable(checker: UpdateChecker, nodeName: string, key: string): void {
  const rules = rulesOf(checker.nodeNamed(nodeName))
  const rule = Object.hasOwn(rules, key) ? rules[key] : undefined
  if (rule && !rule.hasDefault) refuse('attribute')
}

export function checkAttribute(place: Place, key: string, content: Content): unknown {
  if (place.kind !== 'element' || !(content instanceof Y.ContentAny) || content.arr.length !== 1) {
    refuse('attribute')
  }
  const rules = rulesOf(place.node)
  const rule = Object.hasOwn(rules, key) ? rules[key] : undefined
  const value: unknown = content.arr[0]
  if (!rule || !isPlain(value) || !passes(rule, value)) refuse('attribute')
  return value
}

export function checkInline(
  checker: UpdateChecker,
  writer: UpdateWriter | null,
  node: NodeType,
  content: Content,
): void {
  if (content instanceof Y.ContentString) {
    if (content.str.length > checker.limits.stringLength) refuse('string')
    return
  }
  if (!(content instanceof Y.ContentFormat)) refuse('content')
  const { marks } = checker.schema
  const name = markName(content.key)
  const mark = Object.hasOwn(marks, name) ? marks[name] : undefined
  if (!mark || !node.allowsMarkType(mark)) refuse('mark')
  if (content.key !== name && mark.excludes(mark)) refuse('mark')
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
  checkTime(checker, writer, value)
}

export function checkTime(
  checker: UpdateChecker,
  writer: UpdateWriter | null,
  value: unknown,
): void {
  if (!writer || !isAuthored(value) || typeof value.time !== 'string') return
  if (value.author !== writer.id) return
  const time = Date.parse(value.time)
  if (Number.isNaN(time) || time > Date.now() + checker.limits.clockSkew) refuse('time')
}

export function childNode(
  checker: UpdateChecker,
  place: Place,
  type: Y.AbstractType<unknown>,
): NodeType | null {
  const { schema, limits } = checker
  if (place.depth + 1 > limits.depth) refuse('depth')
  const allowed = checker.childrenOf(place.kind === 'root' ? schema.topNodeType : place.node)
  if (type instanceof Y.XmlText) {
    if (!allowed.has(schema.nodes.text as NodeType)) refuse('text')
    return null
  }
  if (!(type instanceof Y.XmlElement)) return refuse('type')
  const node = checker.nodeNamed(type.nodeName)
  if (!allowed.has(node)) refuse('node')
  return node
}
