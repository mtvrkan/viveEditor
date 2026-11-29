import type { Schema } from 'prosemirror-model'
import { SCHEMA_VERSION } from './content.js'

export const FINGERPRINT_VERSION = 1

type Spec = Record<string, unknown>

function attributesOf(spec: Spec): [string, boolean, unknown][] {
  const attrs = (spec.attrs ?? {}) as Record<string, { default?: unknown }>
  return Object.keys(attrs)
    .sort()
    .map((name) => {
      const attribute = attrs[name] ?? {}
      const optional = Object.hasOwn(attribute, 'default')
      return [name, optional, optional ? (attribute.default ?? null) : null]
    })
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
  ])
}

export async function schemaFingerprint(schema: Schema): Promise<string> {
  const bytes = new TextEncoder().encode(schemaDescription(schema))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
