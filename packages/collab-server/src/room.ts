import { type CollabAccess, encodeMessage, MESSAGE } from '@viveeditor/collab/protocol'
import type { Thread } from '@viveeditor/ext-comments/threads'
import { writeUpdate } from 'y-protocols/sync'
import * as Y from 'yjs'
import {
  type AwarenessEntry,
  type AwarenessOwner,
  awarenessMessage,
  type ClientOwner,
  RoomAwareness,
} from './awareness.js'
import { contentHolds } from './content-rules.js'
import type { CollabGrant } from './grant.js'
import { Bucket, Buckets, burstBucket, burstBuckets, type CollabServerLimits } from './limits.js'
import { type HostedRoom, RoomSession, type SessionOuter } from './room-session.js'
import { type CanResolve, RoomThreads, type ThreadActor } from './threads.js'
import {
  fragmentFits,
  type UpdateChecker,
  type UpdateVerdict,
  type UpdateWriter,
} from './update-check.js'

export interface StoredDocument {
  state: Uint8Array
  epoch: string
  owners?: readonly ClientOwner[]
}

export interface Peer extends AwarenessOwner, ThreadActor {
  readonly access: CollabAccess
  send(message: Uint8Array): void
}

export interface RoomHooks {
  store(document: string, stored: StoredDocument): Promise<void>
  storeThreads: ((document: string, threads: Thread[]) => Promise<void>) | null
  canResolve: CanResolve | undefined
  failed(document: string, stage: 'store' | 'check' | 'resolve' | 'threads', userId?: string): void
}

export type Fit = 'ok' | 'full' | 'busy'

const FRAGMENT = 'default'
const REPORT_INTERVAL = 10_000
const REPORT_WALK = 4096
const REPORTED_USERS = 1024
const LOAD = Symbol('load')

const isEmptyVector = (vector: Uint8Array): boolean => vector.length === 1 && vector[0] === 0

export class Room implements HostedRoom {
  readonly doc: Y.Doc = new Y.Doc({ gc: true })
  readonly peers: Set<Peer> = new Set()
  readonly bytes: Bucket
  readonly userBytes: Buckets
  private readonly shares: Buckets
  private readonly overflow: Bucket
  private readonly reported = new Map<string, number>()
  readonly awareness: RoomAwareness = new RoomAwareness()
  readonly presence: Bucket
  readonly userPresence: Buckets
  readonly threads: RoomThreads | null
  joining = 0
  destroyed = false
  private size: number
  private measuredAt = 0
  private full: Uint8Array | null = null
  private seedOpen: boolean
  private seedHolder: Peer | null = null
  private readonly seedOffered = new WeakSet<Peer>()
  private seedTimer: ReturnType<typeof setTimeout> | null = null
  private storeTimer: ReturnType<typeof setTimeout> | null = null
  private dirtySince: number | null = null
  private docDirty = false
  private threadsDirty = false
  private queued = false
  private storing: Promise<void> = Promise.resolve()

  constructor(
    readonly name: string,
    readonly epoch: string,
    stored: Uint8Array | null,
    owners: readonly ClientOwner[],
    threads: readonly Thread[] | null,
    private readonly limits: CollabServerLimits,
    private readonly hooks: RoomHooks,
    private readonly checker: UpdateChecker,
  ) {
    this.bytes = burstBucket(limits.roomBytesBurst, limits.roomBytesPerSecond)
    this.userBytes = burstBuckets(limits.bytesBurst, limits.bytesPerSecond)
    this.overflow = burstBucket(limits.roomBytesBurst, limits.roomBytesPerSecond)
    this.shares = burstBuckets(
      limits.roomBytesBurst,
      limits.roomBytesPerSecond / limits.connectionsPerDocument,
    )
    this.presence = new Bucket(limits.roomAwarenessPerSecond, 1000)
    this.userPresence = new Buckets(limits.awarenessPerSecond, 1000)
    if (stored) Y.applyUpdate(this.doc, stored, LOAD)
    this.awareness.restore(owners)
    this.size = stored?.byteLength ?? 0
    this.seedOpen = stored === null
    this.doc.on('update', (update: Uint8Array, origin: unknown) => this.changed(update, origin))
    this.threads =
      threads && hooks.storeThreads
        ? new RoomThreads(name, threads, limits, {
            canResolve: hooks.canResolve,
            changed: () => this.markDirty('threads'),
            share: (message, except) => {
              for (const peer of this.peers) if (peer !== except) peer.send(message)
            },
            failed: (stage) => hooks.failed(name, stage),
          })
        : null
  }

  get peerCount(): number {
    return this.peers.size
  }

  open(outer: SessionOuter, grant: CollabGrant): RoomSession {
    const session = new RoomSession(this, outer, grant, this.limits)
    session.start()
    return session
  }

  get busy(): boolean {
    return this.peers.size > 0 || this.joining > 0
  }

  get dirty(): boolean {
    return this.dirtySince !== null || this.queued
  }

  get pending(): boolean {
    return this.doc.store.pendingStructs !== null || this.doc.store.pendingDs !== null
  }

  dropPending(): void {
    this.doc.store.pendingStructs = null
    this.doc.store.pendingDs = null
  }

  check(update: Uint8Array, writer: UpdateWriter): UpdateVerdict {
    return this.checker.check(this.doc, update, writer)
  }

  reportBrokenContent(
    parents: readonly (Y.XmlElement | Y.XmlFragment)[],
    userId: string,
    now: number = Date.now(),
  ): void {
    if ((this.reported.get(userId) ?? -Infinity) > now - REPORT_INTERVAL) return
    const budget = { left: REPORT_WALK }
    for (const parent of parents) {
      if (parent instanceof Y.XmlElement && parent._item?.deleted) continue
      const holds = contentHolds(this.checker, parent, budget)
      if (holds === null) return
      if (!holds) {
        if (this.reported.size >= REPORTED_USERS) this.reported.clear()
        this.reported.set(userId, now)
        this.hooks.failed(this.name, 'check', userId)
        return
      }
    }
  }

  takeBytes(userId: string, size: number, now: number = Date.now()): boolean {
    const share = this.shares.get(userId)
    if (!this.bytes.take(size, now)) {
      const writers = new Set<string>()
      for (const peer of this.peers) {
        if (peer.access === 'write' && peer.userId !== null) writers.add(peer.userId)
      }
      if (share.used(now) + size > this.bytes.capacity / Math.max(1, writers.size)) return false
      if (!this.overflow.take(size, now)) return false
    }
    share.drain(size, now)
    return true
  }

  fits(extra: number, structs: number, now: number = Date.now()): Fit {
    const max = this.limits.documentSize
    if (structs === 0) return 'ok'
    if (this.items() + structs > this.limits.documentItems) return 'full'
    if (this.size + extra <= max) return 'ok'
    if (now - this.measuredAt < this.limits.measureInterval) return 'busy'
    this.measure(now)
    return this.size + extra <= max ? 'ok' : 'full'
  }

  private items(): number {
    let count = 0
    for (const list of this.doc.store.clients.values()) count += list.length
    return count
  }

  accept(extra: number): void {
    this.size += extra
  }

  stateFor(vector: Uint8Array): Uint8Array {
    if (!isEmptyVector(vector)) return Y.encodeStateAsUpdate(this.doc, vector)
    this.full ??= Y.encodeStateAsUpdate(this.doc)
    return this.full
  }

  offerSeed(peer: Peer): boolean {
    if (!this.seedOpen || this.seedHolder || peer.access !== 'write') return false
    if (this.doc.getXmlFragment(FRAGMENT).length > 0) {
      this.closeSeed()
      return false
    }
    this.giveSeed(peer)
    return true
  }

  dropSeed(peer: Peer): void {
    if (this.seedHolder === peer) this.passSeed()
  }

  leave(peer: Peer): void {
    this.peers.delete(peer)
    this.dropSeed(peer)
    this.userBytes.sweep()
    this.shares.sweep()
    this.userPresence.sweep()
    this.shareAwareness(this.awareness.remove(peer), peer)
  }

  shareAwareness(entries: readonly AwarenessEntry[], from: Peer | null): void {
    if (entries.length === 0) return
    const message = awarenessMessage(entries)
    for (const peer of this.peers) {
      if (peer !== from) peer.send(message)
    }
  }

  flush(): Promise<void> {
    if (this.storeTimer) clearTimeout(this.storeTimer)
    this.storeTimer = null
    if (this.dirtySince === null || this.destroyed || this.queued) return this.storing
    this.dirtySince = null
    this.queued = true
    this.storing = this.storing.then(() => this.save())
    return this.storing
  }

  destroy(): void {
    this.destroyed = true
    this.threads?.stop()
    if (this.storeTimer) clearTimeout(this.storeTimer)
    if (this.seedTimer) clearTimeout(this.seedTimer)
    this.storeTimer = null
    this.seedTimer = null
    this.full = null
    this.peers.clear()
    this.doc.destroy()
  }

  private measure(now: number): Uint8Array {
    const state = Y.encodeStateAsUpdate(this.doc)
    this.size = state.byteLength
    this.measuredAt = now
    return state
  }

  private async save(): Promise<void> {
    this.queued = false
    const doc = this.docDirty
    const threads = this.threadsDirty
    this.docDirty = false
    this.threadsDirty = false
    if (doc) {
      const state = this.measure(Date.now())
      if (!fragmentFits(this.checker.schema, this.doc.getXmlFragment(FRAGMENT))) {
        this.hooks.failed(this.name, 'check')
      }
      const owners = this.awareness
        .owners()
        .filter(([clientId]) => this.doc.store.clients.has(clientId))
      await this.storePart('doc', () =>
        this.hooks.store(this.name, { state, epoch: this.epoch, owners }),
      )
    }
    const storeThreads = this.hooks.storeThreads
    if (threads && this.threads && storeThreads) {
      const list = this.threads.toJSON()
      await this.storePart('threads', () => storeThreads(this.name, list))
    }
  }

  private async storePart(part: 'doc' | 'threads', run: () => Promise<void>): Promise<void> {
    let reported = false
    const report = (): void => {
      if (reported) return
      reported = true
      this.hooks.failed(this.name, 'store')
    }
    const slow = setTimeout(report, this.limits.hookTimeout)
    try {
      await run()
    } catch {
      report()
      this.markDirty(part)
    } finally {
      clearTimeout(slow)
    }
  }

  private changed(update: Uint8Array, origin: unknown): void {
    if (origin === LOAD) return
    this.full = null
    const message = encodeMessage(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
    for (const peer of this.peers) {
      if (peer !== origin) peer.send(message)
    }
    if (this.seedOpen && this.doc.getXmlFragment(FRAGMENT).length > 0) this.closeSeed()
    this.markDirty('doc')
  }

  private markDirty(part: 'doc' | 'threads'): void {
    if (this.destroyed) return
    if (part === 'doc') this.docDirty = true
    else this.threadsDirty = true
    const now = Date.now()
    this.dirtySince ??= now
    if (this.storeTimer) clearTimeout(this.storeTimer)
    const wait = Math.min(this.limits.storeDelay, this.dirtySince + this.limits.storeMaxWait - now)
    this.storeTimer = setTimeout(() => void this.flush(), Math.max(0, wait))
  }

  private giveSeed(peer: Peer): void {
    this.seedHolder = peer
    this.seedOffered.add(peer)
    if (this.seedTimer) clearTimeout(this.seedTimer)
    this.seedTimer = setTimeout(() => this.passSeed(), this.limits.seedTimeout)
  }

  private passSeed(): void {
    if (this.seedTimer) clearTimeout(this.seedTimer)
    this.seedTimer = null
    this.seedHolder = null
    if (!this.seedOpen || this.destroyed) return
    if (this.doc.getXmlFragment(FRAGMENT).length > 0) {
      this.closeSeed()
      return
    }
    for (const peer of this.peers) {
      if (peer.access === 'write' && !this.seedOffered.has(peer)) {
        this.giveSeed(peer)
        peer.send(encodeMessage(MESSAGE.seed, () => undefined))
        return
      }
    }
  }

  private closeSeed(): void {
    this.seedOpen = false
    this.seedHolder = null
    if (this.seedTimer) clearTimeout(this.seedTimer)
    this.seedTimer = null
  }
}
