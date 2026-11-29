import type { Thread, ThreadAction } from '@viveeditor/ext-comments/threads'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CollabEvents, CollabStatus } from '../src/index.js'
import { createSharedThreads, type SharedThreadsProvider } from '../src/threads.js'

type Name = keyof CollabEvents

interface Sent {
  opId: string
  action: ThreadAction
}

interface Fake extends SharedThreadsProvider {
  status: CollabStatus
  access: 'read' | 'write' | null
  sent: Sent[]
  online: boolean
  emit<N extends Name>(name: N, event: CollabEvents[N]): void
  listeners(): number
}

const ADA = { id: 'u1', name: 'Ada', color: '#1d4ed8' }
const SERVER_TIME = '2026-11-27T12:00:00.000Z'

function fake(): Fake {
  const events = new Map<string, Set<(event: never) => void>>()
  const provider: Fake = {
    status: 'connected',
    access: 'write',
    user: ADA,
    sent: [],
    online: true,
    on(name, listener) {
      const set = events.get(name) ?? new Set()
      events.set(name, set)
      set.add(listener as (event: never) => void)
      return () => set.delete(listener as (event: never) => void)
    },
    sendThreads(opId, action) {
      if (!provider.online) return false
      provider.sent.push({ opId, action: action as ThreadAction })
      return true
    },
    emit(name, event) {
      for (const listener of events.get(name) ?? [])
        (listener as (value: typeof event) => void)(event)
    },
    listeners: () => [...events.values()].reduce((sum, set) => sum + set.size, 0),
  }
  return provider
}

const thread = (id: string, author = { id: 'u1', name: 'Ada' }): Thread => ({
  id,
  resolved: false,
  comments: [{ id: `${id}-c1`, author, body: `${id} body`, created: '2026-01-01T00:00:00.000Z' }],
})

const confirm = (
  provider: Fake,
  sent: Sent,
  change: (action: ThreadAction) => unknown = (a) => a,
) => provider.emit('threads', { type: 'action', opId: sent.opId, action: change(sent.action) })

afterEach(() => {
  vi.useRealTimers()
})

describe('createSharedThreads', () => {
  it('shows a new thread at once and keeps the server version after it is confirmed', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)
    const seen: number[] = []
    shared.subscribe((threads) => seen.push(threads.length))

    expect(shared.apply({ type: 'create', thread: thread('t1') })).toBe(true)

    expect(shared.threads.map((item) => item.id)).toEqual(['t1'])
    expect(shared.pending).toBe(1)
    const [sent] = provider.sent
    if (!sent) throw new Error('nothing sent')
    confirm(provider, sent, (action) => {
      const create = action as Extract<ThreadAction, { type: 'create' }>
      return {
        ...create,
        thread: {
          ...create.thread,
          comments: create.thread.comments.map((comment) => ({ ...comment, created: SERVER_TIME })),
        },
      }
    })
    expect(shared.pending).toBe(0)
    expect(shared.get('t1')?.comments[0]?.created).toBe(SERVER_TIME)
    expect(seen).toEqual([1, 1])
  })

  it('takes others’ changes and the snapshot from the server', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)

    provider.emit('threads', { type: 'threads', threads: [thread('t1'), { bad: true }] })
    provider.emit('threads', {
      type: 'action',
      action: { type: 'create', thread: thread('t2', { id: 'u2', name: 'Bob' }) },
    })
    provider.emit('threads', { type: 'action', action: { type: 'nonsense' } })

    expect(shared.threads.map((item) => item.id)).toEqual(['t1', 't2'])
    expect(shared.toJSON()).toHaveLength(2)
  })

  it('takes back a refused change and reports why', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)
    const refused: Array<[string, string]> = []
    shared.onReject((action, reason) => refused.push([action.type, reason]))
    shared.apply({ type: 'create', thread: thread('t1') })

    const opId = provider.sent[0]?.opId ?? ''
    provider.emit('threads', { type: 'reject', opId, reason: 'forbidden' })

    expect(shared.threads).toEqual([])
    expect(shared.pending).toBe(0)
    expect(refused).toEqual([['create', 'forbidden']])
  })

  it('retries a busy refusal later and gives up after the retries', () => {
    vi.useFakeTimers()
    const provider = fake()
    const shared = createSharedThreads(provider, { retries: 1, retryDelay: 100 })
    const refused: string[] = []
    shared.onReject((_action, reason) => refused.push(reason))
    shared.apply({ type: 'create', thread: thread('t1') })
    const opId = provider.sent[0]?.opId ?? ''

    provider.emit('threads', { type: 'reject', opId, reason: 'busy' })
    expect(shared.threads).toHaveLength(1)
    vi.advanceTimersByTime(100)
    expect(provider.sent.map((item) => item.opId)).toEqual([opId, opId])

    provider.emit('threads', { type: 'reject', opId, reason: 'busy' })
    expect(refused).toEqual(['busy'])
    expect(shared.threads).toEqual([])
  })

  it('keeps at most the in-flight count waiting for the server', () => {
    const provider = fake()
    const shared = createSharedThreads(provider, { inFlight: 3 })

    shared.load(['a', 'b', 'c', 'd', 'e'].map((id) => thread(id)))

    expect(shared.threads).toHaveLength(5)
    expect(provider.sent).toHaveLength(3)
    const [first] = provider.sent
    if (first) confirm(provider, first)
    expect(provider.sent).toHaveLength(4)
  })

  it('imports only threads it does not have', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)
    provider.emit('threads', { type: 'threads', threads: [thread('t1')] })

    shared.load([thread('t1'), thread('t2')])

    expect(provider.sent.map((item) => (item.action as { thread: Thread }).thread.id)).toEqual([
      't2',
    ])
  })

  it('refuses changes for readers and queues them while offline', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)
    provider.access = 'read'
    expect(shared.apply({ type: 'create', thread: thread('t1') })).toBe(false)

    provider.access = 'write'
    provider.status = 'offline'
    expect(shared.apply({ type: 'create', thread: thread('t1') })).toBe(true)
    expect(provider.sent).toHaveLength(0)

    provider.status = 'connected'
    provider.emit('status', { status: 'connected', code: null })
    expect(provider.sent).toHaveLength(1)
  })

  it('drops answers lost with the connection when the next snapshot arrives', () => {
    const provider = fake()
    const shared = createSharedThreads(provider, { inFlight: 1 })
    shared.apply({ type: 'create', thread: thread('t1') })
    shared.apply({ type: 'create', thread: thread('t2') })

    provider.emit('threads', { type: 'threads', threads: [thread('t1')] })

    expect(shared.threads.map((item) => item.id)).toEqual(['t1', 't2'])
    expect(provider.sent.map((item) => (item.action as { thread: Thread }).thread.id)).toEqual([
      't1',
      't2',
    ])
  })

  it('reports a waiting reply whose thread someone else deleted', () => {
    const provider = fake()
    const shared = createSharedThreads(provider, { inFlight: 0 })
    provider.emit('threads', {
      type: 'threads',
      threads: [thread('t1', { id: 'u2', name: 'Bob' })],
    })
    const refused: string[] = []
    shared.onReject((action, reason) => refused.push(`${action.type}:${reason}`))
    shared.apply({
      type: 'reply',
      threadId: 't1',
      comment: { id: 'r1', author: { id: 'u1', name: 'Ada' }, body: 'yes', created: SERVER_TIME },
    })

    provider.emit('threads', { type: 'action', action: { type: 'remove', threadId: 't1' } })

    expect(shared.threads).toEqual([])
    expect(refused).toEqual(['reply:missing'])
  })

  it('names the signed-in person as the author', () => {
    const provider = fake()

    const shared = createSharedThreads(provider)

    expect(shared.author).toEqual({ id: 'u1', name: 'Ada' })
  })

  it('stops listening on destroy', () => {
    const provider = fake()
    const shared = createSharedThreads(provider)

    shared.destroy()

    expect(provider.listeners()).toBe(0)
    expect(shared.apply({ type: 'create', thread: thread('t1') })).toBe(false)
  })
})
