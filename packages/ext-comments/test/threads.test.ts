import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  cleanThreads,
  createCommentId,
  createThreadStore,
  isCommentId,
  THREAD_LIMITS,
  type Thread,
  type ThreadComment,
} from '../src/threads.js'

const TIME = '2026-11-23T10:00:00.000Z'

const comment = (
  id: string,
  body = 'Metin',
  extra: Partial<ThreadComment> = {},
): ThreadComment => ({
  id,
  author: { id: 'u1', name: 'Ada' },
  body,
  created: TIME,
  ...extra,
})

const thread = (id: string, comments: ThreadComment[] = [comment(`${id}-1`)]): Thread => ({
  id,
  resolved: false,
  comments,
})

describe('cleanThreads', () => {
  it('keeps valid threads and comments unchanged', () => {
    const value = [thread('t1', [comment('c1'), comment('c2', 'İkinci', { edited: TIME })])]

    expect(cleanThreads(JSON.parse(JSON.stringify(value)))).toEqual(value)
  })

  it('drops invalid comments and threads left without comments', () => {
    const value = [
      thread('t1', [comment('c1', '   ')]),
      thread('t2', [comment('c2', 'a\u0000b'), comment('c3')]),
      thread('bad id'),
      { id: 't4', resolved: 'yes', comments: [comment('c4', 'x', { created: 'dün' })] },
      thread('t5', [comment('c5', '\uD800')]),
      thread('t6', [{ ...comment('c6'), author: { id: 'u1', name: 'A\nB' } }]),
      'string',
      null,
    ]

    expect(cleanThreads(value)).toEqual([thread('t2', [comment('c3')])])
  })

  it('normalises line endings and applies the size limits', () => {
    const long = 'a'.repeat(THREAD_LIMITS.body)
    const value = [
      thread('t1', [comment('c1', 'bir\r\niki'), comment('c2', long), comment('c3', `${long}a`)]),
      thread('t1'),
    ]

    expect(cleanThreads(value)).toEqual([
      thread('t1', [comment('c1', 'bir\niki'), comment('c2', long)]),
    ])
    expect(cleanThreads('not a list')).toEqual([])
  })

  it('stops at the thread limit', () => {
    const value = Array.from({ length: THREAD_LIMITS.threads + 5 }, (_, index) =>
      thread(`t${index}`),
    )

    expect(cleanThreads(value)).toHaveLength(THREAD_LIMITS.threads)
  })
})

describe('createCommentId', () => {
  it('returns unique ids that pass validation', () => {
    const ids = new Set(Array.from({ length: 200 }, createCommentId))

    expect(ids.size).toBe(200)
    for (const id of ids) expect(isCommentId(id)).toBe(true)
  })
})

describe('thread store', () => {
  it('applies the whole lifecycle of a thread and tells listeners', () => {
    const store = createThreadStore()
    const listener = vi.fn()
    store.subscribe(listener)

    expect(store.apply({ type: 'create', thread: thread('t1') })).toBe(true)
    expect(store.apply({ type: 'reply', threadId: 't1', comment: comment('c2', 'Yanıt') })).toBe(
      true,
    )
    expect(
      store.apply({
        type: 'edit',
        threadId: 't1',
        commentId: 'c2',
        body: 'Düzeltildi',
        edited: TIME,
      }),
    ).toBe(true)
    expect(store.apply({ type: 'resolve', threadId: 't1', resolved: true })).toBe(true)

    expect(store.get('t1')).toEqual({
      id: 't1',
      resolved: true,
      comments: [comment('t1-1'), comment('c2', 'Düzeltildi', { edited: TIME })],
    })
    expect(listener).toHaveBeenCalledTimes(4)
    expect(store.apply({ type: 'removeComment', threadId: 't1', commentId: 't1-1' })).toBe(true)
    expect(store.apply({ type: 'removeComment', threadId: 't1', commentId: 'c2' })).toBe(true)
    expect(store.threads).toEqual([])
  })

  it('refuses invalid actions without telling listeners', () => {
    const store = createThreadStore([thread('t1')])
    const listener = vi.fn()
    store.subscribe(listener)

    expect(store.apply({ type: 'create', thread: thread('t1') })).toBe(false)
    expect(store.apply({ type: 'reply', threadId: 'missing', comment: comment('c9') })).toBe(false)
    expect(store.apply({ type: 'reply', threadId: 't1', comment: comment('t1-1') })).toBe(false)
    expect(
      store.apply({ type: 'edit', threadId: 't1', commentId: 't1-1', body: '', edited: TIME }),
    ).toBe(false)
    expect(store.apply({ type: 'resolve', threadId: 't1', resolved: false })).toBe(false)
    expect(store.apply({ type: 'unknown' } as never)).toBe(false)
    expect(store.apply(null as never)).toBe(false)

    expect(listener).not.toHaveBeenCalled()
    expect(store.toJSON()).toEqual([thread('t1')])
  })

  it('keeps notifying other listeners when one throws and stops after unsubscribe', () => {
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(() => {})
    const store = createThreadStore()
    const second = vi.fn()
    store.subscribe(() => {
      throw new Error('boom')
    })
    const unsubscribe = store.subscribe(second)

    store.load([thread('t1')])
    unsubscribe()
    store.apply({ type: 'remove', threadId: 't1' })

    expect(second).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledWith([thread('t1')], null)
    vi.restoreAllMocks()
  })

  it('round-trips through JSON', () => {
    const store = createThreadStore([thread('t1'), thread('t2')])

    const copy = createThreadStore(JSON.parse(JSON.stringify(store)))

    expect(copy.threads).toEqual(store.threads)
  })
})

describe('shared thread cases', () => {
  it('match the fixture used by the PHP validator', () => {
    const path = resolve(process.cwd(), '../../tests/fixtures/threads/cases.json')
    const cases = JSON.parse(readFileSync(path, 'utf8')) as {
      name: string
      input: unknown
      expected?: unknown
    }[]
    if (process.env.UPDATE_FIXTURES) {
      for (const item of cases) item.expected = cleanThreads(item.input)
      writeFileSync(path, `${JSON.stringify(cases, null, 2)}\n`)
    }

    const mismatches = cases.filter(
      (item) => JSON.stringify(cleanThreads(item.input)) !== JSON.stringify(item.expected),
    )

    expect(cases.length).toBeGreaterThan(10)
    expect(mismatches.map((item) => item.name)).toEqual([])
  })
})
