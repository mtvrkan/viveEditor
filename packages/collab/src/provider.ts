import { type JSONContent, schemaFingerprint } from '@viveeditor/core'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { Schema } from 'prosemirror-model'
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import * as Y from 'yjs'
import { FRAGMENT } from './extension.js'
import {
  type AuthResult,
  CLOSE,
  CLOSE_REASON,
  type CollabAccess,
  type CollabUser,
  DOCUMENT_NAME,
  encodeAuth,
  encodeJson,
  encodeMessage,
  isAuthResult,
  isThreadsMessage,
  MESSAGE,
  MESSAGE_TOO_BIG,
  PROTOCOL_VERSION,
  RETRY_CLOSE_CODES,
  readJson,
  type ServerThreadsMessage,
} from './protocol.js'

export type CollabStatus =
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'too-large'
  | 'refused'
  | 'diverged'
  | 'denied'
  | 'reset'

export interface TooLargeChange {
  reason: 'update' | 'document'
  size: number
  limit: number | null
}

export interface OfflineOptions {
  userId: string
}

export interface CollabProviderOptions {
  url: string
  document: string
  token?: string
  getToken?: () => string | Promise<string>
  offline?: OfflineOptions | null
  WebSocket?: typeof WebSocket
  minRetry?: number
  maxRetry?: number
}

export interface CollabEvents {
  status: { status: CollabStatus; code: number | null }
  access: { access: CollabAccess; moderator: boolean }
  synced: Record<string, never>
  seed: Record<string, never>
  threads: ServerThreadsMessage
  error: { code: string }
  'too-large': TooLargeChange
}

type Listener<Name extends keyof CollabEvents> = (event: CollabEvents[Name]) => void

export interface CollabProvider {
  readonly doc: Y.Doc
  readonly awareness: Awareness
  readonly status: CollabStatus
  readonly access: CollabAccess | null
  readonly user: CollabUser | null
  readonly moderator: boolean
  readonly synced: boolean
  readonly canSeed: boolean
  readonly offline: boolean
  readonly unsent: boolean
  readonly tooLarge: TooLargeChange | null
  readonly localDocument: JSONContent | null
  attach(schema: Schema): void
  reconnect(): void
  on<Name extends keyof CollabEvents>(name: Name, listener: Listener<Name>): () => void
  sendThreads(opId: string, action: unknown): boolean
  takeSeed(): boolean
  declineSeed(): void
  clearOffline(): Promise<void>
  destroy(): void
}

const OFFLINE_PREFIX = 'viveeditor-collab-'
const EPOCH_KEY = 'epoch'
const USER_KEY = 'user'
const REAUTH_MARGIN = 60_000
const TOKEN_FAILURES = 5
const STABLE_AFTER = 15_000
const TOO_LARGE_STRIKES = 3
const FLUSH_DELAY = 500
const AWARENESS_INTERVAL = 100
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function checkUrl(url: string): string {
  const parsed = new URL(url)
  const local = LOCAL_HOSTS.has(parsed.hostname)
  if (parsed.protocol !== 'wss:' && !(local && parsed.protocol === 'ws:')) {
    throw new TypeError('The collaboration server address must use wss://.')
  }
  return parsed.href
}

async function offlineName(userId: string, document: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${userId}\n${document}`)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
  return `${OFFLINE_PREFIX}${hex.join('')}`
}

export async function clearAllOfflineData(): Promise<void> {
  const factory = globalThis.indexedDB
  if (!factory?.databases) return
  const databases = await factory.databases()
  await Promise.all(
    databases
      .map((database) => database.name)
      .filter((name): name is string => typeof name === 'string' && name.startsWith(OFFLINE_PREFIX))
      .map(
        (name) =>
          new Promise<void>((resolve) => {
            const request = factory.deleteDatabase(name)
            request.onsuccess = () => resolve()
            request.onerror = () => resolve()
            request.onblocked = () => resolve()
          }),
      ),
  )
}

interface OfflineStore {
  whenSynced: Promise<unknown>
  get(key: string): Promise<unknown>
  set(key: string, value: string): Promise<unknown>
  clearData(): Promise<void>
  destroy(): Promise<void>
}

export function createCollabProvider(options: CollabProviderOptions): CollabProvider {
  const url = checkUrl(options.url)
  if (!DOCUMENT_NAME.test(options.document)) {
    throw new TypeError('The document name must be 1–128 letters, digits, "_" or "-".')
  }
  if (options.token === undefined && options.getToken === undefined) {
    throw new TypeError('createCollabProvider needs a token or getToken.')
  }
  const Socket = options.WebSocket ?? globalThis.WebSocket
  const minRetry = options.minRetry ?? 500
  const maxRetry = options.maxRetry ?? 30_000
  const doc = new Y.Doc()
  const awareness = new Awareness(doc)
  awareness.setLocalState(null)
  const listeners = new Map<keyof CollabEvents, Set<(event: never) => void>>()

  let status: CollabStatus = 'offline'
  let access: CollabAccess | null = null
  let user: CollabUser | null = null
  let moderator = false
  let synced = false
  let canSeed = false
  let fingerprint: string | null = null
  let schema: Schema | null = null
  let catchUp: 'waiting' | 'sent' | 'done' = 'waiting'
  let localDocument: JSONContent | null = null
  let socket: WebSocket | null = null
  let attempt = 0
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let reauthTimer: ReturnType<typeof setTimeout> | null = null
  let destroyed = false
  let authenticated = false
  let epoch: string | null = null
  let offline: OfflineStore | null = null
  let token = options.token ?? null
  let stableTimer: ReturnType<typeof setTimeout> | null = null
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let awarenessTimer: ReturnType<typeof setTimeout> | null = null
  let awarenessSentAt = Number.NEGATIVE_INFINITY
  let strikes = 0
  let held: TooLargeChange | null = null
  let announced: { message: number; documentSize: number } | null = null
  let learnedLimit = Number.POSITIVE_INFINITY
  let largestSent = 0
  let serverVector: Map<number, number> | null = null

  const emit = <Name extends keyof CollabEvents>(name: Name, event: CollabEvents[Name]): void => {
    for (const listener of [...(listeners.get(name) ?? [])]) {
      try {
        ;(listener as Listener<Name>)(event)
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }
  }

  const setStatus = (next: CollabStatus, code: number | null = null): void => {
    if (status === next) return
    status = next
    emit('status', { status: next, code })
  }

  const send = (message: Uint8Array<ArrayBuffer>): boolean => {
    if (socket?.readyState !== 1 || !authenticated) return false
    socket.send(message)
    return true
  }

  const clearTimers = (): void => {
    if (retryTimer) clearTimeout(retryTimer)
    if (reauthTimer) clearTimeout(reauthTimer)
    if (stableTimer) clearTimeout(stableTimer)
    if (flushTimer) clearTimeout(flushTimer)
    if (awarenessTimer) clearTimeout(awarenessTimer)
    retryTimer = null
    reauthTimer = null
    stableTimer = null
    flushTimer = null
    awarenessTimer = null
  }

  const messageLimit = (): number | null => {
    const limit = Math.min(announced?.message ?? Number.POSITIVE_INFINITY, learnedLimit)
    return Number.isFinite(limit) ? limit : null
  }

  const tooBig = (message: Uint8Array): boolean => {
    const limit = messageLimit()
    return limit !== null && message.byteLength > limit
  }

  const sendSync = (message: Uint8Array<ArrayBuffer>): boolean => {
    if (!send(message)) return false
    largestSent = Math.max(largestSent, message.byteLength)
    return true
  }

  const learn = (before: Map<number, number>, after: Map<number, number>): void => {
    if (!serverVector) return
    for (const [client, clock] of after) {
      if (clock > (before.get(client) ?? 0) && clock > (serverVector.get(client) ?? 0)) {
        serverVector.set(client, clock)
      }
    }
  }

  const ahead = (vector: Map<number, number>): boolean => {
    for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(doc))) {
      if (clock > (vector.get(client) ?? 0)) return true
    }
    return false
  }

  const snapshot = (): JSONContent | null => {
    if (!schema) return null
    try {
      return yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(FRAGMENT), schema).toJSON()
    } catch {
      return null
    }
  }

  const learnAll = (): void => {
    if (serverVector) learn(new Map(), Y.decodeStateVector(Y.encodeStateVector(doc)))
  }

  const hold = (reason: TooLargeChange['reason'], size: number): void => {
    held = {
      reason,
      size,
      limit: reason === CLOSE_REASON.update ? messageLimit() : (announced?.documentSize ?? null),
    }
    setStatus('too-large')
    emit('too-large', { ...held })
  }

  const pendingChange = (): Uint8Array<ArrayBuffer> => {
    const copy = new Y.Doc()
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
    const update = Y.encodeStateAsUpdate(copy, Y.encodeStateVector(serverVector ?? new Map()))
    copy.destroy()
    return encodeMessage(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
  }

  const flush = (trigger: 'sync' | 'edit' | 'retry'): void => {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    const current = held
    if (!current || !authenticated || access !== 'write' || !serverVector) return
    const full = current.reason === CLOSE_REASON.document
    if (full && trigger === 'sync') return
    const message = pendingChange()
    const waiting =
      tooBig(message) || (full && trigger === 'edit' && message.byteLength >= current.size)
    if (waiting) {
      if (current.reason === CLOSE_REASON.update && message.byteLength !== current.size) {
        hold(current.reason, message.byteLength)
      }
      return
    }
    if (!sendSync(message)) return
    if (trigger !== 'sync' && catchUp === 'sent') catchUp = 'done'
    learnAll()
    held = null
    setStatus('connected')
  }

  const scheduleFlush = (): void => {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = setTimeout(() => flush('edit'), FLUSH_DELAY)
  }

  let tokenFailures = 0
  const isDenial = (error: unknown): boolean =>
    typeof error === 'object' && error !== null && Reflect.get(error, 'denied') === true

  const freshToken = async (): Promise<string> => {
    if (options.getToken) token = await options.getToken()
    if (typeof token !== 'string' || token === '') throw new TypeError('No collaboration token.')
    return token
  }

  const scheduleReauth = (expiresAt: number): void => {
    if (reauthTimer) clearTimeout(reauthTimer)
    if (!options.getToken) return
    const delay = Math.max(0, expiresAt - Date.now() - REAUTH_MARGIN)
    reauthTimer = setTimeout(() => {
      freshToken()
        .then((next) => {
          if (socket?.readyState === 1) {
            socket.send(
              encodeMessage(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, next)),
            )
          }
        })
        .catch(() => socket?.close())
    }, delay)
  }

  const wipeOffline = async (): Promise<void> => {
    const store = offline
    offline = null
    if (store) await store.clearData().catch(() => undefined)
  }

  const reset = (): void => {
    void wipeOffline()
    stop()
    setStatus('reset')
  }

  const accept = async (result: AuthResult): Promise<void> => {
    if (user && user.id !== result.user.id) {
      reset()
      return
    }
    if (epoch !== null && epoch !== result.epoch) {
      reset()
      return
    }
    if (offline) {
      const storedEpoch = await offline.get(EPOCH_KEY)
      const storedUser = await offline.get(USER_KEY)
      if (
        (typeof storedEpoch === 'string' && storedEpoch !== result.epoch) ||
        (typeof storedUser === 'string' && storedUser !== result.user.id)
      ) {
        reset()
        return
      }
      await offline.set(EPOCH_KEY, result.epoch)
      await offline.set(USER_KEY, result.user.id)
      if (result.access === 'read') await wipeOffline()
    }
    epoch = result.epoch
    user = result.user
    const nextModerator = result.moderator === true
    const changed = access !== result.access || moderator !== nextModerator
    moderator = nextModerator
    canSeed = result.seed && result.access === 'write'
    access = result.access
    authenticated = true
    catchUp = 'waiting'
    announced = result.limits ?? null
    if (stableTimer) clearTimeout(stableTimer)
    stableTimer = setTimeout(() => {
      stableTimer = null
      attempt = 0
      strikes = 0
    }, STABLE_AFTER)
    awareness.setLocalState({ ...awareness.getLocalState(), user: result.user })
    scheduleReauth(result.expiresAt)
    setStatus(held ? 'too-large' : 'connected')
    if (changed) emit('access', { access: result.access, moderator })
    send(
      encodeMessage(MESSAGE.sync, (encoder) => {
        writeSyncStep1(encoder, doc)
      }),
    )
    if (canSeed) emit('seed', {})
  }

  const handle = async (data: ArrayBuffer): Promise<void> => {
    const decoder = decoding.createDecoder(new Uint8Array(data))
    const type = decoding.readVarUint(decoder)
    if (type === MESSAGE.auth) {
      const result = readJson(decoder)
      if (!isAuthResult(result)) {
        socket?.close(CLOSE.badMessage)
        return
      }
      await accept(result)
      return
    }
    if (!authenticated) return
    switch (type) {
      case MESSAGE.sync: {
        const peek = decoding.clone(decoder)
        if (decoding.readVarUint(peek) === 0) {
          serverVector = Y.decodeStateVector(decoding.readVarUint8Array(peek))
          if (catchUp === 'waiting')
            catchUp = access === 'write' && ahead(serverVector) ? 'sent' : 'done'
        }
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE.sync)
        const kind = readSyncMessage(decoder, encoder, doc, provider)
        if (kind === 0 && held) flush('sync')
        else if (encoding.length(encoder) > 1 && access === 'write') {
          const reply = encoding.toUint8Array(encoder) as Uint8Array<ArrayBuffer>
          if (!tooBig(reply)) {
            if (sendSync(reply)) learnAll()
          } else {
            hold(CLOSE_REASON.update, reply.byteLength)
            flush('sync')
          }
        }
        if (kind === 1 && !synced) {
          synced = true
          emit('synced', {})
        }
        break
      }
      case MESSAGE.awareness:
        applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), provider)
        break
      case MESSAGE.access: {
        const next = decoding.readVarString(decoder)
        const nextModerator = decoding.hasContent(decoder)
          ? decoding.readVarUint(decoder) === 1
          : moderator
        if (next !== 'read' && next !== 'write') break
        if (next === access && nextModerator === moderator) break
        const lowered = next === 'read' && access !== 'read'
        access = next
        moderator = nextModerator
        if (lowered) {
          canSeed = false
          void wipeOffline()
        }
        emit('access', { access: next, moderator })
        break
      }
      case MESSAGE.threads: {
        const message = readJson(decoder)
        if (isThreadsMessage(message)) emit('threads', message)
        break
      }
      case MESSAGE.error:
        emit('error', { code: decoding.readVarString(decoder) })
        break
      case MESSAGE.seed:
        if (access === 'write') {
          canSeed = true
          emit('seed', {})
        }
        break
      default:
        break
    }
  }

  const retry = (): void => {
    if (destroyed || retryTimer) return
    const base = Math.min(maxRetry, minRetry * 2 ** attempt)
    attempt += 1
    retryTimer = setTimeout(
      () => {
        retryTimer = null
        connect()
      },
      base / 2 + Math.random() * (base / 2),
    )
  }

  const tooLargeReason = (code: number, reason: string): TooLargeChange['reason'] | null => {
    if (code === MESSAGE_TOO_BIG) return largestSent > 0 ? CLOSE_REASON.update : null
    if (code !== CLOSE.tooLarge) return null
    return reason === CLOSE_REASON.update || reason === CLOSE_REASON.document ? reason : null
  }

  const onClose = (code: number, reason: string): void => {
    socket = null
    authenticated = false
    synced = false
    serverVector = null
    if (stableTimer) clearTimeout(stableTimer)
    if (flushTimer) clearTimeout(flushTimer)
    stableTimer = null
    flushTimer = null
    const others = [...awareness.getStates().keys()].filter((id) => id !== doc.clientID)
    removeAwarenessStates(awareness, others, provider)
    if (destroyed) return
    const tooLarge = tooLargeReason(code, reason)
    if (tooLarge) {
      if (tooLarge === CLOSE_REASON.update) learnedLimit = Math.min(learnedLimit, largestSent - 1)
      hold(tooLarge, largestSent)
      strikes += 1
      if (strikes < TOO_LARGE_STRIKES) retry()
      return
    }
    if (code === CLOSE.invalidUpdate) {
      clearTimers()
      if (catchUp === 'sent') {
        localDocument = snapshot()
        setStatus('diverged', code)
      } else setStatus('refused', code)
      return
    }
    if (code === CLOSE.forbidden && offline) void wipeOffline()
    if (code >= 4400 && code < 4500 && !RETRY_CLOSE_CODES.has(code)) {
      if (code === CLOSE.unauthorized || code === CLOSE.forbidden) void wipeOffline()
      clearTimers()
      setStatus('denied', code)
      return
    }
    if (code === CLOSE.unauthorized && !options.getToken) {
      void wipeOffline()
      setStatus('denied', code)
      return
    }
    setStatus('offline', code)
    retry()
  }

  const connect = (): void => {
    if (destroyed || socket || fingerprint === null) return
    const print = fingerprint
    setStatus('connecting')
    freshToken()
      .then((current) => {
        tokenFailures = 0
        if (destroyed || socket) return
        const next = new Socket(url)
        next.binaryType = 'arraybuffer'
        socket = next
        largestSent = 0
        next.onopen = () => {
          next.send(
            encodeAuth({
              protocol: PROTOCOL_VERSION,
              token: current,
              document: options.document,
              fingerprint: print,
            }),
          )
        }
        let queue: Promise<void> = Promise.resolve()
        next.onmessage = (event: MessageEvent) => {
          if (socket !== next || !(event.data instanceof ArrayBuffer)) return
          const data = event.data
          queue = queue
            .then(() => (socket === next ? handle(data) : undefined))
            .catch(() => next.close(CLOSE.badMessage))
        }
        next.onclose = (event: CloseEvent) => {
          if (socket === next) onClose(event.code, event.reason ?? '')
        }
        next.onerror = () => undefined
      })
      .catch((error: unknown) => {
        if (destroyed) return
        tokenFailures += 1
        const denied = isDenial(error)
        if (denied || tokenFailures >= TOKEN_FAILURES) {
          clearTimers()
          if (denied) void wipeOffline()
          setStatus('denied')
          return
        }
        setStatus('offline')
        retry()
      })
  }

  function stop(): void {
    clearTimers()
    authenticated = false
    const current = socket
    socket = null
    current?.close(1000)
  }

  doc.on(
    'update',
    (update: Uint8Array, origin: unknown, _doc: Y.Doc, transaction: Y.Transaction) => {
      if (origin === provider) {
        learn(transaction.beforeState, transaction.afterState)
        return
      }
      if (access !== 'write' || !serverVector) return
      if (held) {
        scheduleFlush()
        return
      }
      const message = encodeMessage(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
      if (authenticated && tooBig(message)) hold(CLOSE_REASON.update, message.byteLength)
      else if (sendSync(message)) {
        if (catchUp === 'sent') catchUp = 'done'
        learn(transaction.beforeState, transaction.afterState)
      }
    },
  )

  const sendAwareness = (): void => {
    if (awarenessTimer) clearTimeout(awarenessTimer)
    awarenessTimer = null
    awarenessSentAt = Date.now()
    const update = encodeAwarenessUpdate(awareness, [doc.clientID])
    send(
      encodeMessage(MESSAGE.awareness, (encoder) => encoding.writeVarUint8Array(encoder, update)),
    )
  }

  awareness.on(
    'update',
    (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      if (origin === provider) return
      if (![...added, ...updated, ...removed].includes(doc.clientID)) return
      if (awareness.getLocalState() === null) {
        sendAwareness()
        return
      }
      if (awarenessTimer) return
      const wait = awarenessSentAt + AWARENESS_INTERVAL - Date.now()
      if (wait <= 0) sendAwareness()
      else awarenessTimer = setTimeout(sendAwareness, wait)
    },
  )

  const startOffline = async (settings: OfflineOptions): Promise<void> => {
    const { IndexeddbPersistence } = await import('y-indexeddb')
    const store = new IndexeddbPersistence(
      await offlineName(settings.userId, options.document),
      doc,
    ) as unknown as OfflineStore
    offline = store
    await store.whenSynced
  }

  const provider: CollabProvider = {
    doc,
    awareness,
    get status() {
      return status
    },
    get access() {
      return access
    },
    get user() {
      return user
    },
    get moderator() {
      return moderator
    },
    get synced() {
      return synced
    },
    get canSeed() {
      return canSeed
    },
    get offline() {
      return Boolean(options.offline)
    },
    get unsent() {
      return held !== null
    },
    get tooLarge() {
      return held ? { ...held } : null
    },
    get localDocument() {
      return localDocument
    },
    attach(next) {
      if (fingerprint !== null || destroyed) return
      schema = next
      const ready = options.offline ? startOffline(options.offline).catch(() => undefined) : null
      void Promise.all([schemaFingerprint(next), ready]).then(([print]) => {
        fingerprint = print
        connect()
      })
    },
    on(name, listener) {
      let set = listeners.get(name)
      if (!set) {
        set = new Set()
        listeners.set(name, set)
      }
      set.add(listener as (event: never) => void)
      return () => set.delete(listener as (event: never) => void)
    },
    sendThreads(opId, action) {
      if (access !== 'write') return false
      return send(encodeJson(MESSAGE.threads, { opId, action }))
    },
    takeSeed() {
      if (!canSeed) return false
      canSeed = false
      return true
    },
    declineSeed() {
      if (!canSeed) return
      canSeed = false
      send(encodeMessage(MESSAGE.seed, () => undefined))
    },
    clearOffline: wipeOffline,
    reconnect() {
      if (
        destroyed ||
        status === 'denied' ||
        status === 'refused' ||
        status === 'diverged' ||
        status === 'reset'
      )
        return
      strikes = 0
      attempt = 0
      if (socket && authenticated) {
        flush('retry')
        return
      }
      if (retryTimer) clearTimeout(retryTimer)
      retryTimer = null
      connect()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      removeAwarenessStates(awareness, [doc.clientID], 'destroy')
      stop()
      void offline?.destroy()
      awareness.destroy()
      doc.destroy()
      listeners.clear()
    },
  }
  return provider
}
