import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { Thread } from '@viveeditor/ext-comments/threads'
import type { CollabServerEvent } from './connection.js'
import type { CollabGrant } from './grant.js'
import { type CollabServerLimits, withTimeout } from './limits.js'
import type { StoredDocument } from './room.js'
import type { HostedRoom, SessionLink, SessionOuter } from './room-session.js'
import type { CanResolve } from './threads.js'
import type {
  CollabWorkers,
  FromWorker,
  OpenRequest,
  RoomWorkerData,
  ToWorker,
} from './worker-protocol.js'

const SERVER_ERROR = 1011
const QUICK_EXIT = 10_000
const LONGEST_BACKOFF = 30_000
const OPEN_TIMEOUT = 30_000
const WORKER_MEMORY = 4096

export interface PoolHooks {
  store(document: string, stored: StoredDocument): Promise<void>
  storeThreads: ((document: string, threads: Thread[]) => Promise<void>) | null
  canResolve: CanResolve | undefined
  report(event: CollabServerEvent): void
}

export class StoredMismatch extends TypeError {}

interface Waiting {
  resolve(value: FromWorker): void
  reject(error: Error): void
}

interface PeerEntry {
  outer: SessionOuter
  room: RemoteRoom
}

class Slot {
  worker!: Worker
  ready!: Promise<boolean>
  alive = false
  readonly rooms: Set<RemoteRoom> = new Set()
  readonly waiting: Map<number, Waiting> = new Map()
  private startedAt = 0
  private quickExits = 0
  private respawn: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly pool: RoomPool,
    readonly index: number,
  ) {
    this.spawn()
  }

  spawn(): void {
    const worker = new Worker(new URL('./room-worker.js', import.meta.url), {
      workerData: this.pool.data,
      resourceLimits: { maxOldGenerationSizeMb: this.pool.memory },
    })
    this.worker = worker
    this.alive = true
    this.startedAt = Date.now()
    this.ready = new Promise((resolve) => {
      const first = (message: FromWorker): void => {
        if (message.type !== 'ready') return
        worker.off('message', first)
        void this.pool.fingerprint.then((expected) => resolve(message.fingerprint === expected))
      }
      worker.on('message', first)
      worker.once('exit', () => resolve(false))
    })
    worker.on('message', (message: FromWorker) => this.pool.receive(this, message))
    worker.on('error', () => undefined)
    worker.once('exit', () => this.died(worker))
  }

  post(message: ToWorker, transfer: ArrayBuffer[] = []): void {
    this.worker.postMessage(message, transfer)
  }

  stop(): Promise<number> {
    if (this.respawn) clearTimeout(this.respawn)
    this.respawn = null
    return this.worker.terminate()
  }

  private died(worker: Worker): void {
    if (this.worker !== worker) return
    this.alive = false
    for (const waiting of this.waiting.values()) {
      waiting.reject(new Error('The room worker stopped.'))
    }
    this.waiting.clear()
    for (const room of [...this.rooms]) room.lost()
    this.rooms.clear()
    if (this.pool.closing) return
    this.pool.hooks.report({ type: 'failed', stage: 'worker', document: null })
    this.quickExits = Date.now() - this.startedAt < QUICK_EXIT ? this.quickExits + 1 : 0
    const delay = this.quickExits === 0 ? 0 : Math.min(LONGEST_BACKOFF, 250 * 2 ** this.quickExits)
    this.respawn = setTimeout(() => {
      this.respawn = null
      if (!this.pool.closing) this.spawn()
    }, delay)
    this.respawn.unref()
  }
}

class RemoteSession implements SessionLink {
  constructor(
    private readonly room: RemoteRoom,
    readonly peer: number,
  ) {}

  receive(data: Uint8Array, now: number): void {
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    this.room.slot.post({ type: 'frame', peer: this.peer, data: copy, now }, [
      copy.buffer as ArrayBuffer,
    ])
  }

  setAccess(grant: CollabGrant): void {
    this.room.slot.post({ type: 'access', peer: this.peer, grant })
  }

  leave(): void {
    this.room.left(this.peer)
  }
}

class RemoteRoom implements HostedRoom {
  joining = 0
  destroyed = false
  dirty = false
  private readonly peers = new Set<number>()

  constructor(
    private readonly pool: RoomPool,
    readonly slot: Slot,
    readonly id: number,
    readonly name: string,
  ) {}

  get peerCount(): number {
    return this.peers.size
  }

  get busy(): boolean {
    return this.peers.size > 0 || this.joining > 0
  }

  open(outer: SessionOuter, grant: CollabGrant): SessionLink {
    const peer = this.pool.addPeer({ outer, room: this })
    this.peers.add(peer)
    this.slot.post({ type: 'join', room: this.id, peer, grant })
    return new RemoteSession(this, peer)
  }

  left(peer: number): void {
    if (!this.peers.delete(peer)) return
    this.pool.dropPeer(peer)
    if (!this.destroyed) this.slot.post({ type: 'leave', peer })
  }

  async flush(): Promise<void> {
    if (this.destroyed) return
    try {
      const reply = await this.pool.call(this.slot, (call) => ({
        type: 'flush',
        call,
        room: this.id,
      }))
      if (reply.type === 'flushed') this.dirty = reply.dirty
    } catch {
      this.dirty = false
    }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.slot.rooms.delete(this)
    this.slot.post({ type: 'destroy', room: this.id })
  }

  lost(): void {
    this.destroyed = true
    this.dirty = false
    for (const peer of [...this.peers]) this.pool.peer(peer)?.outer.close(SERVER_ERROR)
  }
}

export class RoomPool {
  readonly data: RoomWorkerData
  readonly memory: number
  closing = false
  private readonly slots: Slot[]
  private readonly peers = new Map<number, PeerEntry>()
  private nextCall = 0
  private nextPeer = 0
  private nextRoom = 0

  constructor(
    options: CollabWorkers,
    limits: CollabServerLimits,
    readonly fingerprint: Promise<string>,
    readonly hooks: PoolHooks,
  ) {
    const module = options.module instanceof URL ? options.module.href : options.module
    if (typeof module !== 'string' || module === '') {
      throw new TypeError('workers.module must name the module that exports the extensions.')
    }
    const count = options.count ?? Math.max(1, Math.min(4, availableParallelism() - 1))
    if (!Number.isInteger(count) || count < 1 || count > 64) {
      throw new TypeError('workers.count must be a whole number from 1 to 64.')
    }
    const memory = options.memory ?? WORKER_MEMORY
    if (!Number.isInteger(memory) || memory < 64 || memory > 65_536) {
      throw new TypeError('workers.memory must be a whole number of megabytes from 64 to 65536.')
    }
    this.memory = memory
    this.data = { module, limits }
    this.slots = Array.from({ length: count }, (_, index) => new Slot(this, index))
  }

  addPeer(entry: PeerEntry): number {
    const peer = this.nextPeer++
    this.peers.set(peer, entry)
    return peer
  }

  dropPeer(peer: number): void {
    this.peers.delete(peer)
  }

  peer(peer: number): PeerEntry | undefined {
    return this.peers.get(peer)
  }

  call(slot: Slot, message: (call: number) => ToWorker, timeout?: number): Promise<FromWorker> {
    const call = this.nextCall++
    return new Promise((resolve, reject) => {
      const timer =
        timeout === undefined
          ? null
          : setTimeout(() => {
              slot.waiting.delete(call)
              reject(new Error('The room worker did not answer.'))
            }, timeout)
      timer?.unref()
      const settle =
        <T>(done: (value: T) => void) =>
        (value: T) => {
          if (timer) clearTimeout(timer)
          done(value)
        }
      slot.waiting.set(call, { resolve: settle(resolve), reject: settle(reject) })
      slot.post(message(call))
    })
  }

  async open(request: OpenRequest): Promise<HostedRoom> {
    const slot = this.slots
      .filter((candidate) => candidate.alive)
      .reduce<Slot | null>(
        (least, next) => (least && least.rooms.size <= next.rooms.size ? least : next),
        null,
      )
    if (!slot || !(await withTimeout(slot.ready, OPEN_TIMEOUT).catch(() => false))) {
      throw new Error('The room worker could not load the extensions.')
    }
    const id = this.nextRoom++
    const reply = await this.call(
      slot,
      (call) => ({
        type: 'open',
        call,
        room: id,
        storesThreads: this.hooks.storeThreads !== null,
        resolves: this.hooks.canResolve !== undefined,
        ...request,
      }),
      OPEN_TIMEOUT,
    ).catch((error: unknown) => {
      slot.post({ type: 'destroy', room: id })
      throw error
    })
    if (reply.type !== 'opened' || !reply.ok) {
      throw reply.type === 'opened' && reply.mismatch
        ? new StoredMismatch('The stored document does not match the editor schema.')
        : new Error('The room worker could not open the document.')
    }
    const room = new RemoteRoom(this, slot, id, request.document)
    slot.rooms.add(room)
    return room
  }

  receive(slot: Slot, message: FromWorker): void {
    switch (message.type) {
      case 'ready':
        return
      case 'opened':
      case 'flushed': {
        const waiting = slot.waiting.get(message.call)
        slot.waiting.delete(message.call)
        waiting?.resolve(message)
        return
      }
      case 'send':
        for (const peer of message.peers) {
          const outer = this.peers.get(peer)?.outer
          if (message.counted) outer?.sendCounted(message.data)
          else outer?.send(message.data)
        }
        return
      case 'close':
        this.peers.get(message.peer)?.outer.close(message.code, message.reason)
        return
      case 'crash':
        this.peers.get(message.peer)?.outer.crash()
        return
      case 'store':
        this.answer(slot, message.call, () => this.hooks.store(message.document, message.stored))
        return
      case 'storeThreads': {
        const store = this.hooks.storeThreads
        this.answer(slot, message.call, async () => {
          if (!store) throw new Error('Threads are not stored.')
          await store(message.document, message.threads)
        })
        return
      }
      case 'resolve': {
        const decide = this.hooks.canResolve
        this.answer(slot, message.call, async () => (decide ? decide(message.request) : false))
        return
      }
      case 'failed':
        this.hooks.report({
          type: 'failed',
          stage: message.stage,
          document: message.document,
          ...(message.userId === undefined ? {} : { userId: message.userId }),
        })
        return
    }
  }

  async close(): Promise<void> {
    this.closing = true
    await Promise.allSettled(this.slots.map((slot) => slot.stop()))
  }

  private answer(slot: Slot, call: number, run: () => Promise<unknown> | unknown): void {
    const asked = slot.worker
    const reply = (message: ToWorker): void => {
      if (slot.worker === asked && slot.alive) slot.post(message)
    }
    Promise.resolve()
      .then(run)
      .then(
        (value) => reply({ type: 'reply', call, ok: true, value }),
        () => reply({ type: 'reply', call, ok: false }),
      )
  }
}
