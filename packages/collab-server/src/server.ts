import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { CLOSE, type CollabAccess } from '@viveeditor/collab/protocol'
import { createSchema, type Extension, schemaFingerprint } from '@viveeditor/core'
import { cleanAuthor, type Thread } from '@viveeditor/ext-comments/threads'
import { WebSocketServer } from 'ws'
import * as Y from 'yjs'
import type { ClientOwner } from './awareness.js'
import {
  type AuthenticateRequest,
  type CollabServerEvent,
  type CollabTarget,
  Connection,
  GOING_AWAY,
  type ServerContext,
  type Slot,
} from './connection.js'
import type { CollabGrant } from './grant.js'
import {
  addressKey,
  Buckets,
  type CollabServerLimits,
  Counter,
  mergeLimits,
  UserRooms,
  withTimeout,
} from './limits.js'
import { Room, type StoredDocument } from './room.js'
import type { HostedRoom, SessionLink } from './room-session.js'
import { type CanResolve, readStoredThreads } from './threads.js'
import { UpdateChecker } from './update-check.js'
import { RoomPool, StoredMismatch } from './worker-host.js'
import type { CollabWorkers, OpenRequest } from './worker-protocol.js'

export interface CollabServerOptions {
  authenticate(
    request: AuthenticateRequest,
  ): Promise<CollabGrant | null | undefined> | CollabGrant | null | undefined
  load(document: string): Promise<StoredDocument | null> | StoredDocument | null
  store(document: string, stored: StoredDocument): Promise<void> | void
  loadThreads?(document: string): Promise<unknown> | unknown
  storeThreads?(document: string, threads: Thread[]): Promise<void> | void
  canResolve?: CanResolve
  origins: readonly string[]
  allowMissingOrigin?: boolean
  extensions: readonly Extension[]
  limits?: Partial<CollabServerLimits>
  address?: (request: IncomingMessage) => string
  onEvent?: (event: CollabServerEvent) => void
  workers?: CollabWorkers
}

export interface CollabServer {
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void
  revoke(target: CollabTarget): number
  setAccess(target: CollabTarget, access: CollabAccess, options?: AccessOptions): number
  close(): Promise<void>
}

const EPOCH = /^[A-Za-z0-9_-]{1,128}$/
const STATUS: Record<number, string> = {
  403: 'Forbidden',
  429: 'Too Many Requests',
  503: 'Service Unavailable',
}

function refuse(socket: Duplex, status: number): void {
  if (socket.writable) {
    socket.write(
      `HTTP/1.1 ${status} ${STATUS[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    )
  }
  socket.destroy()
}

const MAX_CLIENT = 0xffffffff

function isOwner(value: unknown): value is ClientOwner {
  if (!Array.isArray(value) || value.length !== 2) return false
  const [clientId, userId] = value as unknown[]
  return (
    Number.isInteger(clientId) &&
    (clientId as number) >= 0 &&
    (clientId as number) <= MAX_CLIENT &&
    typeof userId === 'string' &&
    cleanAuthor({ id: userId, name: '-' })?.id === userId
  )
}

function checkStored(value: unknown, most: number): StoredDocument | null {
  if (value === null || value === undefined) return null
  const { state, epoch, owners = [] } = value as Partial<StoredDocument>
  if (!(state instanceof Uint8Array) || typeof epoch !== 'string' || !EPOCH.test(epoch)) {
    throw new TypeError('load() must return { state: Uint8Array, epoch } or null.')
  }
  if (!Array.isArray(owners) || owners.length > most || !owners.every(isOwner)) {
    throw new TypeError('load() returned owners that are not [clientId, userId] pairs.')
  }
  return { state, epoch, owners }
}

function checkOptions(options: CollabServerOptions): void {
  for (const name of ['authenticate', 'load', 'store'] as const) {
    if (typeof options[name] !== 'function') {
      throw new TypeError(`createCollabServer needs ${name}().`)
    }
  }
  if (
    !Array.isArray(options.origins) ||
    options.origins.length === 0 ||
    !options.origins.every((origin) => typeof origin === 'string' && origin !== '')
  ) {
    throw new TypeError('createCollabServer needs the list of allowed origins.')
  }
  const threadHooks = [options.loadThreads, options.storeThreads]
  if (threadHooks.some((hook) => hook !== undefined && typeof hook !== 'function')) {
    throw new TypeError('loadThreads and storeThreads must be functions.')
  }
  if ((options.loadThreads === undefined) !== (options.storeThreads === undefined)) {
    throw new TypeError(
      'createCollabServer needs both loadThreads() and storeThreads(), or neither.',
    )
  }
  if (options.canResolve !== undefined && typeof options.canResolve !== 'function') {
    throw new TypeError('canResolve must be a function.')
  }
  if (!Array.isArray(options.extensions) || options.extensions.length === 0) {
    throw new TypeError('createCollabServer needs the editor extensions.')
  }
}

interface Change {
  at: number
  target: CollabTarget
  access: CollabAccess | null
  moderator: boolean | undefined
}

export interface AccessOptions {
  moderator?: boolean
}

const matchesTarget = (target: CollabTarget, document: string, userId: string): boolean =>
  (target.document === undefined || target.document === document) &&
  (target.userId === undefined || target.userId === userId)

function checkTarget(target: CollabTarget): void {
  if (target.document === undefined && target.userId === undefined) {
    throw new TypeError('Name a document, a user id or both.')
  }
}

export function createCollabServer(options: CollabServerOptions): CollabServer {
  checkOptions(options)
  const limits = mergeLimits(options.limits)
  const origins = new Set(options.origins)
  const schema = createSchema(options.extensions)
  const fingerprint = schemaFingerprint(schema)
  const checker = new UpdateChecker(schema, limits)
  const sockets = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: limits.message,
    maxPendingAutoPongs: 8,
    closeTimeout: 5000,
  })
  const connections = new Set<Connection>()
  const rooms = new Map<string, HostedRoom>()
  const loading = new Map<string, Promise<HostedRoom>>()
  const addresses = new Counter()
  const pendingByAddress = new Counter()
  const failures = new Buckets(limits.failuresPerMinute, 60_000)
  const addressConnects = new Buckets(limits.connectsPerMinute, 60_000)
  const userConnects = new Buckets(limits.connectsPerMinute, 60_000)
  const userOutgoing = new Buckets(limits.outgoingBytes, 60_000)
  const changes: Change[] = []
  let closed = false

  const report = (event: CollabServerEvent): void => {
    try {
      options.onEvent?.(event)
    } catch {
      return
    }
  }

  const { loadThreads, storeThreads } = options
  const hooks = {
    store: (document: string, stored: StoredDocument) =>
      Promise.resolve().then(() => options.store(document, stored)),
    storeThreads: storeThreads
      ? (document: string, threads: Thread[]) =>
          Promise.resolve().then(() => storeThreads(document, threads))
      : null,
    canResolve: options.canResolve,
    failed: (document: string, stage: 'store' | 'check' | 'resolve' | 'threads', userId?: string) =>
      report({ type: 'failed', stage, document, ...(userId === undefined ? {} : { userId }) }),
  }

  const mismatch = (document: string): TypeError => {
    report({ type: 'failed', stage: 'check', document })
    return new TypeError('The stored document does not match the editor schema.')
  }

  const openLocal = (request: OpenRequest): HostedRoom => {
    if (request.state && !checker.check(new Y.Doc(), request.state, null).ok) {
      throw mismatch(request.document)
    }
    return new Room(
      request.document,
      request.epoch,
      request.state,
      request.owners,
      request.threads,
      limits,
      hooks,
      checker,
    )
  }

  const pool = options.workers
    ? new RoomPool(options.workers, limits, fingerprint, {
        store: hooks.store,
        storeThreads: hooks.storeThreads,
        canResolve: options.canResolve,
        report,
      })
    : null

  const openRemote = async (request: OpenRequest): Promise<HostedRoom> => {
    if (!pool) throw new Error('No room workers.')
    try {
      return await pool.open(request)
    } catch (error) {
      if (error instanceof StoredMismatch) throw mismatch(request.document)
      throw error
    }
  }

  const unload = (room: HostedRoom): void => {
    if (room.busy) return
    void room.flush().then(() => {
      if (room.busy || rooms.get(room.name) !== room) return
      if (room.dirty && !closed) {
        setTimeout(() => unload(room), limits.storeDelay).unref()
        return
      }
      rooms.delete(room.name)
      room.destroy()
    })
  }

  const reserve = (room: HostedRoom): HostedRoom => {
    room.joining += 1
    return room
  }

  const join = (document: string): Promise<HostedRoom> => {
    const existing = rooms.get(document)
    if (existing && !existing.destroyed) return Promise.resolve(reserve(existing))
    const running = loading.get(document)
    if (running) return running.then(reserve)
    if (closed || rooms.size + loading.size >= limits.rooms) {
      return Promise.reject(new RangeError('Too many open documents.'))
    }
    const load = withTimeout(
      Promise.all([
        Promise.resolve().then(() => options.load(document)),
        loadThreads ? Promise.resolve().then(() => loadThreads(document)) : null,
      ]),
      limits.hookTimeout,
    )
      .then(async ([value, threadValue]) => {
        const stored = checkStored(value, limits.documentItems)
        const threads = loadThreads ? readStoredThreads(threadValue) : null
        if (closed) throw new RangeError('The server is closing.')
        const request = {
          document,
          epoch: stored?.epoch ?? randomUUID(),
          state: stored?.state ?? null,
          owners: stored?.owners ?? [],
          threads,
        }
        const room = pool ? await openRemote(request) : openLocal(request)
        rooms.set(document, room)
        return room
      })
      .finally(() => loading.delete(document))
    loading.set(document, load)
    return load.then(reserve)
  }

  const prune = (now: number): void => {
    while (changes[0] && now - changes[0].at > limits.authTimeout + limits.hookTimeout + 1000)
      changes.shift()
  }

  const remember = (
    target: CollabTarget,
    access: CollabAccess | null,
    moderator: boolean | undefined,
  ): void => {
    const now = Date.now()
    prune(now)
    changes.push({ at: now, target: { ...target }, access, moderator })
  }

  const context: ServerContext = {
    limits,
    fingerprint,
    users: new Counter(),
    userRooms: new UserRooms(),
    auth: { running: 0 },
    authenticate: (request: AuthenticateRequest) => options.authenticate(request),
    settle(slot: Slot) {
      if (!slot.pending) return
      slot.pending = false
      pendingByAddress.remove(slot.address)
    },
    attempt: (address: string) => failures.get(address).take(1),
    succeeded: (address: string) => failures.get(address).give(1),
    fail: (address: string) => {
      failures.get(address).take(1)
    },
    connects: (userId: string) => userConnects.get(userId).take(1),
    outgoing: (userId: string, bytes: number) => userOutgoing.get(userId).take(bytes),
    adjust(document, userId, state, since) {
      const next = { ...state }
      for (const change of changes) {
        if (change.at < since || !matchesTarget(change.target, document, userId)) continue
        if (change.access === null) return null
        next.access = change.access
        if (change.moderator !== undefined) next.moderator = change.moderator
      }
      return next
    },
    join,
    release(room: HostedRoom) {
      room.joining -= 1
      unload(room)
    },
    leave(room: HostedRoom, session: SessionLink) {
      session.leave()
      unload(room)
    },
    forget: (connection: Connection) => connections.delete(connection),
    report,
  }

  const heartbeat = setInterval(() => {
    for (const connection of [...connections]) connection.heartbeat()
    const now = Date.now()
    failures.sweep(now)
    addressConnects.sweep(now)
    userConnects.sweep(now)
    userOutgoing.sweep(now)
    prune(now)
  }, limits.pingInterval)
  heartbeat.unref()

  const matching = (target: CollabTarget): Connection[] => {
    checkTarget(target)
    return [...connections].filter((connection) => connection.matches(target))
  }

  const addressOf = (request: IncomingMessage): string | null => {
    try {
      return options.address
        ? addressKey(options.address(request))
        : addressKey(request.socket.remoteAddress ?? '')
    } catch {
      return null
    }
  }

  return {
    handleUpgrade(request, socket, head) {
      if (socket.destroyed || !socket.readable || !socket.writable) {
        socket.destroy()
        return
      }
      if (closed) return refuse(socket, 503)
      const origin = request.headers.origin
      const allowed =
        origin === undefined ? options.allowMissingOrigin === true : origins.has(origin)
      const address = allowed ? addressOf(request) : null
      if (address === null) return refuse(socket, 403)
      if (addresses.total >= limits.connections) return refuse(socket, 503)
      if (
        pendingByAddress.total >= limits.pending ||
        pendingByAddress.get(address) >= limits.pendingPerAddress ||
        addresses.get(address) >= limits.connectionsPerAddress ||
        !addressConnects.get(address).take(1)
      ) {
        return refuse(socket, 429)
      }
      const slot: Slot = { address, pending: true }
      pendingByAddress.add(address)
      addresses.add(address)
      socket.once('close', () => {
        context.settle(slot)
        addresses.remove(address)
      })
      sockets.handleUpgrade(request, socket, head, (websocket) => {
        if (closed) {
          websocket.close(GOING_AWAY)
          return
        }
        connections.add(new Connection(websocket, socket, request, slot, context))
      })
    },
    revoke(target) {
      const found = matching(target)
      remember(target, null, undefined)
      for (const connection of found) connection.close(CLOSE.forbidden)
      return found.length
    },
    setAccess(target, access, options = {}) {
      if (access !== 'read' && access !== 'write') throw new TypeError('Access is read or write.')
      const { moderator } = options
      if (moderator !== undefined && typeof moderator !== 'boolean') {
        throw new TypeError('moderator must be true or false.')
      }
      const found = matching(target)
      remember(target, access, moderator)
      for (const connection of found) connection.setAccess(access, moderator)
      return found.length
    },
    async close() {
      if (closed) return
      closed = true
      clearInterval(heartbeat)
      for (const connection of [...connections]) connection.close(GOING_AWAY)
      await Promise.allSettled([...loading.values()])
      await Promise.allSettled(
        [...rooms.values()].map((room) => withTimeout(room.flush(), limits.hookTimeout)),
      )
      for (const room of rooms.values()) room.destroy()
      rooms.clear()
      await pool?.close()
      sockets.close()
    },
  }
}
