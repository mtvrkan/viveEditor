import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import {
  type AuthRequest,
  CLOSE,
  CLOSE_REASON,
  type CollabAccess,
  DOCUMENT_NAME,
  decodeAuth,
  ERROR,
  encodeJson,
  encodeMessage,
  FINGERPRINT,
  MESSAGE,
  PROTOCOL_VERSION,
  readJson,
} from '@viveeditor/collab/protocol'
import { isCommentId } from '@viveeditor/ext-comments/threads'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { WebSocket } from 'ws'
import { writeSyncStep1 } from 'y-protocols/sync'
import * as Y from 'yjs'
import { readAwareness } from './awareness.js'
import { type CollabGrant, checkGrant } from './grant.js'
import {
  Bucket,
  burstBucket,
  type CollabServerLimits,
  type Counter,
  type UserRooms,
  withTimeout,
} from './limits.js'
import { awarenessMessage, type Peer, type Room } from './room.js'

export const SERVER_ERROR = 1011
export const GOING_AWAY = 1001
const FRAME_OVERHEAD = 14
const CHUNK = 65_536
const CLOSING_ALLOWANCE = CHUNK + 1024
const SYNC_STEP2 = 1

export interface AuthenticateRequest {
  token: string
  document: string
  request: IncomingMessage
  reauth: boolean
}

export type CollabServerEvent =
  | { type: 'connected'; document: string; userId: string; access: CollabAccess }
  | { type: 'refused'; code: number; document: string | null }
  | { type: 'closed'; code: number; document: string | null; userId: string | null }
  | {
      type: 'failed'
      stage: 'authenticate' | 'load' | 'store' | 'check' | 'message' | 'resolve' | 'threads'
      document: string | null
    }

export interface Slot {
  readonly address: string
  pending: boolean
}

export interface ServerContext {
  readonly limits: CollabServerLimits
  readonly fingerprint: Promise<string>
  readonly users: Counter
  readonly userRooms: UserRooms
  readonly auth: { running: number }
  authenticate(request: AuthenticateRequest): unknown
  settle(slot: Slot): void
  attempt(address: string): boolean
  succeeded(address: string): void
  fail(address: string): void
  connects(userId: string): boolean
  adjust(document: string, userId: string, state: AccessState, since: number): AccessState | null
  join(document: string): Promise<Room>
  release(room: Room): void
  leave(room: Room, peer: Peer): void
  forget(connection: Connection): void
  report(event: CollabServerEvent): void
}

export interface AccessState {
  access: CollabAccess
  moderator: boolean
}

const stateOf = (grant: CollabGrant): AccessState => ({
  access: grant.access,
  moderator: grant.moderator === true,
})

export interface CollabTarget {
  document?: string
  userId?: string
}

type Asked = CollabGrant | 'denied' | 'error' | 'busy'

export class Connection implements Peer {
  document: string | null = null
  grant: CollabGrant | null = null
  private state: 'pending' | 'authenticating' | 'open' | 'closed' = 'pending'
  private room: Room | null = null
  private alive = true
  private code = 1005
  private received = 0
  private readonly messages: Bucket
  private readonly bytes: Bucket
  private readonly presence: Bucket
  private readonly comments: Bucket
  private readonly authTimer: ReturnType<typeof setTimeout>
  private readonly countBytes: (chunk: Buffer) => void
  private expiryTimer: ReturnType<typeof setTimeout> | null = null
  private lastStep1: number | null = null
  private lastReauth = 0
  private reauthing = false

  constructor(
    private readonly socket: WebSocket,
    private readonly raw: Duplex,
    private readonly request: IncomingMessage,
    private readonly slot: Slot,
    private readonly context: ServerContext,
  ) {
    const { limits } = context
    this.messages = new Bucket(limits.messagesPerSecond, 1000)
    this.bytes = burstBucket(limits.bytesBurst, limits.bytesPerSecond)
    this.presence = new Bucket(limits.awarenessPerSecond, 1000)
    this.comments = new Bucket(
      limits.threadsBurst,
      (limits.threadsBurst / limits.threadsPerSecond) * 1000,
    )
    this.authTimer = setTimeout(() => this.refuse(CLOSE.timeout), limits.authTimeout)
    this.countBytes = (chunk) => {
      this.received += chunk.byteLength
      if (this.received > this.intake()) this.overflow()
    }
    raw.on('data', this.countBytes)
    socket.binaryType = 'nodebuffer'
    socket.on('message', (data, isBinary) => this.receive(data, isBinary))
    socket.on('pong', () => {
      this.alive = true
    })
    socket.on('error', () => undefined)
    socket.on('close', (code) => this.closed(code))
  }

  get access(): CollabAccess {
    return this.grant?.access ?? 'read'
  }

  get userId(): string | null {
    return this.grant?.user.id ?? null
  }

  get present(): boolean {
    return this.state === 'open'
  }

  private get gone(): boolean {
    return this.state === 'closed'
  }

  matches(target: CollabTarget): boolean {
    return (
      this.state === 'open' &&
      (target.document === undefined || target.document === this.document) &&
      (target.userId === undefined || target.userId === this.grant?.user.id)
    )
  }

  send(message: Uint8Array): void {
    if (this.state !== 'open' || this.socket.readyState !== 1) return
    if (this.socket.bufferedAmount > this.context.limits.bufferedAmount) {
      this.close(CLOSE.tooMany)
      return
    }
    this.socket.send(message)
  }

  heartbeat(): void {
    if (!this.alive) {
      this.finish()
      this.socket.terminate()
      return
    }
    this.alive = false
    try {
      this.socket.ping()
    } catch {
      this.socket.terminate()
    }
  }

  setAccess(next: CollabAccess, moderator?: boolean): void {
    const grant = this.grant
    if (!grant) return
    const nextModerator = moderator ?? grant.moderator === true
    if (grant.access === next && (grant.moderator === true) === nextModerator) return
    this.grant = { ...grant, access: next, moderator: nextModerator }
    this.send(
      encodeMessage(MESSAGE.access, (encoder) => {
        encoding.writeVarString(encoder, next)
        encoding.writeVarUint(encoder, nextModerator ? 1 : 0)
      }),
    )
    if (next === 'read') this.room?.dropSeed(this)
  }

  close(code: number, reason?: string): void {
    if (this.state === 'closed') return
    this.code = code
    this.received = 0
    this.finish()
    this.socket.close(code, reason)
  }

  private refuse(code: number, document: string | null = null): void {
    if (this.state === 'closed') return
    this.context.report({ type: 'refused', code, document })
    this.close(code)
  }

  private intake(): number {
    const { limits } = this.context
    if (this.state === 'closed') return CLOSING_ALLOWANCE
    if (this.state !== 'open') return limits.authMessage + FRAME_OVERHEAD
    const largest =
      this.grant?.access === 'write'
        ? limits.message
        : Math.max(limits.authMessage, limits.awarenessMessage, limits.threadMessage)
    return largest + FRAME_OVERHEAD + CHUNK
  }

  private overflow(): void {
    if (this.state === 'closed') this.raw.destroy()
    else if (this.state === 'open') this.close(CLOSE.tooLarge)
    else this.refuse(CLOSE.tooLarge)
  }

  private tooLarge(reason: string): void {
    this.close(CLOSE.tooLarge, reason)
  }

  private crash(): void {
    this.context.report({ type: 'failed', stage: 'message', document: this.document })
    this.close(CLOSE.badMessage)
  }

  private receive(data: Buffer, isBinary: boolean): void {
    if (this.state === 'closed') return
    this.received = 0
    try {
      if (!isBinary || this.state === 'authenticating') this.refuse(CLOSE.badMessage)
      else if (this.state === 'pending') this.authenticate(data).catch(() => this.crash())
      else this.handle(data)
    } catch {
      this.crash()
    }
  }

  private readAuth(data: Buffer): AuthRequest | null {
    try {
      const decoder = decoding.createDecoder(data)
      if (decoding.readVarUint(decoder) !== MESSAGE.auth) return null
      const request = decodeAuth(decoder)
      const valid =
        request.protocol === PROTOCOL_VERSION &&
        FINGERPRINT.test(request.fingerprint) &&
        request.token !== ''
      return valid ? request : null
    } catch {
      return null
    }
  }

  private async authenticate(data: Buffer): Promise<void> {
    clearTimeout(this.authTimer)
    this.state = 'authenticating'
    const { limits, users } = this.context
    const { address } = this.slot
    if (data.byteLength > limits.authMessage) return this.refuse(CLOSE.tooLarge)
    const request = this.readAuth(data)
    if (!request) return this.refuse(CLOSE.badMessage)
    if (!DOCUMENT_NAME.test(request.document)) return this.refuse(CLOSE.forbidden)
    if (!this.context.attempt(address)) return this.refuse(CLOSE.tooMany)
    const since = Date.now()
    const asked = await this.ask(request.token, request.document, false)
    if (this.gone) return
    if (asked === 'busy') {
      this.context.succeeded(address)
      return this.refuse(CLOSE.tooMany, request.document)
    }
    if (asked === 'error') return this.refuse(SERVER_ERROR, request.document)
    const state =
      asked === 'denied'
        ? null
        : this.context.adjust(request.document, asked.user.id, stateOf(asked), since)
    if (asked === 'denied' || state === null) return this.refuse(CLOSE.forbidden, request.document)
    this.context.succeeded(address)
    const grant = { ...asked, ...state }
    if (request.fingerprint !== (await this.context.fingerprint)) {
      return this.refuse(CLOSE.schemaMismatch, request.document)
    }
    if (!this.context.connects(grant.user.id)) return this.refuse(CLOSE.tooMany, request.document)
    const room = await this.enter(request.document)
    if (!room) return
    if (
      users.get(grant.user.id) >= limits.connectionsPerUser ||
      !this.context.userRooms.fits(grant.user.id, request.document, limits.roomsPerUser) ||
      room.peers.size >= limits.connectionsPerDocument
    ) {
      this.context.release(room)
      return this.refuse(CLOSE.tooMany, request.document)
    }
    const final = this.context.adjust(request.document, grant.user.id, stateOf(grant), since)
    if (final === null) {
      this.context.release(room)
      return this.refuse(CLOSE.forbidden, request.document)
    }
    this.start(room, request.document, { ...grant, ...final })
  }

  private async enter(document: string): Promise<Room | null> {
    let room: Room
    try {
      room = await this.context.join(document)
    } catch (error) {
      const full = error instanceof RangeError
      if (!full) this.context.report({ type: 'failed', stage: 'load', document })
      this.refuse(full ? CLOSE.tooMany : SERVER_ERROR, document)
      return null
    }
    if (this.gone || room.destroyed) {
      this.context.release(room)
      this.refuse(SERVER_ERROR, document)
      return null
    }
    return room
  }

  private start(room: Room, document: string, grant: CollabGrant): void {
    this.document = document
    this.grant = grant
    this.room = room
    room.joining -= 1
    room.peers.add(this)
    this.context.users.add(grant.user.id)
    this.context.userRooms.add(grant.user.id, document)
    this.context.settle(this.slot)
    this.state = 'open'
    this.scheduleExpiry()
    this.send(
      encodeJson(MESSAGE.auth, {
        access: grant.access,
        user: grant.user,
        seed: room.offerSeed(this),
        epoch: room.epoch,
        expiresAt: grant.expiresAt,
        moderator: grant.moderator === true,
        limits: {
          message: this.context.limits.message,
          documentSize: this.context.limits.documentSize,
        },
      }),
    )
    if (grant.access === 'write') {
      this.send(encodeMessage(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, room.doc)))
    }
    const present = room.awareness.snapshot()
    if (present.length > 0) this.send(awarenessMessage(present))
    if (room.threads) this.send(room.threads.message())
    this.context.report({
      type: 'connected',
      document,
      userId: grant.user.id,
      access: grant.access,
    })
  }

  private async ask(token: string, document: string, reauth: boolean): Promise<Asked> {
    const { auth, limits } = this.context
    if (auth.running >= limits.authConcurrency) return 'busy'
    auth.running += 1
    let held = true
    const free = (): void => {
      if (!held) return
      held = false
      auth.running -= 1
    }
    const ceiling = setTimeout(free, limits.hookTimeout)
    const call = Promise.resolve().then(() =>
      this.context.authenticate({ token, document, request: this.request, reauth }),
    )
    call
      .finally(() => {
        clearTimeout(ceiling)
        free()
      })
      .catch(() => undefined)
    try {
      const result = await withTimeout(call, limits.authTimeout)
      if (result === null || result === undefined || result === false) return 'denied'
      const grant = checkGrant(result, Date.now(), limits.longestGrant)
      if (grant) return grant
      this.context.report({ type: 'failed', stage: 'authenticate', document })
      return 'denied'
    } catch {
      this.context.report({ type: 'failed', stage: 'authenticate', document })
      return 'error'
    }
  }

  private scheduleExpiry(): void {
    if (this.expiryTimer) clearTimeout(this.expiryTimer)
    const grant = this.grant
    if (!grant) return
    this.expiryTimer = setTimeout(
      () => this.close(CLOSE.unauthorized),
      Math.max(0, grant.expiresAt - Date.now()),
    )
  }

  private handle(data: Buffer): void {
    const now = Date.now()
    if (data.byteLength > this.bytes.capacity) {
      this.tooLarge(CLOSE_REASON.update)
      return
    }
    if (!this.messages.take(1, now) || !this.bytes.take(data.byteLength, now)) {
      this.close(CLOSE.tooMany)
      return
    }
    const decoder = decoding.createDecoder(data)
    switch (decoding.readVarUint(decoder)) {
      case MESSAGE.sync:
        this.sync(decoder, now)
        return
      case MESSAGE.reauth:
        this.reauth(decoding.readVarString(decoder), now).catch(() => this.crash())
        return
      case MESSAGE.seed:
        this.room?.dropSeed(this)
        return
      case MESSAGE.awareness:
        this.awareness(decoding.readVarUint8Array(decoder), now)
        return
      case MESSAGE.threads:
        this.threads(decoder, data.byteLength, now)
        return
      default:
        this.close(CLOSE.badMessage)
    }
  }

  private sync(decoder: decoding.Decoder, now: number): void {
    const room = this.room
    const grant = this.grant
    if (!room || !grant) return
    const kind = decoding.readVarUint(decoder)
    if (kind === 0) {
      if (this.lastStep1 !== null && now - this.lastStep1 < this.context.limits.syncInterval) {
        this.close(CLOSE.tooMany)
        return
      }
      this.lastStep1 = now
      const state = room.stateFor(decoding.readVarUint8Array(decoder))
      this.send(
        encodeMessage(MESSAGE.sync, (encoder) => {
          encoding.writeVarUint(encoder, SYNC_STEP2)
          encoding.writeVarUint8Array(encoder, state)
        }),
      )
      return
    }
    if (kind !== 1 && kind !== 2) {
      this.close(CLOSE.badMessage)
      return
    }
    const update = decoding.readVarUint8Array(decoder)
    if (grant.access !== 'write') {
      this.send(
        encodeMessage(MESSAGE.error, (encoder) => encoding.writeVarString(encoder, ERROR.readOnly)),
      )
      return
    }
    const size = update.byteLength
    const userBytes = room.userBytes.get(grant.user.id)
    if (size > userBytes.capacity || size > room.bytes.capacity) {
      this.tooLarge(CLOSE_REASON.update)
      return
    }
    if (!userBytes.take(size, now) || !room.bytes.take(size, now)) {
      this.close(CLOSE.tooMany)
      return
    }
    let trimmed: Uint8Array
    try {
      trimmed = Y.diffUpdate(update, Y.encodeStateVector(room.doc))
    } catch {
      this.close(CLOSE.invalidUpdate)
      return
    }
    const writer = {
      id: grant.user.id,
      name: grant.user.name,
      heldBy: (client: number) => room.awareness.heldBy(client, now),
    }
    const verdict = room.check(trimmed, writer)
    if (!verdict.ok) {
      if (verdict.tooLarge) this.tooLarge(CLOSE_REASON.update)
      else this.close(CLOSE.invalidUpdate)
      return
    }
    const fit = room.fits(trimmed.byteLength, verdict.structs, now)
    if (fit === 'full') this.tooLarge(CLOSE_REASON.document)
    else if (fit === 'busy') this.close(CLOSE.tooMany)
    if (fit !== 'ok') return
    room.accept(trimmed.byteLength)
    Y.applyUpdate(room.doc, trimmed, this)
    room.awareness.wrote(verdict.clients, grant.user.id)
    if (room.pending) {
      room.dropPending()
      this.close(CLOSE.invalidUpdate)
    }
  }

  private awareness(update: Uint8Array, now: number): void {
    const room = this.room
    const grant = this.grant
    if (!room || !grant) return
    const { limits } = this.context
    if (!this.presence.take(1, now)) {
      this.close(CLOSE.tooMany)
      return
    }
    if (update.byteLength > limits.awarenessMessage) {
      this.close(CLOSE.tooLarge)
      return
    }
    const result = room.awareness.apply(
      this,
      grant.user,
      readAwareness(update, limits.clientIds),
      limits.clientIds,
    )
    if ('refused' in result) {
      this.close(CLOSE.badMessage)
      return
    }
    const removed = result.accepted.filter((entry) => entry.state === null)
    const states = result.accepted.filter((entry) => entry.state !== null)
    room.shareAwareness(removed, this)
    if (
      states.length > 0 &&
      room.userPresence.get(grant.user.id).take(1, now) &&
      room.presence.take(1, now)
    ) {
      room.shareAwareness(states, this)
    }
  }

  private threads(decoder: decoding.Decoder, size: number, now: number): void {
    const room = this.room
    if (!room || !this.grant) return
    if (size > this.context.limits.threadMessage) {
      this.close(CLOSE.tooLarge)
      return
    }
    const message = readJson(decoder)
    const opId = (message as { opId?: unknown } | null)?.opId
    if (typeof message !== 'object' || message === null || !isCommentId(opId)) {
      this.close(CLOSE.badMessage)
      return
    }
    const reject = (reason: string): void =>
      this.send(encodeJson(MESSAGE.threads, { type: 'reject', opId, reason }))
    if (!room.threads) reject('disabled')
    else if (this.grant.access !== 'write') reject(ERROR.readOnly)
    else if (!this.comments.take(1, now)) reject('busy')
    else room.threads.submit(this, opId, (message as { action?: unknown }).action)
  }

  private async reauth(token: string, now: number): Promise<void> {
    const { limits } = this.context
    if (this.reauthing || now - this.lastReauth < limits.reauthInterval) {
      this.close(CLOSE.tooMany)
      return
    }
    const document = this.document
    if (token === '' || token.length > limits.authMessage || !document) {
      this.close(CLOSE.badMessage)
      return
    }
    this.reauthing = true
    this.lastReauth = now
    const asked = await this.ask(token, document, true)
    this.reauthing = false
    const current = this.grant
    if (this.state !== 'open' || !current || asked === 'busy') return
    if (asked === 'error') {
      this.context.fail(this.slot.address)
      return
    }
    const state =
      asked === 'denied' || asked.user.id !== current.user.id
        ? null
        : this.context.adjust(document, asked.user.id, stateOf(asked), now)
    if (asked === 'denied' || state === null) {
      this.context.fail(this.slot.address)
      this.refuse(CLOSE.forbidden, document)
      return
    }
    const next: AccessState = {
      access: current.access === 'read' ? 'read' : state.access,
      moderator: current.moderator === true && state.moderator,
    }
    this.setAccess(next.access, next.moderator)
    this.grant = { ...asked, ...next }
    this.scheduleExpiry()
  }

  private finish(): void {
    if (this.state === 'closed') return
    const wasOpen = this.state === 'open'
    this.state = 'closed'
    clearTimeout(this.authTimer)
    if (this.expiryTimer) clearTimeout(this.expiryTimer)
    this.expiryTimer = null
    this.context.settle(this.slot)
    if (wasOpen && this.grant) {
      this.context.users.remove(this.grant.user.id)
      if (this.document) this.context.userRooms.remove(this.grant.user.id, this.document)
    }
    if (this.room) this.context.leave(this.room, this)
    this.room = null
    this.context.forget(this)
  }

  private closed(code: number): void {
    const wasClosed = this.state === 'closed'
    this.finish()
    this.context.report({
      type: 'closed',
      code: wasClosed ? this.code : code,
      document: this.document,
      userId: this.grant?.user.id ?? null,
    })
  }
}
