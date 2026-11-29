import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import {
  CLOSE,
  CLOSE_REASON,
  type CollabAccess,
  encodeMessage,
  MESSAGE,
} from '@viveeditor/collab/protocol'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { WebSocket } from 'ws'
import type { CollabGrant } from './grant.js'
import {
  Bucket,
  burstBucket,
  type CollabServerLimits,
  type Counter,
  type UserRooms,
} from './limits.js'
import type { HostedRoom, SessionLink, SessionOuter } from './room-session.js'
import { type AccessState, Reauth, type SignInPort, signIn } from './sign-in.js'

export type { AccessState } from './sign-in.js'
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
      userId?: string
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

export interface CollabTarget {
  document?: string
  userId?: string
}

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
  private readonly reauth = new Reauth()
  private readonly port: SignInPort

  constructor(
    private readonly socket: WebSocket,
    private readonly raw: Duplex,
    request: IncomingMessage,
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
    this.port = {
      context,
      request,
      address: slot.address,
      isGone: () => this.gone,
      isOpen: () => this.state === 'open',
      document: () => this.document,
      grant: () => this.grant,
      refuse: (code, document) => this.refuse(code, document),
      close: (code) => this.close(code),
      start: (room, document, grant) => this.start(room, document, grant),
      regrant: (next, asked) => {
        this.setAccess(next.access, next.moderator)
        this.grant = { ...asked, ...next }
        this.session?.setAccess(this.grant)
        this.scheduleExpiry()
      },
    }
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

  private async authenticate(data: Buffer): Promise<void> {
    clearTimeout(this.authTimer)
    this.state = 'authenticating'
    await signIn(this.port, data)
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
      this.reauth.run(this.port, decoding.readVarString(decoder), now).catch(() => this.crash())
      return
    }
    this.session?.receive(data, now)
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
