import {
  type CollabUser,
  encodeJson,
  MESSAGE,
  type ThreadRejectReason,
} from '@viveeditor/collab/protocol'
import {
  type CommentAuthor,
  cleanComment,
  cleanThreads,
  createThreadStore,
  isCommentId,
  THREAD_LIMITS,
  type Thread,
  type ThreadAction,
  type ThreadComment,
  type ThreadStore,
} from '@viveeditor/ext-comments/threads'
import { type CollabServerLimits, withTimeout } from './limits.js'

export interface ResolveRequest {
  document: string
  user: CollabUser
  moderator: boolean
  thread: Thread
  resolved: boolean
}

export type CanResolve = (request: ResolveRequest) => boolean | Promise<boolean>

export interface ThreadActor {
  readonly access: 'read' | 'write'
  readonly grant: { user: CollabUser; moderator?: boolean } | null
  readonly present: boolean
  send(message: Uint8Array): void
}

export interface RoomThreadsHooks {
  canResolve: CanResolve | undefined
  changed(): void
  share(message: Uint8Array, except: ThreadActor): void
  failed(stage: 'resolve' | 'threads'): void
}

type Outcome = { action: ThreadAction | null } | { reason: ThreadRejectReason }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value))

const bytesOf = (thread: Thread | undefined): number => (thread ? jsonBytes(thread) + 1 : 0)

export function readStoredThreads(value: unknown): Thread[] {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) {
    throw new TypeError('loadThreads() must return an array of threads or null.')
  }
  return cleanThreads(value)
}

function newComment(value: unknown, author: CommentAuthor, now: string): ThreadComment | null {
  if (!isRecord(value) || !isCommentId(value.id)) return null
  return cleanComment({ id: value.id, author, body: value.body, created: now })
}

export function normalizeAction(
  value: unknown,
  author: CommentAuthor,
  now: string,
): ThreadAction | null {
  if (!isRecord(value)) return null
  const { type, threadId, commentId } = value
  if (type === 'create') {
    const thread = value.thread
    if (!isRecord(thread) || !isCommentId(thread.id) || !Array.isArray(thread.comments)) {
      return null
    }
    const count = thread.comments.length
    if (count === 0 || count > THREAD_LIMITS.comments) return null
    const comments: ThreadComment[] = []
    const seen = new Set<string>()
    for (const item of thread.comments) {
      const comment = newComment(item, author, now)
      if (!comment || seen.has(comment.id)) return null
      seen.add(comment.id)
      comments.push(comment)
    }
    return { type, thread: { id: thread.id, resolved: false, comments } }
  }
  if (!isCommentId(threadId)) return null
  switch (type) {
    case 'reply': {
      const comment = newComment(value.comment, author, now)
      return comment ? { type, threadId, comment } : null
    }
    case 'edit':
      return isCommentId(commentId) && typeof value.body === 'string'
        ? { type, threadId, commentId, body: value.body, edited: now }
        : null
    case 'removeComment':
      return isCommentId(commentId) ? { type, threadId, commentId } : null
    case 'resolve':
      return typeof value.resolved === 'boolean'
        ? { type, threadId, resolved: value.resolved }
        : null
    case 'remove':
      return { type, threadId }
    default:
      return null
  }
}

interface Queued {
  readonly action: ThreadAction
  readonly userId: string
}

export class RoomThreads {
  private readonly store: ThreadStore
  private readonly sizes = new Map<string, number>()
  private readonly pending = new WeakMap<ThreadActor, number>()
  private size = 2
  private snapshot: Uint8Array | null = null
  private queue: Promise<void> = Promise.resolve()
  private waiting = 0
  private stopped = false

  constructor(
    private readonly document: string,
    initial: readonly Thread[],
    private readonly limits: CollabServerLimits,
    private readonly hooks: RoomThreadsHooks,
  ) {
    this.store = createThreadStore(initial)
    for (const thread of this.store.threads) this.measure(thread.id)
    if (this.size > limits.threadsSize) hooks.failed('threads')
  }

  get bytes(): number {
    return this.size
  }

  toJSON(): Thread[] {
    return this.store.toJSON()
  }

  message(): Uint8Array {
    this.snapshot ??= encodeJson(MESSAGE.threads, {
      type: 'threads',
      threads: this.store.threads,
    })
    return this.snapshot
  }

  submit(actor: ThreadActor, opId: string, value: unknown): void {
    const reject = (reason: ThreadRejectReason): void =>
      actor.send(encodeJson(MESSAGE.threads, { type: 'reject', opId, reason }))
    const grant = actor.grant
    if (!grant || actor.access !== 'write') {
      reject('read-only')
      return
    }
    const { id, name } = grant.user
    const action = normalizeAction(value, { id, name }, new Date().toISOString())
    const mine = this.pending.get(actor) ?? 0
    if (!action) {
      reject('invalid')
      return
    }
    if (this.waiting >= this.limits.threadQueue || mine >= this.limits.threadsPending) {
      reject('busy')
      return
    }
    this.waiting += 1
    this.pending.set(actor, mine + 1)
    this.queue = this.queue
      .then(() => this.run(actor, opId, { action, userId: id }))
      .catch(() => {
        this.hooks.failed('threads')
        if (!this.stopped) reject('invalid')
      })
      .finally(() => {
        this.waiting -= 1
        const left = (this.pending.get(actor) ?? 1) - 1
        if (left > 0) this.pending.set(actor, left)
        else this.pending.delete(actor)
      })
  }

  stop(): void {
    this.stopped = true
  }

  private async run(actor: ThreadActor, opId: string, queued: Queued): Promise<void> {
    if (this.stopped || !actor.present) return
    const outcome = await this.process(actor, queued)
    if (this.stopped) return
    if ('reason' in outcome) {
      actor.send(encodeJson(MESSAGE.threads, { type: 'reject', opId, reason: outcome.reason }))
      return
    }
    const { action } = outcome
    if (action) {
      this.hooks.share(encodeJson(MESSAGE.threads, { type: 'action', action }), actor)
    }
    actor.send(encodeJson(MESSAGE.threads, { type: 'action', action, opId }))
  }

  private async process(actor: ThreadActor, { action, userId }: Queued): Promise<Outcome> {
    const grant = actor.grant
    if (!grant || actor.access !== 'write') return { reason: 'read-only' }
    if (grant.user.id !== userId) return { reason: 'forbidden' }
    const user = grant.user
    const moderator = grant.moderator === true
    if (action.type === 'create') return this.create(action, user.id)
    const thread = this.store.get(action.threadId)
    if (!thread) return { reason: 'missing' }
    const mine = (comment: ThreadComment): boolean => moderator || comment.author.id === user.id
    const previous = this.sizes.get(action.threadId) ?? 0
    switch (action.type) {
      case 'reply':
        if (thread.comments.some((comment) => comment.id === action.comment.id)) {
          return { reason: 'exists' }
        }
        if (thread.comments.length >= THREAD_LIMITS.comments) return { reason: 'full' }
        return this.commit(action, action.threadId, previous + jsonBytes(action.comment) + 1)
      case 'edit':
      case 'removeComment': {
        const comment = thread.comments.find((item) => item.id === action.commentId)
        if (!comment) return { reason: 'missing' }
        if (!mine(comment)) return { reason: 'forbidden' }
        if (action.type === 'removeComment') return this.commit(action, action.threadId, null)
        const edited = { ...comment, body: action.body, edited: action.edited }
        return this.commit(
          action,
          action.threadId,
          previous - jsonBytes(comment) + jsonBytes(edited),
        )
      }
      case 'remove':
        if (!thread.comments.every(mine)) return { reason: 'forbidden' }
        return this.commit(action, action.threadId, null)
      case 'resolve': {
        if (thread.resolved === action.resolved) return { action: null }
        const allowed = await this.mayResolve({
          document: this.document,
          user,
          moderator,
          thread,
          resolved: action.resolved,
        })
        if (!allowed) return { reason: 'forbidden' }
        const after = actor.grant
        if (!actor.present || !after || actor.access !== 'write') return { reason: 'read-only' }
        if ((after.moderator === true) !== moderator) return { reason: 'forbidden' }
        const current = this.store.get(action.threadId)
        if (!current) return { reason: 'missing' }
        if (current.resolved === action.resolved) return { action: null }
        return this.commit(action, action.threadId, null)
      }
    }
  }

  private create(action: Extract<ThreadAction, { type: 'create' }>, userId: string): Outcome {
    const threads = this.store.threads
    if (this.store.get(action.thread.id)) return { reason: 'exists' }
    if (threads.length >= THREAD_LIMITS.threads) return { reason: 'full' }
    let owned = 0
    for (const thread of threads) {
      if (thread.comments[0]?.author.id === userId) owned += 1
    }
    if (owned >= this.limits.threadsPerUser) return { reason: 'full' }
    return this.commit(action, action.thread.id, bytesOf(action.thread))
  }

  private async mayResolve(request: ResolveRequest): Promise<boolean> {
    const hook = this.hooks.canResolve
    if (!hook) return true
    try {
      const answer = await withTimeout(
        Promise.resolve().then(() => hook(request)),
        this.limits.resolveTimeout,
      )
      return answer === true
    } catch {
      this.hooks.failed('resolve')
      return false
    }
  }

  private commit(action: ThreadAction, threadId: string, expected: number | null): Outcome {
    const previous = this.sizes.get(threadId) ?? 0
    if (
      expected !== null &&
      expected > previous &&
      this.size - previous + expected > this.limits.threadsSize
    ) {
      return { reason: 'full' }
    }
    if (!this.store.apply(action)) return { reason: 'invalid' }
    this.measure(threadId)
    this.snapshot = null
    this.hooks.changed()
    return { action }
  }

  private measure(threadId: string): number {
    const bytes = bytesOf(this.store.get(threadId))
    this.size += bytes - (this.sizes.get(threadId) ?? 0)
    if (bytes === 0) this.sizes.delete(threadId)
    else this.sizes.set(threadId, bytes)
    return bytes
  }
}
