import type { IncomingMessage } from 'node:http'
import {
  type AuthRequest,
  CLOSE,
  type CollabAccess,
  DOCUMENT_NAME,
  decodeAuth,
  FINGERPRINT,
  MESSAGE,
  PROTOCOL_VERSION,
} from '@viveeditor/collab/protocol'
import * as decoding from 'lib0/decoding'
import type { ServerContext } from './connection.js'
import { type CollabGrant, checkGrant } from './grant.js'
import { withTimeout } from './limits.js'
import type { HostedRoom } from './room-session.js'

const SERVER_ERROR = 1011

export interface AccessState {
  access: CollabAccess
  moderator: boolean
}

const stateOf = (grant: CollabGrant): AccessState => ({
  access: grant.access,
  moderator: grant.moderator === true,
})

type Asked = CollabGrant | 'denied' | 'error' | 'busy'

export interface SignInPort {
  readonly context: ServerContext
  readonly request: IncomingMessage
  readonly address: string
  isGone(): boolean
  isOpen(): boolean
  document(): string | null
  grant(): CollabGrant | null
  refuse(code: number, document?: string | null): void
  close(code: number): void
  start(room: HostedRoom, document: string, grant: CollabGrant): void
  regrant(next: AccessState, asked: CollabGrant): void
}

function readAuth(data: Buffer): AuthRequest | null {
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

export async function signIn(port: SignInPort, data: Buffer): Promise<void> {
  const { context, address } = port
  const { limits, users } = context
  if (data.byteLength > limits.authMessage) return port.refuse(CLOSE.tooLarge)
  const request = readAuth(data)
  if (!request) return port.refuse(CLOSE.badMessage)
  if (!DOCUMENT_NAME.test(request.document)) return port.refuse(CLOSE.forbidden)
  if (!context.attempt(address)) return port.refuse(CLOSE.tooMany)
  const since = Date.now()
  const asked = await ask(port, request.token, request.document, false)
  if (port.isGone()) return
  if (asked === 'busy') {
    context.succeeded(address)
    return port.refuse(CLOSE.tooMany, request.document)
  }
  if (asked === 'error') return port.refuse(SERVER_ERROR, request.document)
  const state =
    asked === 'denied'
      ? null
      : context.adjust(request.document, asked.user.id, stateOf(asked), since)
  if (asked === 'denied' || state === null) return port.refuse(CLOSE.forbidden, request.document)
  context.succeeded(address)
  const grant = { ...asked, ...state }
  const fingerprint = await context.fingerprint
  if (port.isGone()) return
  if (request.fingerprint !== fingerprint) {
    return port.refuse(CLOSE.schemaMismatch, request.document)
  }
  if (!context.connects(grant.user.id)) return port.refuse(CLOSE.tooMany, request.document)
  const room = await enter(port, request.document)
  if (!room) return
  if (
    users.get(grant.user.id) >= limits.connectionsPerUser ||
    !context.userRooms.fits(grant.user.id, request.document, limits.roomsPerUser) ||
    room.peerCount >= limits.connectionsPerDocument
  ) {
    context.release(room)
    return port.refuse(CLOSE.tooMany, request.document)
  }
  const final = context.adjust(request.document, grant.user.id, stateOf(grant), since)
  if (final === null) {
    context.release(room)
    return port.refuse(CLOSE.forbidden, request.document)
  }
  port.start(room, request.document, { ...grant, ...final })
}

async function enter(port: SignInPort, document: string): Promise<HostedRoom | null> {
  const { context } = port
  let room: HostedRoom
  try {
    room = await context.join(document)
  } catch (error) {
    const full = error instanceof RangeError
    if (!full) context.report({ type: 'failed', stage: 'load', document })
    port.refuse(full ? CLOSE.tooMany : SERVER_ERROR, document)
    return null
  }
  if (port.isGone() || room.destroyed) {
    context.release(room)
    port.refuse(SERVER_ERROR, document)
    return null
  }
  return room
}

async function ask(
  port: SignInPort,
  token: string,
  document: string,
  reauth: boolean,
): Promise<Asked> {
  const { context } = port
  const { auth, limits } = context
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
    context.authenticate({ token, document, request: port.request, reauth }),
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
    context.report({ type: 'failed', stage: 'authenticate', document })
    return 'denied'
  } catch {
    context.report({ type: 'failed', stage: 'authenticate', document })
    return 'error'
  }
}

export class Reauth {
  private last = 0
  private running = false

  async run(port: SignInPort, token: string, now: number): Promise<void> {
    const { context } = port
    const { limits } = context
    if (this.running || now - this.last < limits.reauthInterval) {
      port.close(CLOSE.tooMany)
      return
    }
    const document = port.document()
    if (token === '' || token.length > limits.authMessage || !document) {
      port.close(CLOSE.badMessage)
      return
    }
    this.running = true
    this.last = now
    const asked = await ask(port, token, document, true)
    this.running = false
    const current = port.grant()
    if (!port.isOpen() || !current || asked === 'busy') return
    if (asked === 'error') {
      context.fail(port.address)
      return
    }
    const state =
      asked === 'denied' || asked.user.id !== current.user.id
        ? null
        : context.adjust(document, asked.user.id, stateOf(asked), now)
    if (asked === 'denied' || state === null) {
      context.fail(port.address)
      port.refuse(CLOSE.forbidden, document)
      return
    }
    const next: AccessState = {
      access: current.access === 'read' ? 'read' : state.access,
      moderator: current.moderator === true && state.moderator,
    }
    port.regrant(next, asked)
  }
}
