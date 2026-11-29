import type { Schema } from 'prosemirror-model'
import { validatorLabel } from './attributes.js'
import { SCHEMA_VERSION } from './content.js'

export const FINGERPRINT_VERSION = 3
export const SCHEMA_OPTIONS = 'viveSchemaOptions'

type Spec = Record<string, unknown>

interface AttributeShape {
  default?: unknown
  validate?: unknown
  clean?: unknown
}

const ruleOf = (validate: unknown): string | null => {
  if (typeof validate === 'string') return validate
  if (typeof validate !== 'function') return null
  return validatorLabel(validate) ?? 'fn'
}

function attributesOf(spec: Spec): [string, boolean, unknown, string | null, boolean][] {
  const attrs = (spec.attrs ?? {}) as Record<string, AttributeShape>
  return Object.keys(attrs)
    .sort()
    .map((name) => {
      const attribute = attrs[name] ?? {}
      const optional = Object.hasOwn(attribute, 'default')
      return [
        name,
        optional,
        optional ? (attribute.default ?? null) : null,
        ruleOf(attribute.validate),
        typeof attribute.clean === 'function',
      ]
    })
}

function stable(value: unknown, depth = 0): unknown {
  if (value === undefined || value === null || depth > 8) return null
  if (typeof value === 'function') return 'fn'
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => stable(item, depth + 1))
  return Object.keys(value)
    .sort()
    .map((key) => [key, stable((value as Record<string, unknown>)[key], depth + 1)])
}

const pick = (spec: Spec, keys: readonly string[]): unknown[] =>
  keys.map((key) => (spec[key] === undefined ? null : spec[key]))

const NODE_KEYS = ['content', 'marks', 'group', 'inline', 'atom', 'code', 'isolating', 'defining']
const MARK_KEYS = ['excludes', 'group', 'inclusive', 'spanning']

export function schemaDescription(schema: Schema): string {
  const nodes = Object.values(schema.nodes).map((type) => [
    type.name,
    ...pick(type.spec as Spec, NODE_KEYS),
    attributesOf(type.spec as Spec),
    typeof (type.spec as Spec).cleanAttrs === 'function',
  ])
  const marks = Object.values(schema.marks).map((type) => [
    type.name,
    ...pick(type.spec as Spec, MARK_KEYS),
    attributesOf(type.spec as Spec),
  ])
  return JSON.stringify([
    FINGERPRINT_VERSION,
    SCHEMA_VERSION,
    schema.topNodeType.name,
    nodes,
    marks,
    stable(schema.cached[SCHEMA_OPTIONS] ?? []),
  ])
}

export async function schemaFingerprint(schema: Schema): Promise<string> {
  const bytes = new TextEncoder().encode(schemaDescription(schema))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
