export interface ChangeAuthor {
  id: string
  name: string
}

export interface ChangeAttrs {
  id: string
  author: string
  name: string
  time: string
}

export type BreakKind = 'insert' | 'delete'

export interface BreakChange extends ChangeAttrs {
  kind: BreakKind
}

export interface ChangeLimits {
  readonly id: number
  readonly author: number
  readonly name: number
}

export const CHANGE_LIMITS: ChangeLimits = Object.freeze({ id: 64, author: 128, name: 100 })

const ID = /^[A-Za-z0-9_-]+$/
const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?Z$/
const BIDI = /[\u202A-\u202E\u2066-\u2069]/
const BLANK = /^[\t\n\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*$/
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return true
  }
  return false
}

function codePoints(value: string): number {
  let count = 0
  for (const _ of value) count += 1
  return count
}

export function isChangeId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= CHANGE_LIMITS.id && ID.test(value)
}

function isLine(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' &&
    !BLANK.test(value) &&
    !LONE_SURROGATE.test(value) &&
    !hasControl(value) &&
    !BIDI.test(value) &&
    codePoints(value) <= limit
  )
}

export function isChangeTime(value: unknown): value is string {
  const match = typeof value === 'string' ? TIME.exec(value) : null
  if (!match) return false
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as number[]
  const date = new Date(Date.UTC(year as number, (month as number) - 1, day as number))
  date.setUTCFullYear(year as number)
  return (
    (year as number) >= 1 &&
    date.getUTCMonth() === (month as number) - 1 &&
    date.getUTCDate() === day &&
    (hour as number) <= 23 &&
    (minute as number) <= 59 &&
    (second as number) <= 59
  )
}

export const isAuthorId = (value: unknown): value is string => isLine(value, CHANGE_LIMITS.author)
export const isAuthorName = (value: unknown): value is string => isLine(value, CHANGE_LIMITS.name)

export function isChangeAuthor(value: unknown): value is ChangeAuthor {
  if (typeof value !== 'object' || value === null) return false
  const { id, name } = value as Record<string, unknown>
  return isAuthorId(id) && isAuthorName(name)
}

export function isBreakChange(value: unknown): value is BreakChange {
  if (typeof value !== 'object' || value === null) return false
  const change = value as Record<string, unknown>
  return (
    (change.kind === 'insert' || change.kind === 'delete') &&
    isChangeId(change.id) &&
    isAuthorId(change.author) &&
    isAuthorName(change.name) &&
    isChangeTime(change.time)
  )
}

export function assertValid(check: (value: unknown) => boolean, what: string) {
  return (value: unknown): void => {
    if (!check(value)) throw new RangeError(`Invalid tracked change ${what}.`)
  }
}

export function createChangeId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(21))
  let id = ''
  for (const byte of bytes) id += ID_ALPHABET[byte & 63]
  return id
}

export function readChange(element: HTMLElement): ChangeAttrs | null {
  const attrs = {
    id: element.getAttribute('data-vive-change'),
    author: element.getAttribute('data-author'),
    name: element.getAttribute('data-name'),
    time: element.getAttribute('data-time'),
  }
  return isChangeId(attrs.id) &&
    isAuthorId(attrs.author) &&
    isAuthorName(attrs.name) &&
    isChangeTime(attrs.time)
    ? (attrs as ChangeAttrs)
    : null
}

export function changeAttributes(change: ChangeAttrs): Record<string, string> {
  return {
    'data-vive-change': change.id,
    'data-author': change.author,
    'data-name': change.name,
    'data-time': change.time,
  }
}
