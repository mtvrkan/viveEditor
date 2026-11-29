export interface CommentAuthor {
  id: string
  name: string
}

export interface ThreadComment {
  id: string
  author: CommentAuthor
  body: string
  created: string
  edited?: string
}

export interface Thread {
  id: string
  resolved: boolean
  comments: readonly ThreadComment[]
}

export type ThreadAction =
  | { type: 'create'; thread: Thread }
  | { type: 'reply'; threadId: string; comment: ThreadComment }
  | { type: 'edit'; threadId: string; commentId: string; body: string; edited: string }
  | { type: 'removeComment'; threadId: string; commentId: string }
  | { type: 'resolve'; threadId: string; resolved: boolean }
  | { type: 'remove'; threadId: string }

export type ThreadListener = (threads: readonly Thread[], action: ThreadAction | null) => void

export type ThreadRejectListener = (action: ThreadAction, reason: string) => void

export interface ThreadStore {
  readonly threads: readonly Thread[]
  get(id: string): Thread | undefined
  load(value: unknown): void
  apply(action: ThreadAction): boolean
  subscribe(listener: ThreadListener): () => void
  onReject?(listener: ThreadRejectListener): () => void
  toJSON(): Thread[]
}

export interface ThreadLimits {
  readonly threads: number
  readonly comments: number
  readonly id: number
  readonly authorId: number
  readonly authorName: number
  readonly body: number
}

export const THREAD_LIMITS: ThreadLimits = Object.freeze({
  threads: 1000,
  comments: 200,
  id: 64,
  authorId: 128,
  authorName: 100,
  body: 5000,
})

const ID = /^[A-Za-z0-9_-]+$/
const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?Z$/
const BLANK = /^[\t\n\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*$/
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

const TAB = 9
const LINE_FEED = 10

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if ((code < 32 && code !== TAB && code !== LINE_FEED) || code === 127) return true
  }
  return false
}

const codePoints = (value: string): number => {
  let count = 0
  for (const _ of value) count += 1
  return count
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isCommentId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= THREAD_LIMITS.id && ID.test(value)
}

export function createCommentId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(21))
  let id = ''
  for (const byte of bytes) id += ID_ALPHABET[byte & 63]
  return id
}

const BIDI = /[\u202A-\u202E\u2066-\u2069]/

function cleanText(value: unknown, limit: number, multiline: boolean): string | null {
  if (typeof value !== 'string' || LONE_SURROGATE.test(value)) return null
  const text = multiline ? value.replace(/\r\n?/g, '\n') : value
  if (BLANK.test(text) || codePoints(text) > limit || hasControl(text)) return null
  if (!multiline && (text.includes('\n') || BIDI.test(text))) return null
  return text
}

const daysIn = (year: number, month: number): number =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31

function cleanTime(value: unknown): string | null {
  const match = typeof value === 'string' ? TIME.exec(value) : null
  if (!match) return null
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const valid =
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysIn(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  return valid ? (value as string) : null
}

export function cleanAuthor(value: unknown): CommentAuthor | null {
  if (!isRecord(value)) return null
  const id = cleanText(value.id, THREAD_LIMITS.authorId, false)
  const name = cleanText(value.name, THREAD_LIMITS.authorName, false)
  return id === null || name === null ? null : { id, name }
}

export function cleanComment(value: unknown): ThreadComment | null {
  if (!isRecord(value) || !isCommentId(value.id)) return null
  const author = cleanAuthor(value.author)
  const body = cleanText(value.body, THREAD_LIMITS.body, true)
  const created = cleanTime(value.created)
  if (author === null || body === null || created === null) return null
  const comment: ThreadComment = { id: value.id, author, body, created }
  if (value.edited !== undefined) {
    const edited = cleanTime(value.edited)
    if (edited === null) return null
    comment.edited = edited
  }
  return Object.freeze(comment)
}

export function cleanThread(value: unknown): Thread | null {
  if (!isRecord(value) || !isCommentId(value.id) || !Array.isArray(value.comments)) return null
  const seen = new Set<string>()
  const comments: ThreadComment[] = []
  for (const item of value.comments) {
    if (comments.length === THREAD_LIMITS.comments) break
    const comment = cleanComment(item)
    if (comment === null || seen.has(comment.id)) continue
    seen.add(comment.id)
    comments.push(comment)
  }
  if (comments.length === 0) return null
  return Object.freeze({
    id: value.id,
    resolved: value.resolved === true,
    comments: Object.freeze(comments),
  })
}

export function cleanThreads(value: unknown): Thread[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const threads: Thread[] = []
  for (const item of value) {
    if (threads.length === THREAD_LIMITS.threads) break
    const thread = cleanThread(item)
    if (thread === null || seen.has(thread.id)) continue
    seen.add(thread.id)
    threads.push(thread)
  }
  return threads
}

export interface ReconcileOptions {
  user: CommentAuthor
  moderator?: boolean
  now?: string
}

export function reconcileThreads(
  stored: unknown,
  incoming: unknown,
  options: ReconcileOptions,
): Thread[] {
  const user = cleanAuthor(options?.user)
  if (user === null) throw new TypeError('reconcileThreads needs a user with a valid id and name.')
  const now = cleanTime(options.now ?? new Date().toISOString())
  if (now === null) throw new TypeError('reconcileThreads needs `now` as an ISO UTC time.')
  const moderator = options.moderator === true
  const before = cleanThreads(stored)
  const after = cleanThreads(incoming)
  const storedById = new Map(before.map((thread) => [thread.id, thread]))
  const incomingIds = new Set(after.map((thread) => thread.id))

  const added = (comment: ThreadComment): ThreadComment =>
    Object.freeze({ id: comment.id, author: user, body: comment.body, created: now })

  const merge = (old: Thread, next: Thread | undefined): Thread | null => {
    const nextById = new Map(next?.comments.map((comment) => [comment.id, comment]))
    const comments: ThreadComment[] = []
    for (const comment of old.comments) {
      const change = nextById.get(comment.id)
      const allowed = moderator || comment.author.id === user.id
      if (!change) {
        if (!allowed) comments.push(comment)
      } else if (allowed && change.body !== comment.body) {
        comments.push(Object.freeze({ ...comment, body: change.body, edited: now }))
      } else {
        comments.push(comment)
      }
    }
    const oldIds = new Set(old.comments.map((comment) => comment.id))
    for (const comment of next?.comments ?? []) {
      if (comments.length === THREAD_LIMITS.comments) break
      if (!oldIds.has(comment.id)) comments.push(added(comment))
    }
    if (comments.length === 0) return null
    return Object.freeze({
      id: old.id,
      resolved: next ? next.resolved : old.resolved,
      comments: Object.freeze(comments),
    })
  }

  const merged = new Map<string, Thread | null>()
  for (const thread of after) {
    const old = storedById.get(thread.id)
    if (old) merged.set(thread.id, merge(old, thread))
  }
  const kept: Thread[] = []
  for (const old of before) {
    if (incomingIds.has(old.id)) continue
    const thread = merge(old, undefined)
    if (thread) kept.push(thread)
  }
  let room =
    THREAD_LIMITS.threads -
    kept.length -
    [...merged.values()].filter((thread) => thread !== null).length
  const result: Thread[] = []
  for (const thread of after) {
    if (merged.has(thread.id)) {
      const value = merged.get(thread.id)
      if (value) result.push(value)
    } else if (room > 0) {
      room -= 1
      result.push(
        Object.freeze({
          id: thread.id,
          resolved: thread.resolved,
          comments: Object.freeze(thread.comments.map(added)),
        }),
      )
    }
  }
  return [...result, ...kept]
}

function updateThread(
  threads: readonly Thread[],
  id: string,
  update: (thread: Thread) => Thread | null | undefined,
): Thread[] | null {
  const index = threads.findIndex((thread) => thread.id === id)
  const current = threads[index]
  if (!current) return null
  const next = update(current)
  if (next === undefined) return null
  const result = [...threads]
  if (next === null) result.splice(index, 1)
  else result[index] = next
  return result
}

function reduce(threads: readonly Thread[], action: ThreadAction): Thread[] | null {
  switch (action.type) {
    case 'create': {
      const thread = cleanThread(action.thread)
      if (!thread || threads.length >= THREAD_LIMITS.threads) return null
      if (threads.some((item) => item.id === thread.id)) return null
      return [...threads, thread]
    }
    case 'reply':
      return updateThread(threads, action.threadId, (thread) => {
        const comment = cleanComment(action.comment)
        if (!comment || thread.comments.length >= THREAD_LIMITS.comments) return undefined
        if (thread.comments.some((item) => item.id === comment.id)) return undefined
        return Object.freeze({ ...thread, comments: Object.freeze([...thread.comments, comment]) })
      })
    case 'edit':
      return updateThread(threads, action.threadId, (thread) => {
        const index = thread.comments.findIndex((item) => item.id === action.commentId)
        const current = thread.comments[index]
        if (!current) return undefined
        const comment = cleanComment({ ...current, body: action.body, edited: action.edited })
        if (!comment) return undefined
        const comments = [...thread.comments]
        comments[index] = comment
        return Object.freeze({ ...thread, comments: Object.freeze(comments) })
      })
    case 'removeComment':
      return updateThread(threads, action.threadId, (thread) => {
        const comments = thread.comments.filter((item) => item.id !== action.commentId)
        if (comments.length === thread.comments.length) return undefined
        if (comments.length === 0) return null
        return Object.freeze({ ...thread, comments: Object.freeze(comments) })
      })
    case 'resolve':
      return updateThread(threads, action.threadId, (thread) =>
        thread.resolved === (action.resolved === true)
          ? undefined
          : Object.freeze({ ...thread, resolved: action.resolved === true }),
      )
    case 'remove':
      return updateThread(threads, action.threadId, () => null)
    default:
      return null
  }
}

export function createThreadStore(initial?: unknown): ThreadStore {
  let threads: readonly Thread[] = Object.freeze(cleanThreads(initial))
  const listeners = new Set<ThreadListener>()
  const emit = (action: ThreadAction | null): void => {
    for (const listener of [...listeners]) {
      try {
        listener(threads, action)
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }
  }
  let indexed: readonly Thread[] | null = null
  let byId = new Map<string, Thread>()
  const lookup = (id: string): Thread | undefined => {
    if (indexed !== threads) {
      byId = new Map()
      for (const thread of threads) if (!byId.has(thread.id)) byId.set(thread.id, thread)
      indexed = threads
    }
    return byId.get(id)
  }
  return {
    get threads() {
      return threads
    },
    get: lookup,
    load(value) {
      threads = Object.freeze(cleanThreads(value))
      emit(null)
    },
    apply(action) {
      if (!isRecord(action)) return false
      const next = reduce(threads, action)
      if (!next) return false
      threads = Object.freeze(next)
      emit(action)
      return true
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    toJSON: () => threads.map((thread) => ({ ...thread, comments: [...thread.comments] })),
  }
}
