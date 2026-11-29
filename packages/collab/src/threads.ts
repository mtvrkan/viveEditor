import {
  type CommentAuthor,
  cleanThreads,
  createCommentId,
  createThreadStore,
  type ThreadAction,
  type ThreadListener,
  type ThreadRejectListener,
  type ThreadStore,
} from '@viveeditor/ext-comments/threads'
import type { ThreadRejectReason } from './protocol.js'
import type { CollabProvider } from './provider.js'

export type SharedThreadsProvider = Pick<
  CollabProvider,
  'status' | 'access' | 'user' | 'on' | 'sendThreads'
>

export interface SharedThreadsOptions {
  inFlight?: number
  retries?: number
  retryDelay?: number
}

export interface SharedThreads extends ThreadStore {
  readonly author: CommentAuthor | null
  readonly pending: number
  onReject(listener: ThreadRejectListener): () => void
  destroy(): void
}

interface Outgoing {
  opId: string
  action: ThreadAction
  sent: boolean
  tries: number
}

const IN_FLIGHT = 10
const RETRIES = 5
const RETRY_DELAY = 1000

export function createSharedThreads(
  provider: SharedThreadsProvider,
  options: SharedThreadsOptions = {},
): SharedThreads {
  const inFlight = options.inFlight ?? IN_FLIGHT
  const retries = options.retries ?? RETRIES
  const retryDelay = options.retryDelay ?? RETRY_DELAY
  const confirmed = createThreadStore()
  const view = createThreadStore()
  const listeners = new Set<ThreadListener>()
  const rejects = new Set<ThreadRejectListener>()
  let outbox: Outgoing[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let destroyed = false

  const emit = (action: ThreadAction | null): void => {
    for (const listener of [...listeners]) {
      try {
        listener(view.threads, action)
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }
  }

  const refuse = (action: ThreadAction, reason: ThreadRejectReason): void => {
    for (const listener of [...rejects]) {
      try {
        listener(action, reason)
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }
  }

  const rebuild = (action: ThreadAction | null): void => {
    view.load(confirmed.threads)
    const dropped = outbox.filter((item) => !view.apply(item.action))
    outbox = outbox.filter((item) => !dropped.includes(item))
    emit(action)
    for (const item of dropped) refuse(item.action, 'missing')
  }

  const canSend = (): boolean => provider.status === 'connected' && provider.access === 'write'

  const flush = (): void => {
    if (destroyed || timer !== undefined || !canSend()) return
    let busy = outbox.filter((item) => item.sent).length
    for (const item of outbox) {
      if (busy >= inFlight) break
      if (item.sent) continue
      if (!provider.sendThreads(item.opId, item.action)) break
      item.sent = true
      busy += 1
    }
  }

  const later = (delay: number): void => {
    if (timer !== undefined || destroyed) return
    timer = setTimeout(() => {
      timer = undefined
      flush()
    }, delay)
  }

  const answer = (opId: string | undefined): Outgoing | undefined => {
    const item = opId === undefined ? undefined : outbox.find((entry) => entry.opId === opId)
    if (item) outbox = outbox.filter((entry) => entry !== item)
    return item
  }

  const stops = [
    provider.on('threads', (message) => {
      if (message.type === 'threads') {
        confirmed.load(cleanThreads(message.threads))
        outbox = outbox.filter((item) => !item.sent)
        rebuild(null)
        flush()
        return
      }
      if (message.type === 'action') {
        answer(message.opId)
        const action = message.action as ThreadAction
        confirmed.apply(action)
        rebuild(action)
        flush()
        return
      }
      const item = outbox.find((entry) => entry.opId === message.opId)
      if (!item) return
      if (message.reason === 'busy' && item.tries < retries) {
        item.sent = false
        item.tries += 1
        later(retryDelay * item.tries)
        return
      }
      answer(message.opId)
      rebuild(null)
      refuse(item.action, message.reason)
      flush()
    }),
    provider.on('status', () => flush()),
    provider.on('access', () => flush()),
  ]

  const submit = (action: ThreadAction): boolean => {
    if (destroyed || provider.access !== 'write' || !view.apply(action)) return false
    outbox.push({ opId: createCommentId(), action, sent: false, tries: 0 })
    emit(action)
    flush()
    return true
  }

  return {
    get threads() {
      return view.threads
    },
    get author() {
      return provider.user ? { id: provider.user.id, name: provider.user.name } : null
    },
    get pending() {
      return outbox.length
    },
    get: (id) => view.get(id),
    load(value) {
      for (const thread of cleanThreads(value)) {
        if (!view.get(thread.id)) submit({ type: 'create', thread })
      }
    },
    apply: submit,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    onReject(listener) {
      rejects.add(listener)
      return () => {
        rejects.delete(listener)
      }
    },
    toJSON: () => view.toJSON(),
    destroy() {
      destroyed = true
      clearTimeout(timer)
      timer = undefined
      for (const stop of stops) stop()
      listeners.clear()
      rejects.clear()
    },
  }
}
