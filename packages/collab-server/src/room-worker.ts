import { parentPort, workerData } from 'node:worker_threads'
import { createSchema, type Extension, schemaFingerprint } from '@viveeditor/core'
import * as Y from 'yjs'
import { Room, type RoomHooks } from './room.js'
import type { SessionLink, SessionOuter } from './room-session.js'
import { UpdateChecker } from './update-check.js'
import type { FromWorker, RoomWorkerData, ToWorker } from './worker-protocol.js'

const port = parentPort
if (!port) throw new Error('The room worker must run in a worker thread.')

const SERVER_ERROR = 1011

interface PeerOuter extends SessionOuter {
  present: boolean
}

interface Hosted {
  outer: PeerOuter
  link: SessionLink
}

interface Queued {
  peers: number[]
  data: Uint8Array
  counted: boolean
}

const data = workerData as RoomWorkerData
const rooms = new Map<number, Room>()
const sessions = new Map<number, Hosted>()
const calls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
let nextCall = 0
let checker: UpdateChecker | null = null
let queued: Queued[] = []

function flushSends(): void {
  const batch = queued
  queued = []
  for (const entry of batch) {
    port?.postMessage({
      type: 'send',
      peers: entry.peers,
      data: entry.data,
      counted: entry.counted,
    } satisfies FromWorker)
  }
}

function post(message: FromWorker): void {
  if (queued.length > 0) flushSends()
  port?.postMessage(message)
}

function queueSend(peer: number, message: Uint8Array, counted: boolean): void {
  const last = queued.at(-1)
  if (last && last.data === message && last.counted === counted) {
    last.peers.push(peer)
    return
  }
  if (queued.length === 0) queueMicrotask(flushSends)
  queued.push({ peers: [peer], data: message, counted })
}

function ask(message: (call: number) => FromWorker): Promise<unknown> {
  const call = nextCall++
  return new Promise((resolve, reject) => {
    calls.set(call, { resolve, reject })
    post(message(call))
  })
}

function hooksFor(storesThreads: boolean, resolves: boolean): RoomHooks {
  return {
    store: async (document, stored) => {
      await ask((call) => ({ type: 'store', call, document, stored }))
    },
    storeThreads: storesThreads
      ? async (document, threads) => {
          await ask((call) => ({ type: 'storeThreads', call, document, threads }))
        }
      : null,
    canResolve: resolves
      ? async (request) => (await ask((call) => ({ type: 'resolve', call, request }))) === true
      : undefined,
    failed: (document, stage, userId) =>
      post({ type: 'failed', document, stage, ...(userId === undefined ? {} : { userId }) }),
  }
}

function outerFor(peer: number): PeerOuter {
  const outer: PeerOuter = {
    present: true,
    send: (message) => {
      if (outer.present) queueSend(peer, message, false)
    },
    sendCounted: (message) => {
      if (outer.present) queueSend(peer, message, true)
    },
    close: (code, reason) => {
      if (!outer.present) return
      outer.present = false
      post({ type: 'close', peer, code, reason })
    },
    crash: () => {
      if (!outer.present) return
      outer.present = false
      post({ type: 'crash', peer })
    },
  }
  return outer
}

function open(message: Extract<ToWorker, { type: 'open' }>, ready: UpdateChecker): void {
  const { call, document, state } = message
  try {
    if (state && !ready.check(new Y.Doc(), state, null).ok) {
      post({ type: 'opened', call, ok: false, mismatch: true })
      return
    }
    const room = new Room(
      document,
      message.epoch,
      state,
      message.owners,
      message.threads,
      data.limits,
      hooksFor(message.storesThreads, message.resolves),
      ready,
    )
    rooms.set(message.room, room)
    post({ type: 'opened', call, ok: true, mismatch: false })
  } catch {
    post({ type: 'opened', call, ok: false, mismatch: false })
  }
}

function present(peer: number): Hosted | null {
  const hosted = sessions.get(peer)
  return hosted?.outer.present ? hosted : null
}

function handle(message: ToWorker, ready: UpdateChecker): void {
  switch (message.type) {
    case 'open':
      open(message, ready)
      return
    case 'join': {
      const room = rooms.get(message.room)
      if (!room || room.destroyed) {
        post({ type: 'close', peer: message.peer, code: SERVER_ERROR })
        return
      }
      const outer = outerFor(message.peer)
      sessions.set(message.peer, { outer, link: room.open(outer, message.grant) })
      return
    }
    case 'frame': {
      const hosted = present(message.peer)
      if (!hosted) return
      try {
        hosted.link.receive(message.data, message.now)
      } catch {
        hosted.outer.crash()
      }
      return
    }
    case 'access':
      present(message.peer)?.link.setAccess(message.grant)
      return
    case 'leave': {
      const hosted = sessions.get(message.peer)
      sessions.delete(message.peer)
      if (!hosted) return
      hosted.outer.present = false
      hosted.link.leave()
      return
    }
    case 'flush': {
      const room = rooms.get(message.room)
      const done = room ? room.flush() : Promise.resolve()
      void done.then(
        () => post({ type: 'flushed', call: message.call, dirty: room?.dirty ?? false }),
        () => post({ type: 'flushed', call: message.call, dirty: room?.dirty ?? false }),
      )
      return
    }
    case 'destroy':
      rooms.get(message.room)?.destroy()
      rooms.delete(message.room)
      return
    case 'reply': {
      const pending = calls.get(message.call)
      calls.delete(message.call)
      if (message.ok) pending?.resolve(message.value)
      else pending?.reject(new Error('The host hook failed.'))
      return
    }
  }
}

function safely(message: ToWorker, ready: UpdateChecker): void {
  try {
    handle(message, ready)
  } catch {
    if (message.type === 'open')
      post({ type: 'opened', call: message.call, ok: false, mismatch: false })
  }
}

const early: ToWorker[] = []
port.on('message', (message: ToWorker) => {
  if (checker) safely(message, checker)
  else early.push(message)
})

async function load(): Promise<{ ready: UpdateChecker; fingerprint: string } | null> {
  try {
    const loaded = (await import(data.module)) as { extensions?: unknown; default?: unknown }
    const extensions = loaded.extensions ?? loaded.default
    if (!Array.isArray(extensions) || extensions.length === 0) return null
    const schema = createSchema(extensions as Extension[])
    return {
      ready: new UpdateChecker(schema, data.limits),
      fingerprint: await schemaFingerprint(schema),
    }
  } catch {
    return null
  }
}

async function start(): Promise<void> {
  const loaded = await load()
  if (!loaded) {
    post({ type: 'ready', fingerprint: null })
    return
  }
  checker = loaded.ready
  post({ type: 'ready', fingerprint: loaded.fingerprint })
  for (const message of early.splice(0)) safely(message, loaded.ready)
}

void start()
