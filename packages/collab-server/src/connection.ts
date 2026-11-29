import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import {
  type AuthRequest,
  CLOSE,
  CLOSE_REASON,
  type CollabAccess,
  DOCUMENT_NAME,
  decodeAuth,
  encodeMessage,
  FINGERPRINT,
  MESSAGE,
  PROTOCOL_VERSION,
} from '@viveeditor/collab/protocol'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { WebSocket } from 'ws'
import { type CollabGrant, checkGrant } from './grant.js'
import {
  Bucket,
  burstBucket,
  type CollabServerLimits,
  type Counter,
  type UserRooms,
  withTimeout,
} from './limits.js'
import type { HostedRoom, SessionLink, SessionOuter } from './room-session.js'

export const SERVER_ERROR = 1011
export const GOING_AWAY = 1001
const FRAME_OVERHEAD = 14
const CHUNK = 65_536
const CLOSING_ALLOWANCE = CHUNK + 1024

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
      stage:
        | 'authenticate'
        | 'load'
        | 'store'
        | 'check'
        | 'message'
        | 'resolve'
        | 'threads'
        | 'worker'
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
  outgoing(userId: string, bytes: number): boolean
  adjust(document: string, userId: string, state: AccessState, since: number): AccessState | null
  join(document: string): Promise<HostedRoom>
  release(room: HostedRoom): void
  leave(room: HostedRoom, session: SessionLink): void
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

export class Connection implements SessionOuter {
  document: string | null = null
  grant: CollabGrant | null = null
  private state: 'pending' | 'authenticating' | 'open' | 'closed' = 'pending'
  private room: HostedRoom | null = null
  private session: SessionLink | null = null
  private alive = true
  private code = 1005
  private received = 0
  private readonly messages: Bucket
  private readonly bytes: Bucket
  private readonly authTimer: ReturnType<typeof setTimeout>
  private readonly countBytes: (chunk: Buffer) => void
  private expiryTimer: ReturnType<typeof setTimeout> | null = null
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

  sendCounted(message: Uint8Array): void {
    if (this.state !== 'open') return
    if (!this.grant || !this.context.outgoing(this.grant.user.id, message.byteLength)) {
      this.close(CLOSE.tooMany)
      return
    }
    this.send(message)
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
    this.session?.setAccess(this.grant)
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

  crash(): void {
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
      room.peerCount >= limits.connectionsPerDocument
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

  private async enter(document: string): Promise<HostedRoom | null> {
    let room: HostedRoom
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

  private start(room: HostedRoom, document: string, grant: CollabGrant): void {
    this.document = document
    this.grant = grant
    this.room = room
    room.joining -= 1
    this.context.users.add(grant.user.id)
    this.context.userRooms.add(grant.user.id, document)
    this.context.settle(this.slot)
    this.state = 'open'
    this.scheduleExpiry()
    this.session = room.open(this, grant)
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
    if (decoding.readVarUint(decoder) === MESSAGE.reauth) {
      this.reauth(decoding.readVarString(decoder), now).catch(() => this.crash())
      return
    }
    this.session?.receive(data, now)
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
    this.session?.setAccess(this.grant)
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
    if (this.room && this.session) this.context.leave(this.room, this.session)
    this.room = null
    this.session = null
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
