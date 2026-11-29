import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'

export const PROTOCOL_VERSION = 1

export interface MessageTypes {
  readonly sync: 0
  readonly awareness: 1
  readonly auth: 2
  readonly reauth: 3
  readonly access: 4
  readonly threads: 5
  readonly error: 6
  readonly seed: 7
}

export interface CloseCodes {
  readonly badMessage: 4400
  readonly unauthorized: 4401
  readonly forbidden: 4403
  readonly timeout: 4408
  readonly schemaMismatch: 4409
  readonly tooLarge: 4413
  readonly invalidUpdate: 4422
  readonly tooMany: 4429
}

export const MESSAGE: MessageTypes = Object.freeze({
  sync: 0,
  awareness: 1,
  auth: 2,
  reauth: 3,
  access: 4,
  threads: 5,
  error: 6,
  seed: 7,
})

export type MessageType = MessageTypes[keyof MessageTypes]

export const CLOSE: CloseCodes = Object.freeze({
  badMessage: 4400,
  unauthorized: 4401,
  forbidden: 4403,
  timeout: 4408,
  schemaMismatch: 4409,
  tooLarge: 4413,
  invalidUpdate: 4422,
  tooMany: 4429,
})

export const RETRY_CLOSE_CODES: ReadonlySet<number> = new Set([
  CLOSE.unauthorized,
  CLOSE.timeout,
  CLOSE.tooMany,
])

export const MESSAGE_TOO_BIG = 1009

export interface CloseReasons {
  readonly update: 'update'
  readonly document: 'document'
}

export const CLOSE_REASON: CloseReasons = Object.freeze({ update: 'update', document: 'document' })

export interface ErrorCodes {
  readonly readOnly: 'read-only'
}

export const ERROR: ErrorCodes = Object.freeze({ readOnly: 'read-only' })

export type CollabAccess = 'read' | 'write'

export interface CollabUser {
  id: string
  name: string
  color: string
}

export interface AuthRequest {
  protocol: number
  token: string
  document: string
  fingerprint: string
}

export interface ServerLimits {
  message: number
  documentSize: number
}

export interface AuthResult {
  access: CollabAccess
  user: CollabUser
  seed: boolean
  epoch: string
  expiresAt: number
  moderator?: boolean
  limits?: ServerLimits
}

export type ThreadRejectReason =
  | 'read-only'
  | 'disabled'
  | 'invalid'
  | 'exists'
  | 'missing'
  | 'forbidden'
  | 'full'
  | 'busy'

export type ServerThreadsMessage =
  | { type: 'threads'; threads: unknown }
  | { type: 'action'; action: unknown; opId?: string }
  | { type: 'reject'; opId: string; reason: ThreadRejectReason }

export interface ClientThreadsMessage {
  opId: string
  action: unknown
}

export const DOCUMENT_NAME: RegExp = /^[A-Za-z0-9_-]{1,128}$/
export const FINGERPRINT: RegExp = /^[0-9a-f]{64}$/
export const COLOR: RegExp = /^#[0-9a-f]{6}$/i

export function encodeMessage(
  type: MessageType,
  write: (encoder: encoding.Encoder) => void,
): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, type)
  write(encoder)
  return encoding.toUint8Array(encoder) as Uint8Array<ArrayBuffer>
}

export function encodeJson(type: MessageType, value: unknown): Uint8Array<ArrayBuffer> {
  return encodeMessage(type, (encoder) => encoding.writeVarString(encoder, JSON.stringify(value)))
}

export function encodeAuth(request: AuthRequest): Uint8Array<ArrayBuffer> {
  return encodeMessage(MESSAGE.auth, (encoder) => {
    encoding.writeVarUint(encoder, request.protocol)
    encoding.writeVarString(encoder, request.token)
    encoding.writeVarString(encoder, request.document)
    encoding.writeVarString(encoder, request.fingerprint)
  })
}

export function decodeAuth(decoder: decoding.Decoder): AuthRequest {
  return {
    protocol: decoding.readVarUint(decoder),
    token: decoding.readVarString(decoder),
    document: decoding.readVarString(decoder),
    fingerprint: decoding.readVarString(decoder),
  }
}

export function readJson(decoder: decoding.Decoder): unknown {
  return JSON.parse(decoding.readVarString(decoder))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isCollabUser(value: unknown): value is CollabUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    COLOR.test(value.color)
  )
}

export function isThreadsMessage(value: unknown): value is ServerThreadsMessage {
  if (!isRecord(value)) return false
  const { type, opId } = value
  if (type === 'threads') return Array.isArray(value.threads)
  if (type === 'action') return opId === undefined || typeof opId === 'string'
  return type === 'reject' && typeof opId === 'string' && typeof value.reason === 'string'
}

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

function isServerLimits(value: unknown): value is ServerLimits {
  return isRecord(value) && isPositive(value.message) && isPositive(value.documentSize)
}

export function isAuthResult(value: unknown): value is AuthResult {
  return (
    isRecord(value) &&
    (value.access === 'read' || value.access === 'write') &&
    isCollabUser(value.user) &&
    typeof value.seed === 'boolean' &&
    typeof value.epoch === 'string' &&
    typeof value.expiresAt === 'number' &&
    Number.isFinite(value.expiresAt) &&
    (value.moderator === undefined || typeof value.moderator === 'boolean') &&
    (value.limits === undefined || isServerLimits(value.limits))
  )
}
