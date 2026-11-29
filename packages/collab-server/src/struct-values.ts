import type { MarkType, NodeType } from 'prosemirror-model'

export interface AttributeRule {
  readonly hasDefault: boolean
  readonly default: unknown
  readonly validate?: ((value: unknown) => void) | undefined
}

export type Rules = Readonly<Record<string, AttributeRule>>

export const rulesOf = (type: NodeType | MarkType): Rules =>
  (type as unknown as { attrs: Rules }).attrs

const PLAIN_DEPTH = 8
const MARK_SUFFIX = /--[a-zA-Z0-9+/=]{8}$/

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isPlain(value: unknown, depth = 0): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || depth >= PLAIN_DEPTH) return false
  if (Array.isArray(value)) {
    return (
      Object.getPrototypeOf(value) === Array.prototype &&
      value.every((item) => isPlain(item, depth + 1))
    )
  }
  return (
    Object.getPrototypeOf(value) === Object.prototype &&
    !Object.hasOwn(value, '__proto__') &&
    Object.values(value).every((item) => isPlain(item, depth + 1))
  )
}

export const isAuthored = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && Object.hasOwn(value, 'author')

export const canonical = (value: Record<string, unknown>): string =>
  JSON.stringify(
    Object.keys(value)
      .sort()
      .map((key) => [key, value[key]]),
  )

export const markName = (key: string): string => key.replace(MARK_SUFFIX, '')

export const tagOf = (key: string, value: Record<string, unknown>): string =>
  `${markName(key)} ${canonical(value)}`

export function passes(rule: AttributeRule, value: unknown): boolean {
  try {
    rule.validate?.(value)
    return true
  } catch {
    return false
  }
}
