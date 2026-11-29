import { once } from 'node:events'
import { createServer, IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { PassThrough } from 'node:stream'
import { createCollabProvider } from '@viveeditor/collab'
import {
  CLOSE,
  encodeAuth,
  encodeJson,
  encodeMessage,
  MESSAGE,
  PROTOCOL_VERSION,
  readJson,
} from '@viveeditor/collab/protocol'
import { createSharedThreads } from '@viveeditor/collab/threads'
import { createSchema, defineExtension, MAX_EDIT_DEPTH, schemaFingerprint } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import { createChangeId, TrackChanges } from '@viveeditor/ext-track-changes'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { Fragment, type MarkType, type Node as ProseMirrorNode } from 'prosemirror-model'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { initProseMirrorDoc, prosemirrorToYXmlFragment, updateYFragment } from 'y-prosemirror'
import { writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import * as Y from 'yjs'
import { type AwarenessEntry, encodeAwareness, readAwareness } from '../src/awareness.js'
import {
  type CollabGrant,
  type CollabServer,
  type CollabServerEvent,
  type CollabServerLimits,
  type CollabServerOptions,
  createCollabServer as createInProcess,
  DEFAULT_LIMITS,
  type StoredDocument,
} from '../src/index.js'
import { addressKey } from '../src/limits.js'
import { Refused, WorkBudget } from '../src/refusal.js'
import { UpdateChecker } from '../src/update-check.js'

const WORKERS = process.env.COLLAB_WORKERS === '1'
const BUILT = '../dist/index.js'
const createCollabServer: typeof createInProcess = WORKERS
  ? ((await import(BUILT)) as { createCollabServer: typeof createInProcess }).createCollabServer
  : createInProcess
const WORKER_MODULE = new URL('./fixtures/basic-extensions.mjs', import.meta.url)

const ORIGIN = 'https://app.example.test'
const WRITER = { id: 'u1', name: 'Ada', color: '#1d4ed8' }
const OTHER = { id: 'u2', name: 'Lin', color: '#b91c1c' }
const MODERATOR = { id: 'u3', name: 'Mo', color: '#047857' }
const HOUR = 3_600_000
const SHOWN = { name: WRITER.name, color: WRITER.color }

let fingerprint = ''
const stops: (() => Promise<void>)[] = []

beforeAll(async () => {
  fingerprint = await schemaFingerprint(createSchema(basicExtensions))
})

afterEach(async () => {
  for (const stop of stops.splice(0)) await stop()
})

function grantFor(token: string): CollabGrant | null {
  const expiresAt = Date.now() + HOUR
  if (token === 'writer') return { access: 'write', user: WRITER, expiresAt }
  if (token === 'other') return { access: 'write', user: OTHER, expiresAt }
  if (token === 'reader') return { access: 'read', user: OTHER, expiresAt }
  if (token === 'moderator') return { access: 'write', user: MODERATOR, expiresAt, moderator: true }
  if (token === 'writer-mod') return { access: 'write', user: WRITER, expiresAt, moderator: true }
  if (token === 'short') return { access: 'write', user: WRITER, expiresAt: Date.now() + 400 }
  return null
}

interface Harness {
  url: string
  server: CollabServer
  stored: Map<string, StoredDocument>
  events: CollabServerEvent[]
  raws: Socket[]
}

async function start(overrides: Partial<CollabServerOptions> = {}): Promise<Harness> {
  const stored = new Map<string, StoredDocument>()
  const events: CollabServerEvent[] = []
  const server = createCollabServer({
    authenticate: ({ token }) => grantFor(token),
    load: (document) => stored.get(document) ?? null,
    store: (document, value) => {
      stored.set(document, value)
    },
    origins: [ORIGIN],
    extensions: basicExtensions,
    onEvent: (event) => events.push(event),
    ...(WORKERS && overrides.extensions === undefined
      ? { workers: { module: WORKER_MODULE, count: 2 } }
      : {}),
    ...overrides,
    limits: { storeDelay: 20, seedTimeout: 100, ...overrides.limits },
  })
  const raws: Socket[] = []
  const http = createServer()
  http.on('upgrade', (request, socket, head) => {
    raws.push(socket as Socket)
    server.handleUpgrade(request, socket, head)
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const { port } = http.address() as AddressInfo
  stops.push(async () => {
    await server.close()
    http.closeAllConnections()
    http.close()
  })
  return { url: `ws://127.0.0.1:${port}`, server, stored, events, raws }
}

class Client {
  readonly socket: WebSocket
  readonly inbox: Uint8Array[] = []
  readonly doc: Y.Doc = new Y.Doc()
  readonly closed: Promise<number>
  readonly opened: Promise<void>
  closeReason = ''

  constructor(url: string, origin: string | null = ORIGIN) {
    this.socket = new WebSocket(url, origin === null ? {} : { origin })
    this.socket.on('message', (data) => this.inbox.push(new Uint8Array(data)))
    this.socket.on('error', () => undefined)
    this.closed = new Promise((resolve) =>
      this.socket.on('close', (code, reason) => {
        this.closeReason = reason.toString()
        resolve(code)
      }),
    )
    this.opened = new Promise((resolve) => this.socket.on('open', resolve))
  }

  send(type: number, write: (encoder: encoding.Encoder) => void): void {
    this.socket.send(encodeMessage(type as 0, write))
  }

  async auth(token: string, document = 'doc-1', print = fingerprint): Promise<void> {
    await this.opened
    this.socket.send(
      encodeAuth({ protocol: PROTOCOL_VERSION, token, document, fingerprint: print }),
    )
  }

  async take(type: number): Promise<decoding.Decoder> {
    let found: decoding.Decoder | null = null
    await vi.waitFor(() => {
      const index = this.inbox.findIndex((message) => message[0] === type)
      expect(index).toBeGreaterThanOrEqual(0)
      const [message] = this.inbox.splice(index, 1)
      const decoder = decoding.createDecoder(message as Uint8Array)
      decoding.readVarUint(decoder)
      found = decoder
    })
    return found as unknown as decoding.Decoder
  }

  has(type: number): boolean {
    return this.inbox.some((message) => message[0] === type)
  }

  async signIn(token: string, document = 'doc-1'): Promise<Record<string, unknown>> {
    await this.auth(token, document)
    return readJson(await this.take(MESSAGE.auth)) as Record<string, unknown>
  }

  write(paragraphs: number, text = 'x'): Uint8Array {
    let update: Uint8Array = new Uint8Array()
    this.doc.once('update', (value: Uint8Array) => {
      update = value
    })
    this.doc.transact(() => {
      for (let index = 0; index < paragraphs; index++) {
        const paragraph = new Y.XmlElement('paragraph')
        paragraph.insert(0, [new Y.XmlText(text)])
        this.doc.getXmlFragment('default').push([paragraph])
      }
    })
    this.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
    return update
  }

  async receiveUpdate(): Promise<void> {
    for (;;) {
      const decoder = await this.take(MESSAGE.sync)
      if (decoding.readVarUint(decoder) !== 2) continue
      Y.applyUpdate(this.doc, decoding.readVarUint8Array(decoder))
      return
    }
  }

  close(): void {
    this.socket.close()
  }
}

const clients: Client[] = []
afterEach(() => {
  for (const client of clients.splice(0)) client.socket.terminate()
})

function client(url: string, origin: string | null = ORIGIN): Client {
  const created = new Client(url, origin)
  clients.push(created)
  return created
}

function upgradeStatus(url: string, origin: string | null): Promise<number> {
  const socket = new WebSocket(url, origin === null ? {} : { origin })
  return new Promise((resolve) => {
    socket.on('unexpected-response', (_request, response) => {
      resolve(response.statusCode ?? 0)
      socket.terminate()
    })
    socket.on('open', () => {
      resolve(101)
      socket.terminate()
    })
    socket.on('error', () => undefined)
  })
}

const paragraphs = (doc: Y.Doc): number => doc.getXmlFragment('default').length

describe('createCollabServer', () => {
  it('needs the hooks, the allowed origins and the editor extensions', () => {
    const options = {
      authenticate: () => null,
      load: () => null,
      store: () => undefined,
      origins: [ORIGIN],
      extensions: basicExtensions,
    }

    expect(() => createCollabServer({ ...options, origins: [] })).toThrow(/origins/)
    expect(() => createCollabServer({ ...options, extensions: [] })).toThrow(/extensions/)
    expect(() => createCollabServer({ ...options, limits: { message: -1 } })).toThrow(/positive/)
    expect(() =>
      createCollabServer({
        ...options,
        limits: { documentSize: 50_000, outgoingBytes: 49_999 },
      }),
    ).toThrow(/outgoingBytes/)
    expect(() => createCollabServer({ ...options, limits: { nope: 1 } as never })).toThrow(
      /Unknown/,
    )
  })

  it('refuses an upgrade from another origin or without one', async () => {
    const { url } = await start()
    const open = await start({ allowMissingOrigin: true })

    expect(await upgradeStatus(url, 'https://evil.example.test')).toBe(403)
    expect(await upgradeStatus(url, null)).toBe(403)
    expect(await upgradeStatus(url, ORIGIN)).toBe(101)
    expect(await upgradeStatus(open.url, null)).toBe(101)
  })

  it('refuses more waiting sockets from one address than allowed', async () => {
    const { url } = await start({ limits: { pendingPerAddress: 1 } })
    const first = client(url)
    await first.opened

    expect(await upgradeStatus(url, ORIGIN)).toBe(429)
  })
})

describe('signing in', () => {
  it('closes a socket that does not sign in in time', async () => {
    const { url } = await start({ limits: { authTimeout: 50 } })

    expect(await client(url).closed).toBe(CLOSE.timeout)
  })

  it('closes a socket whose first message is not the sign-in', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.opened

    socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc()))

    expect(await socket.closed).toBe(CLOSE.badMessage)
  })

  it('refuses an unknown token and slows down an address after repeated failures', async () => {
    const authenticate = vi.fn(({ token }: { token: string }) => grantFor(token))
    const { url } = await start({ authenticate, limits: { failuresPerMinute: 2 } })

    for (const expected of [CLOSE.forbidden, CLOSE.forbidden, CLOSE.tooMany]) {
      const socket = client(url)
      await socket.auth('stranger')
      expect(await socket.closed).toBe(expected)
    }
    expect(authenticate).toHaveBeenCalledTimes(2)
  })

  it('refuses a bad document name and a different editor schema', async () => {
    const { url } = await start()
    const badName = client(url)
    const otherSchema = client(url)

    await badName.auth('writer', '../etc')
    await otherSchema.auth('writer', 'doc-1', '0'.repeat(64))

    expect(await badName.closed).toBe(CLOSE.forbidden)
    expect(await otherSchema.closed).toBe(CLOSE.schemaMismatch)
  })

  it('refuses a grant with a bad color and reports a failed authenticate without the token', async () => {
    const { url, events } = await start({
      authenticate: () => ({
        access: 'write',
        user: { ...WRITER, color: 'red' },
        expiresAt: Date.now() + HOUR,
      }),
    })
    const socket = client(url)

    await socket.auth('secret-token')

    expect(await socket.closed).toBe(CLOSE.forbidden)
    expect(events).toContainEqual({ type: 'failed', stage: 'authenticate', document: 'doc-1' })
    expect(JSON.stringify(events)).not.toContain('secret-token')
  })

  it('closes with a server error when authenticate throws', async () => {
    const { url } = await start({
      authenticate: () => {
        throw new Error('database down')
      },
    })
    const socket = client(url)

    await socket.auth('writer')

    expect(await socket.closed).toBe(1011)
  })

  it('limits the connections of one user', async () => {
    const { url } = await start({ limits: { connectionsPerUser: 1 } })
    await client(url).signIn('writer')
    const second = client(url)

    await second.auth('writer')

    expect(await second.closed).toBe(CLOSE.tooMany)
  })

  it('limits how many different documents one user keeps open', async () => {
    const { url } = await start({ limits: { roomsPerUser: 2 } })
    const first = client(url)
    const again = client(url)
    const second = client(url)
    const third = client(url)
    await first.signIn('writer', 'doc-1')
    await second.signIn('writer', 'doc-2')

    await again.signIn('writer', 'doc-1')
    await third.auth('writer', 'doc-3')

    expect(await third.closed).toBe(CLOSE.tooMany)
    expect(await outcome(again)).toBe('open')
  })

  it('lets a user open another document once one is closed', async () => {
    const { url } = await start({ limits: { roomsPerUser: 1 } })
    const first = client(url)
    await first.signIn('writer', 'doc-1')
    first.socket.terminate()
    await first.closed
    const next = client(url)

    const granted = await vi.waitFor(() => next.signIn('writer', 'doc-2'))

    expect(granted).toMatchObject({ access: 'write' })
  })
})

describe('sharing a document', () => {
  it('hands the seed to the first writer, shares updates and stores the document', async () => {
    const { url, stored } = await start()
    const first = client(url)
    const second = client(url)

    const granted = await first.signIn('writer')
    const joined = await second.signIn('other')
    first.write(1, 'Hello')
    await second.receiveUpdate()

    expect(granted).toMatchObject({ access: 'write', user: WRITER, seed: true })
    expect(joined).toMatchObject({ seed: false, epoch: granted.epoch })
    expect(paragraphs(second.doc)).toBe(1)
    await vi.waitFor(() => expect(stored.get('doc-1')?.epoch).toBe(granted.epoch))
    const saved = new Y.Doc()
    Y.applyUpdate(saved, stored.get('doc-1')?.state as Uint8Array)
    expect(saved.getXmlFragment('default').toString()).toContain('Hello')
  })

  it('loads the stored document with its epoch and offers no seed', async () => {
    const source = new Y.Doc()
    source.getXmlFragment('default').push([new Y.XmlElement('paragraph')])
    const state = Y.encodeStateAsUpdate(source)
    const { url } = await start({ load: () => ({ state, epoch: 'stored-epoch' }) })
    const socket = client(url)

    const granted = await socket.signIn('writer')
    socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, socket.doc))
    const reply = await socket.take(MESSAGE.sync)

    expect(granted).toMatchObject({ seed: false, epoch: 'stored-epoch' })
    expect(decoding.readVarUint(reply)).toBe(0)
    const step2 = await socket.take(MESSAGE.sync)
    expect(decoding.readVarUint(step2)).toBe(1)
    Y.applyUpdate(socket.doc, decoding.readVarUint8Array(step2))
    expect(paragraphs(socket.doc)).toBe(1)
  })

  it('passes the seed on when the first writer does not write it in time', async () => {
    const { url } = await start({ limits: { seedTimeout: 300 } })
    const first = client(url)
    const second = client(url)

    expect(await first.signIn('writer')).toMatchObject({ seed: true })
    expect(await second.signIn('other')).toMatchObject({ seed: false })

    await second.take(MESSAGE.seed)
    expect(first.has(MESSAGE.seed)).toBe(false)
  })

  it('answers a reader with the document and refuses its changes out loud', async () => {
    const { url, stored } = await start()
    const reader = client(url)

    const granted = await reader.signIn('reader')
    reader.write(1)
    const error = await reader.take(MESSAGE.error)

    expect(granted).toMatchObject({ access: 'read', seed: false })
    expect(decoding.readVarString(error)).toBe('read-only')
    expect(reader.has(MESSAGE.sync)).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stored.size).toBe(0)
  })

  it('refuses a write past the document size', async () => {
    const { url } = await start({ limits: { documentSize: 300 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(40, 'long enough paragraph text')

    expect(await socket.closed).toBe(CLOSE.tooLarge)
  })

  it('refuses a write past the number of items a document may hold', async () => {
    const { url } = await start({ limits: { documentItems: 30 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(4)
    socket.write(20)

    expect(await socket.closed).toBe(CLOSE.tooLarge)
  })

  it('refuses sync requests sent faster than allowed', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, socket.doc))
    socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, socket.doc))

    expect(await socket.closed).toBe(CLOSE.tooMany)
  })

  async function askWhole(socket: Client): Promise<number> {
    socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc()))
    for (;;) {
      const decoder = await socket.take(MESSAGE.sync)
      if (decoding.readVarUint(decoder) === 1) return decoding.readVarUint8Array(decoder).byteLength
    }
  }

  async function sharedDocument(limits: Partial<CollabServerLimits>): Promise<string> {
    const { url } = await start({ limits })
    const writer = client(url)
    await writer.signIn('writer')
    writer.write(10, 'x'.repeat(1000))
    await vi.waitFor(async () => {
      const probe = client(url)
      await probe.signIn('writer')
      expect(await askWhole(probe)).toBeGreaterThan(10_000)
      probe.close()
    })
    return url
  }

  it('closes a reader who keeps asking for the whole document past the outgoing limit', async () => {
    const url = await sharedDocument({
      syncInterval: 1,
      documentSize: 25_000,
      outgoingBytes: 25_000,
    })
    const reader = client(url)
    await reader.signIn('reader', 'doc-1')

    const asked = async (): Promise<number | 'open'> => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      reader.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc()))
      return outcome(reader)
    }
    await askWhole(reader)
    await askWhole(reader)

    expect(await asked()).toBe(CLOSE.tooMany)
  })

  it('keeps counting the outgoing limit when a reader reconnects for each request', async () => {
    const url = await sharedDocument({
      syncInterval: 1,
      documentSize: 25_000,
      outgoingBytes: 25_000,
    })
    const outcomes: (number | 'open')[] = []

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const reader = client(url)
      await reader.signIn('reader')
      reader.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc()))
      outcomes.push(await outcome(reader))
      reader.close()
    }

    expect(outcomes).toContain(CLOSE.tooMany)
  })

  it('answers a sign-in and a later resync within the outgoing limit', async () => {
    const url = await sharedDocument({
      syncInterval: 1,
      documentSize: 25_000,
      outgoingBytes: 25_000,
    })
    const reader = client(url)
    await reader.signIn('reader')

    await askWhole(reader)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await askWhole(reader)

    expect(await outcome(reader)).toBe('open')
  })

  it('stores pending changes when the server closes', async () => {
    const harness = await start({ limits: { storeDelay: 60_000, storeMaxWait: 60_000 } })
    const socket = client(harness.url)
    await socket.signIn('writer')
    socket.write(1)
    await vi.waitFor(() =>
      expect(harness.events.some((event) => event.type === 'connected')).toBe(true),
    )
    await new Promise((resolve) => setTimeout(resolve, 30))

    await harness.server.close()

    expect(harness.stored.has('doc-1')).toBe(true)
  })
})

describe('changing access', () => {
  it('closes when the grant runs out and keeps a connection that signs in again', async () => {
    const { url } = await start()
    const opener = client(url)
    await opener.signIn('writer')
    const lapsing = client(url)
    const renewed = client(url)
    await lapsing.signIn('short')
    await renewed.signIn('short')

    renewed.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'writer'))

    expect(await lapsing.closed).toBe(CLOSE.unauthorized)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(renewed.socket.readyState).toBe(1)
  })

  it('closes a connection whose new token belongs to someone else', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    socket.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'other'))

    expect(await socket.closed).toBe(CLOSE.forbidden)
  })

  it('lowers access at once and revokes a document', async () => {
    const { url, server } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    expect(server.setAccess({ userId: 'u1' }, 'read')).toBe(1)
    expect(decoding.readVarString(await socket.take(MESSAGE.access))).toBe('read')
    socket.write(1)
    expect(decoding.readVarString(await socket.take(MESSAGE.error))).toBe('read-only')

    expect(server.revoke({ document: 'doc-1' })).toBe(1)
    expect(await socket.closed).toBe(CLOSE.forbidden)
    expect(() => server.revoke({})).toThrow(/document/)
  })
})

describe('with the browser provider', () => {
  it('signs in, syncs two providers through the server and shares their changes', async () => {
    const { url } = await start()
    class OriginSocket extends WebSocket {
      constructor(address: string) {
        super(address, { origin: ORIGIN })
      }
    }
    const schema = createSchema(basicExtensions)
    const make = (token: string) =>
      createCollabProvider({
        url,
        document: 'doc-1',
        token,
        WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
      })
    const first = make('writer')
    const second = make('other')
    first.attach(schema)
    second.attach(schema)
    stops.push(async () => {
      first.destroy()
      second.destroy()
    })
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))

    first.doc.getXmlFragment('default').push([new Y.XmlElement('paragraph')])

    await vi.waitFor(() => expect(paragraphs(second.doc)).toBe(1))
    expect(first.user).toEqual(WRITER)
    expect(second.access).toBe('write')
  })

  it('shares comment operations between providers and tells a moderator apart', async () => {
    const { url } = await start({ loadThreads: () => [], storeThreads: () => undefined })
    class OriginSocket extends WebSocket {
      constructor(address: string) {
        super(address, { origin: ORIGIN })
      }
    }
    const schema = createSchema(basicExtensions)
    const make = (token: string) =>
      createCollabProvider({
        url,
        document: 'doc-1',
        token,
        WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
      })
    const first = make('writer')
    const second = make('moderator')
    const seen: unknown[] = []
    const acks: unknown[] = []
    second.on('threads', (message) => seen.push(message))
    first.on('threads', (message) => acks.push(message))
    first.attach(schema)
    second.attach(schema)
    stops.push(async () => {
      first.destroy()
      second.destroy()
    })
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))
    expect(seen).toEqual([{ type: 'threads', threads: [] }])

    first.sendThreads('op-1', {
      type: 'create',
      thread: { id: 't1', comments: [{ id: 'c1', body: 'Hello' }] },
    })

    await vi.waitFor(() => expect(seen).toHaveLength(2))
    expect(seen[1]).toMatchObject({ type: 'action', action: { type: 'create' } })
    await vi.waitFor(() =>
      expect(acks).toContainEqual(expect.objectContaining({ type: 'action', opId: 'op-1' })),
    )
    expect(first.moderator).toBe(false)
    expect(second.moderator).toBe(true)
  })

  it('keeps two shared thread stores in step with the server author and refuses foreign edits', async () => {
    const { url } = await start({ loadThreads: () => [], storeThreads: () => undefined })
    class OriginSocket extends WebSocket {
      constructor(address: string) {
        super(address, { origin: ORIGIN })
      }
    }
    const schema = createSchema(basicExtensions)
    const make = (token: string) =>
      createCollabProvider({
        url,
        document: 'doc-1',
        token,
        WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
      })
    const first = make('writer')
    const second = make('other')
    const ada = createSharedThreads(first)
    const lin = createSharedThreads(second)
    const refused: string[] = []
    lin.onReject((action, reason) => refused.push(`${action.type}:${reason}`))
    first.attach(schema)
    second.attach(schema)
    stops.push(async () => {
      ada.destroy()
      lin.destroy()
      first.destroy()
      second.destroy()
    })
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))

    ada.apply({
      type: 'create',
      thread: {
        id: 't1',
        resolved: false,
        comments: [
          {
            id: 'c1',
            author: { id: 'u2', name: 'Lin' },
            body: 'Hello',
            created: '2000-01-01T00:00:00.000Z',
          },
        ],
      },
    })

    await vi.waitFor(() =>
      expect(lin.get('t1')?.comments[0]?.author).toEqual({ id: 'u1', name: 'Ada' }),
    )
    await vi.waitFor(() => expect(ada.pending).toBe(0))
    expect(ada.get('t1')?.comments[0]?.author).toEqual({ id: 'u1', name: 'Ada' })
    expect(ada.get('t1')?.comments[0]?.created).not.toBe('2000-01-01T00:00:00.000Z')

    expect(
      lin.apply({
        type: 'edit',
        threadId: 't1',
        commentId: 'c1',
        body: 'Changed',
        edited: '2026-01-01T00:00:00.000Z',
      }),
    ).toBe(true)
    await vi.waitFor(() => expect(refused).toEqual(['edit:forbidden']))
    expect(lin.get('t1')?.comments[0]?.body).toBe('Hello')
    expect(ada.get('t1')?.comments[0]?.body).toBe('Hello')
  })
})

describe('after the security review', () => {
  it('closes a writer whose update waits for missing changes and keeps the size honest', async () => {
    const { url, stored } = await start()
    const socket = client(url)
    await socket.signIn('writer')
    const source = new Y.Doc()
    source.getXmlFragment('default').push([new Y.XmlElement('paragraph')])
    const before = Y.encodeStateVector(source)
    source.getXmlFragment('default').push([new Y.XmlElement('paragraph')])
    const orphan = Y.encodeStateAsUpdate(source, before)

    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, orphan))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stored.size).toBe(0)
  })

  it('ignores a socket that closed before the upgrade and keeps accepting others', async () => {
    const { url, server } = await start({ limits: { pending: 2, pendingPerAddress: 2 } })

    for (let index = 0; index < 5; index++) {
      const socket = new PassThrough()
      socket.destroy()
      const request = new IncomingMessage(socket as never)
      request.headers = { origin: ORIGIN }
      server.handleUpgrade(request, socket, Buffer.alloc(0))
    }

    expect(await upgradeStatus(url, ORIGIN)).toBe(101)
  })

  it('counts a throwing authenticate as a failed attempt', async () => {
    const { url } = await start({
      authenticate: () => {
        throw new Error('bad token')
      },
      limits: { failuresPerMinute: 2 },
    })

    const codes: number[] = []
    for (let index = 0; index < 3; index++) {
      const socket = client(url)
      await socket.auth('forged')
      codes.push(await socket.closed)
    }

    expect(codes).toEqual([1011, 1011, CLOSE.tooMany])
  })

  it('applies a revoke that arrives while the sign-in is still running', async () => {
    const waiting: ((grant: CollabGrant | null) => void)[] = []
    const { url, server } = await start({
      authenticate: () =>
        new Promise<CollabGrant | null>((resolve) => {
          waiting.push(resolve)
        }),
    })
    const socket = client(url)
    await socket.auth('writer')
    await vi.waitFor(() => expect(waiting).toHaveLength(1))

    expect(server.revoke({ userId: 'u1' })).toBe(0)
    waiting[0]?.(grantFor('writer'))

    expect(await socket.closed).toBe(CLOSE.forbidden)
  })

  it('keeps the room alive when one sign-in is refused while another joins', async () => {
    const waiting: (() => void)[] = []
    const { url, stored } = await start({
      authenticate: ({ token }) =>
        new Promise<CollabGrant | null>((resolve) => waiting.push(() => resolve(grantFor(token)))),
      limits: { connectionsPerUser: 1 },
    })
    const first = client(url)
    const second = client(url)
    await first.auth('writer')
    await second.auth('writer')
    await vi.waitFor(() => expect(waiting).toHaveLength(2))

    for (const resolve of waiting) resolve()
    const winner = await Promise.race([
      first.take(MESSAGE.auth).then(() => first),
      second.take(MESSAGE.auth).then(() => second),
    ])
    winner.write(1, 'kept')

    await vi.waitFor(() => expect(stored.has('doc-1')).toBe(true))
  })

  it('drops only the person who uses up their share of the room', async () => {
    const { url } = await start({
      limits: {
        bytesPerSecond: 2000,
        bytesBurst: 2000,
        roomBytesPerSecond: 3000,
        roomBytesBurst: 3000,
      },
    })
    const greedy = client(url)
    const polite = client(url)
    await greedy.signIn('writer')
    await polite.signIn('other')

    greedy.write(1, 'a'.repeat(1200))
    greedy.write(1, 'b'.repeat(1200))
    expect(await greedy.closed).toBe(CLOSE.tooMany)
    polite.write(1, 'c'.repeat(500))

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(polite.socket.readyState).toBe(1)
  })

  it('keeps a light writer when someone else used up the room budget', async () => {
    const { url } = await start({
      limits: {
        bytesPerSecond: 6000,
        bytesBurst: 6000,
        roomBytesPerSecond: 3000,
        roomBytesBurst: 3000,
      },
    })
    const heavy = client(url)
    const light = client(url)
    await heavy.signIn('writer')
    await light.signIn('other')
    heavy.write(1, 'a'.repeat(2700))
    await new Promise((resolve) => setTimeout(resolve, 30))

    light.write(2, 'b'.repeat(400))
    heavy.write(1, 'c'.repeat(1000))

    expect(await heavy.closed).toBe(CLOSE.tooMany)
    expect(await outcome(light)).toBe('open')
  })

  it('caps what writers taking turns may add past the room budget', async () => {
    const { url } = await start({
      authenticate: ({ token }) => ({
        access: 'write',
        user: { id: token, name: token, color: '#1d4ed8' },
        expiresAt: Date.now() + HOUR,
      }),
      limits: {
        bytesPerSecond: 6000,
        bytesBurst: 6000,
        roomBytesPerSecond: 50,
        roomBytesBurst: 3000,
      },
    })
    const heavy = client(url)
    await heavy.signIn('heavy')
    heavy.write(1, 'a'.repeat(2900))
    await new Promise((resolve) => setTimeout(resolve, 30))
    const outcomes: (number | 'open')[] = []

    for (const name of ['t1', 't2', 't3', 't4']) {
      const turn = client(url)
      await turn.signIn(name)
      turn.write(1, 'b'.repeat(900))
      outcomes.push(await outcome(turn))
      turn.close()
    }

    expect(outcomes).toEqual(['open', 'open', 'open', CLOSE.tooMany])
  })

  it('closes a message larger than the payload limit', async () => {
    const { url } = await start({ limits: { message: 4096 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(1, 'z'.repeat(8000))

    expect(await socket.closed).toBe(1009)
  })

  it('refuses a sign-in message larger than allowed', async () => {
    const { url } = await start()
    const socket = client(url)

    await socket.auth('t'.repeat(20_000))

    expect(await socket.closed).toBe(CLOSE.tooLarge)
  })

  it('never raises access through a renewed token', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('reader')

    socket.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'other'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    socket.write(1)

    expect(decoding.readVarString(await socket.take(MESSAGE.error))).toBe('read-only')
    expect(socket.has(MESSAGE.access)).toBe(false)
  })

  it('passes the seed on at once when the holder declines it', async () => {
    const { url } = await start({ limits: { seedTimeout: 60_000 } })
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')

    first.send(MESSAGE.seed, () => undefined)

    await second.take(MESSAGE.seed)
  })

  it('closes with a server error when load does not answer in time', async () => {
    const { url, events } = await start({
      load: () => new Promise<null>(() => undefined),
      limits: { hookTimeout: 50 },
    })
    const socket = client(url)

    await socket.auth('writer')

    expect(await socket.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'load', document: 'doc-1' })
  })
})

describe('after the second review', () => {
  it('frees a sign-in slot when authenticate never answers', async () => {
    const { url } = await start({
      authenticate: ({ token }) =>
        token === 'hang' ? new Promise<null>(() => undefined) : grantFor(token),
      limits: { authConcurrency: 1, authTimeout: 50, hookTimeout: 100 },
    })
    const hanging = client(url)
    await hanging.auth('hang')
    expect(await hanging.closed).toBe(1011)
    await new Promise((resolve) => setTimeout(resolve, 120))

    const granted = await client(url).signIn('writer')

    expect(granted).toMatchObject({ access: 'write' })
  })

  it('never runs two stores of one document at the same time', async () => {
    let active = 0
    let most = 0
    const saved: StoredDocument[] = []
    const { url, events } = await start({
      store: async (_document, value) => {
        active += 1
        most = Math.max(most, active)
        await new Promise((resolve) => setTimeout(resolve, saved.length === 0 ? 150 : 5))
        saved.push(value)
        active -= 1
      },
      limits: { hookTimeout: 50 },
    })
    const socket = client(url)
    await socket.signIn('writer')
    socket.write(1, 'first')
    await vi.waitFor(() => expect(active).toBe(1))

    socket.write(1, 'second')

    await vi.waitFor(() => expect(saved).toHaveLength(2))
    expect(most).toBe(1)
    expect(events).toContainEqual({ type: 'failed', stage: 'store', document: 'doc-1' })
    const last = new Y.Doc()
    Y.applyUpdate(last, saved[1]?.state as Uint8Array)
    expect(last.getXmlFragment('default').toString()).toContain('second')
  })

  it('applies a revoke made while the document is still loading', async () => {
    const loads: ((value: null) => void)[] = []
    const { url, server } = await start({
      load: () => new Promise<null>((resolve) => loads.push(resolve)),
    })
    const socket = client(url)
    await socket.auth('writer')
    await vi.waitFor(() => expect(loads).toHaveLength(1))

    server.revoke({ document: 'doc-1' })
    loads[0]?.(null)

    expect(await socket.closed).toBe(CLOSE.forbidden)
  })

  it('groups the address the host reports by its /64 network', async () => {
    let next = 0
    const { url } = await start({
      address: () => {
        next += 1
        return `2001:db8:1:2::${next}`
      },
      limits: { pendingPerAddress: 1 },
    })
    const first = client(url)
    await first.opened

    expect(await upgradeStatus(url, ORIGIN)).toBe(429)
  })
})

describe('addressKey', () => {
  it('groups IPv6 addresses by their /64 network and unwraps mapped IPv4', async () => {
    expect(addressKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(addressKey('2001:db8:1:2:bbbb:cccc:dddd:eeee')).toBe('2001:db8:1:2::/64')
    expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(addressKey('::ffff:10.0.0.7')).toBe('10.0.0.7')
    expect(addressKey('10.0.0.7')).toBe('10.0.0.7')
  })
})

const POSITION = { type: null, tname: 'default', item: { client: 7, clock: 3 }, assoc: 0 }
const CURSOR = { anchor: POSITION, head: POSITION }

function announce(socket: Client, entries: AwarenessEntry[]): void {
  socket.send(MESSAGE.awareness, (encoder) =>
    encoding.writeVarUint8Array(encoder, encodeAwareness(entries)),
  )
}

async function presence(socket: Client): Promise<AwarenessEntry[]> {
  const decoder = await socket.take(MESSAGE.awareness)
  return readAwareness(decoding.readVarUint8Array(decoder), 100)
}

describe('presence', () => {
  it('shares a cursor under the signed-in user and drops every other field', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')

    announce(first, [
      {
        clientId: 11,
        clock: 1,
        state: { user: { name: 'Mallory', color: '#000000' }, cursor: CURSOR, script: '<x>' },
      },
    ])

    expect(await presence(second)).toEqual([
      { clientId: 11, clock: 1, state: { user: SHOWN, cursor: CURSOR } },
    ])
  })

  it('shows people already present to someone who joins and tells others when they leave', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')
    announce(first, [{ clientId: 11, clock: 1, state: { cursor: null } }])
    await presence(second)
    const third = client(url)

    await third.signIn('reader')
    const present = await presence(third)
    first.close()

    expect(present).toEqual([{ clientId: 11, clock: 1, state: { user: SHOWN, cursor: null } }])
    expect(await presence(second)).toEqual([{ clientId: 11, clock: 2, state: null }])
  })

  it('ignores a client id another person owns or held a moment ago', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')
    announce(first, [{ clientId: 11, clock: 1, state: { cursor: null } }])
    await presence(second)

    announce(second, [{ clientId: 11, clock: 5, state: { cursor: CURSOR } }])
    announce(second, [{ clientId: 11, clock: 6, state: null }])
    first.close()
    expect(await presence(second)).toEqual([{ clientId: 11, clock: 2, state: null }])
    announce(second, [{ clientId: 11, clock: 7, state: { cursor: CURSOR } }])
    const third = client(url)
    await third.signIn('reader')
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(second.socket.readyState).toBe(1)
    expect(third.has(MESSAGE.awareness)).toBe(false)
  })

  it('skips an entry whose clock is out of range', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')

    announce(first, [{ clientId: 11, clock: 2 ** 40, state: { cursor: null } }])
    announce(first, [{ clientId: 12, clock: 1, state: { cursor: null } }])

    expect(await presence(second)).toEqual([
      { clientId: 12, clock: 1, state: { user: SHOWN, cursor: null } },
    ])
    expect(first.socket.readyState).toBe(1)
  })

  it('lets the same person take over their client id after reconnecting', async () => {
    const { url } = await start()
    const old = client(url)
    const watcher = client(url)
    await old.signIn('writer')
    await watcher.signIn('other')
    announce(old, [{ clientId: 11, clock: 4, state: { cursor: null } }])
    await presence(watcher)
    const fresh = client(url)
    await fresh.signIn('writer')

    announce(fresh, [{ clientId: 11, clock: 5, state: { cursor: CURSOR } }])

    expect(await presence(watcher)).toEqual([
      { clientId: 11, clock: 5, state: { user: SHOWN, cursor: CURSOR } },
    ])
    expect(fresh.socket.readyState).toBe(1)
  })

  it('closes someone who sends a cursor outside the shared document or too many ids', async () => {
    const { url } = await start()
    const outside = client(url)
    const many = client(url)
    await outside.signIn('writer')
    await many.signIn('other')

    announce(outside, [
      {
        clientId: 11,
        clock: 1,
        state: { cursor: { anchor: { ...POSITION, tname: 'secret' }, head: POSITION } },
      },
    ])
    announce(
      many,
      [20, 21, 22, 23, 24].map((clientId) => ({ clientId, clock: 1, state: { cursor: null } })),
    )

    expect(await outside.closed).toBe(CLOSE.badMessage)
    expect(await many.closed).toBe(CLOSE.badMessage)
  })

  it('limits the size and the rate of presence messages', async () => {
    const { url } = await start({ limits: { awarenessPerSecond: 3 } })
    const large = client(url)
    const fast = client(url)
    await large.signIn('writer')
    await fast.signIn('other')

    announce(large, [{ clientId: 11, clock: 1, state: { cursor: null, pad: 'p'.repeat(3000) } }])
    for (let clock = 1; clock <= 5; clock++) {
      announce(fast, [{ clientId: 12, clock, state: { cursor: null } }])
    }

    expect(await large.closed).toBe(CLOSE.tooLarge)
    expect(await fast.closed).toBe(CLOSE.tooMany)
  })

  it('shares the cursor field the browser provider sets', async () => {
    const { url } = await start()
    class OriginSocket extends WebSocket {
      constructor(address: string) {
        super(address, { origin: ORIGIN })
      }
    }
    const make = (token: string) =>
      createCollabProvider({
        url,
        document: 'doc-1',
        token,
        WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
      })
    const first = make('writer')
    const second = make('other')
    stops.push(async () => {
      first.destroy()
      second.destroy()
    })
    first.attach(createSchema(basicExtensions))
    second.attach(createSchema(basicExtensions))
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))

    first.awareness.setLocalStateField('cursor', CURSOR)

    await vi.waitFor(() =>
      expect(second.awareness.getStates().get(first.doc.clientID)).toEqual({
        user: SHOWN,
        cursor: CURSOR,
      }),
    )
  })
})

const TRACKED = [...basicExtensions, TrackChanges]
const SCHEMA = createSchema(TRACKED)
const Note = defineExtension({
  name: 'note',
  defaultOptions: {},
  marks: () => ({
    note: {
      attrs: { id: {}, author: {}, name: {}, time: {} },
      excludes: '',
      toDOM: () => ['span', 0],
    },
  }),
})
const NOTED = createSchema([...TRACKED, Note])

function push(socket: Client, change: (fragment: Y.XmlFragment, doc: Y.Doc) => void): void {
  const updates: Uint8Array[] = []
  const listen = (update: Uint8Array): void => {
    updates.push(update)
  }
  socket.doc.on('update', listen)
  socket.doc.transact(() => change(socket.doc.getXmlFragment('default'), socket.doc))
  socket.doc.off('update', listen)
  socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, Y.mergeUpdates(updates)))
}

const outcome = (socket: Client): Promise<number | 'open'> =>
  Promise.race([socket.closed, new Promise<'open'>((resolve) => setTimeout(resolve, 150, 'open'))])

async function tracked(socket: Client, token: string): Promise<void> {
  await socket.auth(token, 'doc-1', await schemaFingerprint(SCHEMA))
  readJson(await socket.take(MESSAGE.auth))
}

async function catchUp(socket: Client): Promise<void> {
  socket.send(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, socket.doc))
  for (;;) {
    const decoder = await socket.take(MESSAGE.sync)
    const kind = decoding.readVarUint(decoder)
    if (kind === 0) continue
    Y.applyUpdate(socket.doc, decoding.readVarUint8Array(decoder))
    if (kind === 1) return
  }
}

const change = (user: { id: string; name: string }, id = createChangeId()) => ({
  id,
  author: user.id,
  name: user.name,
  time: '2026-11-26T10:00:00.000Z',
})

function paragraph(text: string, attributes?: Record<string, unknown>): Y.XmlElement {
  const element = new Y.XmlElement('paragraph')
  const content = new Y.XmlText()
  content.insert(0, text, attributes)
  element.insert(0, [content])
  return element
}

describe('checking changes against the schema', () => {
  it('accepts a rich document written by the editor and stores it', async () => {
    const { url, stored, events } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'writer')
    const schema = SCHEMA
    const { bold, link, insertion } = schema.marks as Record<
      'bold' | 'link' | 'insertion',
      MarkType
    >
    const doc = schema.node('doc', null, [
      schema.node('heading', { level: 2 }, [schema.text('Title')]),
      schema.node('paragraph', { change: { kind: 'insert', ...change(WRITER) } }, [
        schema.text('bold', [bold.create()]),
        schema.text('link', [link.create({ href: 'https://example.test/' })]),
        schema.node('hardBreak'),
        schema.text('added', [insertion.create(change(WRITER))]),
      ]),
      schema.node('blockquote', null, [schema.node('paragraph', null, [schema.text('quoted')])]),
    ])

    push(socket, (fragment) => prosemirrorToYXmlFragment(doc, fragment))

    expect(await outcome(socket)).toBe('open')
    await vi.waitFor(() => expect(stored.size).toBe(1))
    expect(events.filter((event) => event.type === 'failed')).toEqual([])
  })

  it('reports who emptied an element its content rule needs filled, without closing them', async () => {
    const { url, events } = await start()
    const socket = client(url)
    await socket.signIn('writer')
    push(socket, (fragment) => {
      const quote = new Y.XmlElement('blockquote')
      quote.insert(0, [paragraph('quoted')])
      fragment.push([quote, paragraph('after')])
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    const before = events.filter((event) => event.type === 'failed')

    push(socket, (fragment) => (fragment.get(0) as Y.XmlElement).delete(0, 1))

    await vi.waitFor(() =>
      expect(events).toContainEqual({
        type: 'failed',
        stage: 'check',
        document: 'doc-1',
        userId: WRITER.id,
      }),
    )
    expect(before).toEqual([])
    expect(await outcome(socket)).toBe('open')
  })

  it('does not report a whole nested quote someone deleted', async () => {
    const { url, events } = await start()
    const socket = client(url)
    await socket.signIn('writer')
    push(socket, (fragment) => {
      const inner = new Y.XmlElement('blockquote')
      inner.insert(0, [paragraph('inner')])
      const outer = new Y.XmlElement('blockquote')
      outer.insert(0, [inner])
      fragment.push([outer, paragraph('after')])
    })
    await new Promise((resolve) => setTimeout(resolve, 30))

    push(socket, (fragment) => fragment.delete(0, 1))
    await new Promise((resolve) => setTimeout(resolve, 60))

    expect(events.filter((event) => event.type === 'failed')).toEqual([])
    expect(await outcome(socket)).toBe('open')
  })

  it('accepts edits that build on content already on the server', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')
    push(first, (fragment) => fragment.push([paragraph('Hello')]))
    await catchUp(second)

    push(second, (fragment) => {
      const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText
      text.insert(5, ' world')
      text.format(0, 5, { bold: {} })
      fragment.delete(0, 0)
      fragment.push([paragraph('next')])
    })

    expect(await outcome(second)).toBe('open')
    expect(await outcome(first)).toBe('open')
  })

  const refused: [string, (fragment: Y.XmlFragment, doc: Y.Doc) => void][] = [
    ['an unknown root type', (_fragment, doc) => doc.getMap('other').set('x', 1)],
    ['an unknown element', (fragment) => fragment.push([new Y.XmlElement('script')])],
    ['text at the top level', (fragment) => fragment.push([new Y.XmlText('x')])],
    [
      'a paragraph inside a paragraph',
      (fragment) => {
        const outer = new Y.XmlElement('paragraph')
        outer.insert(0, [new Y.XmlElement('paragraph')])
        fragment.push([outer])
      },
    ],
    [
      'an attribute value its validator rejects',
      (fragment) => {
        const heading = new Y.XmlElement('heading')
        heading.setAttribute('level', 99 as unknown as string)
        fragment.push([heading])
      },
    ],
    [
      'an attribute the node does not have',
      (fragment) => {
        const element = paragraph('x')
        element.setAttribute('onclick', 'alert(1)')
        fragment.push([element])
      },
    ],
    ['an unknown mark', (fragment) => fragment.push([paragraph('x', { script: {} })])],
    [
      'a mark with a suffix the editor does not add',
      (fragment) => fragment.push([paragraph('x', { 'bold--x': {} })]),
    ],
    [
      'a link the validator rejects',
      (fragment) => fragment.push([paragraph('x', { link: { href: 'javascript:alert(1)' } })]),
    ],
    [
      'an embed inside text',
      (fragment) => {
        const element = paragraph('x')
        fragment.push([element])
        ;(element.get(0) as Y.XmlText).insertEmbed(0, { image: 'x' })
      },
    ],
    [
      'binary content',
      (fragment) => (fragment as unknown as Y.Array<unknown>).insert(0, [new Uint8Array([1])]),
    ],
    [
      'a sub-document',
      (fragment) => (fragment as unknown as Y.Array<unknown>).insert(0, [new Y.Doc()]),
    ],
    ['plain JSON', (fragment) => (fragment as unknown as Y.Array<unknown>).insert(0, [{ a: 1 }])],
  ]

  it.each(refused)('closes a writer who sends %s', async (_name, change) => {
    const { url, stored } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    push(socket, change)

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stored.size).toBe(0)
  })

  it('accepts a known mark under the suffix the editor adds to overlapping marks', async () => {
    const extensions = [...basicExtensions, Comments]
    const { url } = await start({ extensions })
    const socket = client(url)
    await socket.auth('writer', 'doc-1', await schemaFingerprint(createSchema(extensions)))
    await socket.take(MESSAGE.auth)
    push(socket, (fragment) => {
      const heading = new Y.XmlElement('heading')
      heading.setAttribute('level', 2 as unknown as string)
      fragment.push([heading, paragraph('x', { 'comment--Ab3d+9/h': { id: 'thread-1' } })])
    })

    expect(await outcome(socket)).toBe('open')
  })

  it('refuses content nested deeper than the limit', async () => {
    const { url } = await start({ limits: { depth: 4 } })
    const nest = (levels: number): Y.XmlElement => {
      let inner = paragraph('deep')
      for (let level = 0; level < levels; level++) {
        const quote = new Y.XmlElement('blockquote')
        quote.insert(0, [inner])
        inner = quote
      }
      return inner
    }
    const shallow = client(url)
    const deep = client(url)
    await shallow.signIn('writer')
    await deep.signIn('writer')

    push(shallow, (fragment) => fragment.push([nest(2)]))
    push(deep, (fragment) => fragment.push([nest(3)]))

    expect(await outcome(shallow)).toBe('open')
    expect(await deep.closed).toBe(CLOSE.invalidUpdate)
  })

  it('defaults the depth limit to the editing depth limit of the editor', () => {
    expect(DEFAULT_LIMITS.depth).toBe(MAX_EDIT_DEPTH)
  })

  it('accepts the deepest content the editor makes and refuses one level more', async () => {
    const { url } = await start()
    const nest = (levels: number): Y.XmlElement => {
      let inner = paragraph('deep')
      for (let level = 0; level < levels; level++) {
        const quote = new Y.XmlElement('blockquote')
        quote.insert(0, [inner])
        inner = quote
      }
      return inner
    }
    const limit = client(url)
    const deeper = client(url)
    await limit.signIn('writer')
    await deeper.signIn('writer')

    push(limit, (fragment) => fragment.push([nest(MAX_EDIT_DEPTH - 2)]))
    push(deeper, (fragment) => fragment.push([nest(MAX_EDIT_DEPTH - 1)]))

    expect(await outcome(limit)).toBe('open')
    expect(await deeper.closed).toBe(CLOSE.invalidUpdate)
  })

  it('checks a long chain of separately formatted pieces without running out of stack', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    push(socket, (fragment) => {
      const element = paragraph('')
      fragment.push([element])
      const text = element.get(0) as Y.XmlText
      text.applyDelta(
        Array.from({ length: 12_000 }, (_, index) => ({
          insert: 'ab',
          attributes: index % 2 === 0 ? { bold: {} } : { italic: {} },
        })),
      )
    })

    expect(await outcome(socket)).toBe('open')
  }, 20_000)

  it('refuses a long string, too many changes or too many deletions at once', async () => {
    const { url } = await start({
      limits: { stringLength: 10, updateStructs: 20, deleteRanges: 2 },
    })
    const long = client(url)
    const many = client(url)
    const deleting = client(url)
    await long.signIn('writer')
    await many.signIn('writer')
    await deleting.signIn('writer')

    push(long, (fragment) => fragment.push([paragraph('x'.repeat(11))]))
    push(many, (fragment) => {
      for (let index = 0; index < 10; index++) fragment.push([paragraph('x')])
    })
    push(deleting, (fragment) => {
      for (let index = 0; index < 6; index++) fragment.push([paragraph('x')])
    })
    expect(await outcome(deleting)).toBe('open')
    push(deleting, (fragment) => {
      fragment.delete(4, 1)
      fragment.delete(2, 1)
      fragment.delete(0, 1)
    })

    expect(await long.closed).toBe(CLOSE.tooLarge)
    expect(await many.closed).toBe(CLOSE.tooLarge)
    expect(await deleting.closed).toBe(CLOSE.tooLarge)
    expect([long, many, deleting].map((socket) => socket.closeReason)).toEqual([
      'update',
      'update',
      'update',
    ])
  })

  it('refuses changes written under a client id someone else is using', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')
    announce(first, [{ clientId: first.doc.clientID, clock: 1, state: { cursor: null } }])
    await presence(second)
    second.doc.clientID = first.doc.clientID

    push(second, (fragment) => fragment.push([paragraph('mine')]))

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses changes and cursors under a client id another person already wrote with', async () => {
    const { url } = await start()
    const first = client(url)
    const second = client(url)
    await first.signIn('writer')
    await second.signIn('other')
    push(first, (fragment) => fragment.push([paragraph('first')]))
    await catchUp(second)
    first.socket.terminate()
    second.doc.clientID = first.doc.clientID
    const watcher = client(url)
    await watcher.signIn('writer')

    announce(second, [{ clientId: first.doc.clientID, clock: 1, state: { cursor: null } }])
    push(second, (fragment) => fragment.push([paragraph('taken over')]))

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
    expect(watcher.has(MESSAGE.awareness)).toBe(false)
  })

  it('keeps who wrote with a client id after the document is stored and loaded again', async () => {
    const { url, stored } = await start()
    const first = client(url)
    await first.signIn('writer')
    push(first, (fragment) => fragment.push([paragraph('first')]))
    await vi.waitFor(() =>
      expect(stored.get('doc-1')?.owners).toEqual([[first.doc.clientID, WRITER.id]]),
    )
    first.close()
    await first.closed
    await new Promise((resolve) => setTimeout(resolve, 100))
    const second = client(url)
    await second.signIn('other')
    await catchUp(second)
    second.doc.clientID = first.doc.clientID

    push(second, (fragment) => fragment.push([paragraph('taken over')]))

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses stored owners that are not client id and user id pairs', async () => {
    const { url, events } = await start({
      load: () => ({ state: new Uint8Array([0, 0]), epoch: 'e1', owners: [['x', 'u1']] as never }),
    })
    const socket = client(url)

    await socket.auth('writer')

    expect(await socket.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'load', document: 'doc-1' })
  })

  it('lets anyone move a suggestion of someone else but not copy or forge one', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    const third = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    await tracked(third, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('first', { insertion: known })]))
    await catchUp(second)
    await catchUp(third)

    push(second, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(2, 3)
      fragment.push([paragraph('rst', { insertion: known })])
    })
    expect(await outcome(second)).toBe('open')
    push(second, (fragment) => fragment.push([paragraph('mine', { insertion: change(OTHER) })]))
    expect(await outcome(second)).toBe('open')
    push(third, (fragment) => fragment.push([paragraph('copied', { insertion: known })]))
    push(second, (fragment) => fragment.push([paragraph('forged', { insertion: change(WRITER) })]))

    expect(await third.closed).toBe(CLOSE.invalidUpdate)
    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses text slipped inside someone else’s suggestion so it reads as theirs', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('pay the invoice', { insertion: known })]))
    await catchUp(second)

    push(second, (fragment) =>
      ((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(4, 'not ', {
        insertion: known,
      }),
    )

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('accepts plain text or your own suggestion typed inside someone else’s suggestion', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    push(first, (fragment) =>
      fragment.push([paragraph('pay the invoice', { insertion: change(WRITER) })]),
    )
    await catchUp(second)
    const text = () =>
      (second.doc.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText

    push(second, () => text().insert(4, 'not ', {}))
    push(second, () => text().insert(8, 'yet ', { insertion: change(OTHER) }))

    expect(await outcome(second)).toBe('open')
    expect(
      text()
        .toDelta()
        .map((part: { insert: string }) => part.insert),
    ).toEqual(['pay ', 'not ', 'yet ', 'the invoice'])
  })

  it('refuses your own suggestion dated further ahead than the allowed clock skew', async () => {
    const { url } = await start({ extensions: TRACKED, limits: { clockSkew: 60_000 } })
    const [late, early, offline] = [client(url), client(url), client(url)]
    for (const socket of [late, early, offline]) await tracked(socket, 'writer')
    const dated = (offset: number) => ({
      ...change(WRITER),
      time: new Date(Date.now() + offset).toISOString(),
    })

    push(early, (fragment) => fragment.push([paragraph('soon', { insertion: dated(30_000) })]))
    push(offline, (fragment) =>
      fragment.push([paragraph('old', { insertion: dated(-86_400_000) })]),
    )
    push(late, (fragment) => fragment.push([paragraph('later', { insertion: dated(3_600_000) })]))

    expect(await outcome(early)).toBe('open')
    expect(await outcome(offline)).toBe('open')
    expect(await late.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses to dress up other text as a moved suggestion', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    await tracked(first, 'writer')
    const known = change(WRITER)
    const block = { kind: 'insert', ...change(WRITER) }
    push(first, (fragment) => {
      const element = paragraph('first', { insertion: known })
      element.setAttribute('change', block as unknown as string)
      fragment.push([element, paragraph('plain words')])
    })
    const attacks: ((fragment: Y.XmlFragment) => void)[] = [
      (fragment) => {
        ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(4, 1)
        ;((fragment.get(1) as Y.XmlElement).get(0) as Y.XmlText).format(0, 5, { insertion: known })
      },
      (fragment) => {
        ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(1, 4)
        fragment.push([paragraph('EVIL', { insertion: known })])
      },
      (fragment) => {
        ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(4, 1)
        const element = paragraph('Transfer the budget')
        element.setAttribute('change', block as unknown as string)
        fragment.push([element])
      },
    ]

    for (const attack of attacks) {
      const socket = client(url)
      await tracked(socket, 'other')
      await catchUp(socket)
      push(socket, attack)
      expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    }
    const splitter = client(url)
    await tracked(splitter, 'other')
    await catchUp(splitter)
    push(splitter, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(2, 3)
      const element = paragraph('rst', { insertion: known })
      element.setAttribute('change', block as unknown as string)
      fragment.insert(1, [element])
    })
    expect(await outcome(splitter)).toBe('open')
  })

  it('keeps only part of someone else’s suggestion like an in-place delete', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('do not pay', { insertion: known })]))
    await catchUp(second)

    push(second, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(0, 10)
      fragment.push([paragraph('pay', { insertion: known })])
    })

    expect(await outcome(second)).toBe('open')
  })

  it('lets a writer delete part of someone else’s suggestion while splitting it', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('hello world', { insertion: known })]))
    await catchUp(second)

    push(second, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(3, 8)
      fragment.push([paragraph('rld', { insertion: known })])
    })

    expect(await outcome(second)).toBe('open')
  })

  it('lets a writer move two paragraphs of one suggestion in reverse order', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) =>
      fragment.push([
        paragraph('abc', { insertion: known }),
        paragraph('def', { insertion: known }),
      ]),
    )
    await catchUp(second)

    push(second, (fragment) => {
      fragment.delete(0, 2)
      fragment.push([
        paragraph('def', { insertion: known }),
        paragraph('abc', { insertion: known }),
      ])
    })

    expect(await outcome(second)).toBe('open')
  })

  it('refuses moved suggestion text that was not deleted from under it', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    await tracked(first, 'writer')
    const known = change(WRITER)
    const another = change(WRITER)
    push(first, (fragment) =>
      fragment.push([
        paragraph('pay', { insertion: known }),
        paragraph('pay', { insertion: another }),
      ]),
    )
    const text = (fragment: Y.XmlFragment, index: number) =>
      (fragment.get(index) as Y.XmlElement).get(0) as Y.XmlText
    const attacks: ((fragment: Y.XmlFragment) => void)[] = [
      (fragment) => {
        text(fragment, 0).delete(0, 3)
        fragment.push([
          paragraph('pay', { insertion: known }),
          paragraph('pay', { insertion: known }),
        ])
      },
      (fragment) => {
        text(fragment, 0).delete(0, 3)
        fragment.push([paragraph('pay!', { insertion: known })])
      },
      (fragment) => {
        text(fragment, 0).delete(0, 3)
        fragment.push([paragraph('p a y', { insertion: known })])
      },
      (fragment) => {
        text(fragment, 1).delete(0, 3)
        fragment.push([paragraph('pay', { insertion: known })])
      },
      (fragment) => {
        text(fragment, 0).delete(0, 3)
        fragment.push([paragraph('pay', { insertion: change(WRITER) })])
      },
    ]

    for (const attack of attacks) {
      const socket = client(url)
      await tracked(socket, 'other')
      await catchUp(socket)
      push(socket, attack)
      expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    }
    const mover = client(url)
    await tracked(mover, 'other')
    await catchUp(mover)
    push(mover, (fragment) => {
      text(fragment, 0).delete(0, 3)
      fragment.push([paragraph('pay', { insertion: known })])
    })
    expect(await outcome(mover)).toBe('open')
  })

  it('refuses scrambling moved suggestion text inside one paragraph', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('abcdef', { insertion: known })]))
    await catchUp(second)

    push(second, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(0, 6)
      const content = new Y.XmlText()
      content.insert(0, 'def', { insertion: known })
      content.insert(3, ' ', {})
      content.insert(4, 'abc', { insertion: known })
      const element = new Y.XmlElement('paragraph')
      element.insert(0, [content])
      fragment.push([element])
    })

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses moved suggestion text whose changes run in another order than the text', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const known = change(WRITER)
    push(first, (fragment) => fragment.push([paragraph('ab', { insertion: known })]))
    await catchUp(second)

    push(second, (fragment) => {
      ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(0, 2)
      const content = new Y.XmlText()
      content.insert(0, 'a', { insertion: known })
      content.insert(0, 'b', { insertion: known })
      const element = new Y.XmlElement('paragraph')
      element.insert(0, [content])
      fragment.push([element])
    })

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses interleaving two moved paragraphs of a suggestion', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    await tracked(first, 'writer')
    const known = change(WRITER)
    push(first, (fragment) =>
      fragment.push([
        paragraph('abc', { insertion: known }),
        paragraph('def', { insertion: known }),
      ]),
    )
    const moveInto = (pieces: string[]) => (fragment: Y.XmlFragment) => {
      for (const index of [0, 1]) {
        ;((fragment.get(index) as Y.XmlElement).get(0) as Y.XmlText).delete(0, 3)
      }
      const content = new Y.XmlText()
      let at = 0
      for (const [index, piece] of pieces.entries()) {
        content.insert(at, piece, index % 2 === 0 ? { insertion: known } : {})
        at += piece.length
      }
      const element = new Y.XmlElement('paragraph')
      element.insert(0, [content])
      fragment.push([element])
    }
    const interleaved = client(url)
    await tracked(interleaved, 'other')
    await catchUp(interleaved)

    push(interleaved, moveInto(['ab', 'x', 'de', 'y', 'c']))
    expect(await interleaved.closed).toBe(CLOSE.invalidUpdate)

    const grouped = client(url)
    await tracked(grouped, 'other')
    await catchUp(grouped)
    push(grouped, moveInto(['de', 'x', 'ab', 'y', 'c']))
    expect(await outcome(grouped)).toBe('open')
  })

  it('refuses an empty new block carrying someone else’s block change', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const block = { kind: 'insert', ...change(WRITER) }
    push(first, (fragment) => {
      const element = paragraph('first')
      element.setAttribute('change', block as unknown as string)
      fragment.push([element])
    })
    await catchUp(second)

    push(second, (fragment) => {
      const element = paragraph('')
      element.setAttribute('change', block as unknown as string)
      fragment.insert(0, [element])
    })

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses two empty blocks or another change for one deleted changed block', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    await tracked(first, 'writer')
    const block = { kind: 'insert', ...change(WRITER) }
    const changed = (value: unknown) => {
      const element = paragraph('')
      element.setAttribute('change', value as string)
      return element
    }
    push(first, (fragment) => fragment.push([changed(block), paragraph('plain')]))
    const attacks: ((fragment: Y.XmlFragment) => void)[] = [
      (fragment) => {
        fragment.delete(0, 1)
        fragment.insert(0, [changed(block), changed(block)])
      },
      (fragment) => {
        fragment.delete(0, 1)
        fragment.insert(0, [changed({ kind: 'insert', ...change(WRITER) })])
      },
    ]

    for (const attack of attacks) {
      const socket = client(url)
      await tracked(socket, 'other')
      await catchUp(socket)
      push(socket, attack)
      expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    }
  })

  it('accepts Enter at the start of someone else’s changed block as the editor writes it', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    await tracked(first, 'writer')
    const block = { kind: 'insert', ...change(WRITER) }
    push(first, (fragment) => {
      const element = paragraph('cd')
      element.setAttribute('change', block as unknown as string)
      fragment.push([paragraph('ab'), element])
    })
    const split = (empty: unknown) => (fragment: Y.XmlFragment, doc: Y.Doc) => {
      const { doc: before, meta } = initProseMirrorDoc(fragment, SCHEMA)
      const blank = SCHEMA.nodes.paragraph?.create({ change: empty }) as ProseMirrorNode
      const after = before.copy(Fragment.from([before.child(0), blank, before.child(1)]))
      updateYFragment(doc, fragment, after, meta)
    }
    const kept = client(url)
    await tracked(kept, 'other')
    await catchUp(kept)

    push(kept, split(block))
    expect(await kept.closed).toBe(CLOSE.invalidUpdate)

    for (const empty of [null, { kind: 'insert', ...change(OTHER) }]) {
      const socket = client(url)
      await tracked(socket, 'other')
      await catchUp(socket)
      push(socket, split(empty))
      expect(await outcome(socket)).toBe('open')
    }
  })

  it('takes back your own changes after the server lost them', async () => {
    const { url } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'other')
    socket.doc
      .getXmlFragment('default')
      .push([paragraph('kept offline'), paragraph('mine', { insertion: change(OTHER) })])

    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, Y.encodeStateAsUpdate(socket.doc)))

    expect(await outcome(socket)).toBe('open')
  })

  it('refuses someone else’s suggestions resent after the server lost them', async () => {
    const { url } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'other')
    socket.doc.getXmlFragment('default').push([paragraph('theirs', { insertion: change(WRITER) })])

    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, Y.encodeStateAsUpdate(socket.doc)))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('lets a writer recreate someone else’s empty changed block', async () => {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    const block = { kind: 'insert', ...change(WRITER) }
    push(first, (fragment) => {
      const element = paragraph('')
      element.setAttribute('change', block as unknown as string)
      fragment.push([element, paragraph('plain')])
    })
    await catchUp(second)

    push(second, (fragment) => {
      fragment.delete(0, 1)
      const element = paragraph('')
      element.setAttribute('change', block as unknown as string)
      fragment.insert(1, [element])
    })

    expect(await outcome(second)).toBe('open')
  })

  it('refuses an item that points ahead to a later change of its own client', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarUint(encoder, 2)
    encoding.writeVarUint(encoder, 7)
    encoding.writeVarUint(encoder, 0)
    encoding.writeUint8(encoder, 0x80 | 7)
    encoding.writeVarUint(encoder, 7)
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarUint(encoder, 3)
    encoding.writeVarString(encoder, 'paragraph')
    encoding.writeUint8(encoder, 7)
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarString(encoder, 'default')
    encoding.writeVarUint(encoder, 3)
    encoding.writeVarString(encoder, 'paragraph')
    encoding.writeVarUint(encoder, 0)

    socket.send(MESSAGE.sync, (message) => writeUpdate(message, encoding.toUint8Array(encoder)))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses a value hidden behind __proto__', async () => {
    const { url } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'writer')
    const source = new Y.Doc()
    const element = paragraph('x')
    element.setAttribute('change', {
      ZZZZZZZZZ: { kind: 'insert', ...change(OTHER) },
    } as unknown as string)
    source.getXmlFragment('default').push([element])
    const bytes = Buffer.from(Y.encodeStateAsUpdate(source))
    bytes.write('__proto__', bytes.indexOf('ZZZZZZZZZ'))

    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, new Uint8Array(bytes)))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('checks a change that starts inside content the server already has where it lands', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')
    push(socket, (fragment) => fragment.push([paragraph('hello')]))
    const base = Y.encodeStateAsUpdate(socket.doc)
    push(socket, (fragment) => {
      const heading = new Y.XmlElement('heading')
      fragment.push([heading])
      heading.setAttribute('level', 2 as unknown as string)
    })
    const stale = new Y.Doc()
    Y.applyUpdate(stale, base)
    stale.clientID = socket.doc.clientID
    const before = Y.encodeStateVector(stale)
    ;((stale.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(
      0,
      'XXXX',
    )

    socket.send(MESSAGE.sync, (encoder) =>
      writeUpdate(encoder, Y.encodeStateAsUpdate(stale, before)),
    )

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
    const watcher = client(url)
    await watcher.signIn('other')
    await catchUp(watcher)
    const heading = watcher.doc.getXmlFragment('default').get(1) as Y.XmlElement
    expect(heading.getAttributes()).toEqual({ level: 2 })
  })

  it('refuses a block change under another name', async () => {
    const { url } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'other')
    push(socket, (fragment) => {
      const element = paragraph('x')
      element.setAttribute('change', { kind: 'insert', ...change(WRITER) } as unknown as string)
      fragment.push([element])
    })

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses to open a stored document that breaks the schema', async () => {
    const source = new Y.Doc()
    source.getXmlFragment('default').push([new Y.XmlElement('script')])
    const { url, events } = await start({
      load: () => ({ state: Y.encodeStateAsUpdate(source), epoch: 'stored-epoch' }),
    })
    const socket = client(url)
    await socket.auth('writer')

    expect(await socket.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'check', document: 'doc-1' })
    expect(events).toContainEqual({ type: 'failed', stage: 'load', document: 'doc-1' })
  })

  it('opens a stored document larger than the limits for a single change', async () => {
    const source = new Y.Doc()
    for (let index = 0; index < 10; index++) {
      source.getXmlFragment('default').push([paragraph(`paragraph ${index}`)])
    }
    source.getXmlFragment('default').delete(0, 1)
    source.getXmlFragment('default').delete(2, 1)
    source.getXmlFragment('default').delete(4, 1)
    const { url } = await start({
      load: () => ({ state: Y.encodeStateAsUpdate(source), epoch: 'stored-epoch' }),
      limits: { updateStructs: 5, deleteRanges: 1 },
    })
    const socket = client(url)

    expect(await socket.signIn('writer')).toMatchObject({ access: 'write' })
  })

  it('refuses a new element that lacks an attribute without a default', async () => {
    const Figure = defineExtension({
      name: 'figure',
      defaultOptions: {},
      nodes: () => ({
        figure: { group: 'block', atom: true, attrs: { src: {} }, toDOM: () => ['figure'] },
      }),
    })
    const extensions = [...basicExtensions, Figure]
    const { url } = await start({ extensions })
    const print = await schemaFingerprint(createSchema(extensions))
    const complete = client(url)
    const missing = client(url)
    await complete.auth('writer', 'doc-1', print)
    await missing.auth('writer', 'doc-1', print)
    await complete.take(MESSAGE.auth)
    await missing.take(MESSAGE.auth)

    push(complete, (fragment) => {
      const figure = new Y.XmlElement('figure')
      figure.setAttribute('src', 'a.png')
      fragment.push([figure])
    })
    push(missing, (fragment) => fragment.push([new Y.XmlElement('figure')]))

    expect(await outcome(complete)).toBe('open')
    expect(await missing.closed).toBe(CLOSE.invalidUpdate)
  })

  it('still stores a document that breaks the content rules and reports it', async () => {
    const { url, stored, events } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    push(socket, (fragment) => {
      const quote = new Y.XmlElement('blockquote')
      quote.insert(0, [paragraph('quoted')])
      fragment.push([quote])
    })
    push(socket, (fragment) => (fragment.get(0) as Y.XmlElement).delete(0, 1))

    expect(await outcome(socket)).toBe('open')
    await vi.waitFor(() => expect(stored.size).toBe(1))
    expect(events).toContainEqual({ type: 'failed', stage: 'check', document: 'doc-1' })
  })

  it('refuses a new element whose children break the content rules', async () => {
    const Card = defineExtension({
      name: 'card',
      defaultOptions: {},
      nodes: () => ({
        card: { group: 'block', content: 'heading paragraph+', toDOM: () => ['section', 0] },
      }),
    })
    const extensions = [...basicExtensions, Card]
    const { url } = await start({ extensions })
    const print = await schemaFingerprint(createSchema(extensions))
    const [fine, empty, backwards, short] = [client(url), client(url), client(url), client(url)]
    for (const socket of [fine, empty, backwards, short]) {
      await socket.auth('writer', 'doc-1', print)
      await socket.take(MESSAGE.auth)
    }
    const heading = () => {
      const element = new Y.XmlElement('heading')
      element.setAttribute('level', 2 as never)
      element.insert(0, [new Y.XmlText('Title')])
      return element
    }
    const card = (children: Y.XmlElement[]) => {
      const element = new Y.XmlElement('card')
      element.insert(0, children)
      return element
    }

    push(fine, (fragment) => fragment.push([card([heading(), paragraph('one'), paragraph('two')])]))
    push(empty, (fragment) => fragment.push([new Y.XmlElement('blockquote')]))
    push(backwards, (fragment) => fragment.push([card([paragraph('one'), heading()])]))
    push(short, (fragment) => fragment.push([card([heading()])]))

    expect(await outcome(fine)).toBe('open')
    expect(await empty.closed).toBe(CLOSE.invalidUpdate)
    expect(await backwards.closed).toBe(CLOSE.invalidUpdate)
    expect(await short.closed).toBe(CLOSE.invalidUpdate)
  })
})

describe('shared comments', () => {
  const T0 = '2026-01-02T03:04:05.000Z'
  const ownThread = (id: string, author = OTHER) => ({
    id,
    resolved: false,
    comments: [{ id: 'c1', author: { id: author.id, name: author.name }, body: 'Hi', created: T0 }],
  })

  async function startThreads(
    initial: unknown = [],
    overrides: Partial<CollabServerOptions> = {},
  ): Promise<Harness & { saved: Map<string, unknown> }> {
    const saved = new Map<string, unknown>()
    const harness = await start({
      loadThreads: () => initial,
      storeThreads: (document, threads) => {
        saved.set(document, threads)
      },
      ...overrides,
    })
    return { ...harness, saved }
  }

  function op(socket: Client, opId: string, action: unknown): void {
    socket.socket.send(encodeJson(MESSAGE.threads, { opId, action }))
  }

  async function threadsMessage(socket: Client): Promise<Record<string, unknown>> {
    return readJson(await socket.take(MESSAGE.threads)) as Record<string, unknown>
  }

  async function joined(url: string, token: string): Promise<Client> {
    const socket = client(url)
    await socket.signIn(token)
    expect(await threadsMessage(socket)).toMatchObject({ type: 'threads' })
    return socket
  }

  it('writes a new thread under the signed-in person and the server time', async () => {
    const { url, saved } = await startThreads()
    const writer = await joined(url, 'writer')
    const other = await joined(url, 'other')

    op(writer, 'op-1', {
      type: 'create',
      thread: {
        id: 't1',
        resolved: true,
        comments: [
          { id: 'c1', author: { id: 'u2', name: 'Lin' }, body: 'Look', created: T0, edited: T0 },
        ],
      },
    })

    const ack = await threadsMessage(writer)
    const seen = await threadsMessage(other)
    expect(ack).toMatchObject({ type: 'action', opId: 'op-1' })
    expect(seen).not.toHaveProperty('opId')
    const action = seen.action as { thread: { resolved: boolean; comments: unknown[] } }
    expect(action.thread.resolved).toBe(false)
    expect(action.thread.comments).toEqual([
      { id: 'c1', author: { id: 'u1', name: 'Ada' }, body: 'Look', created: expect.any(String) },
    ])
    expect((action.thread.comments[0] as { created: string }).created).not.toBe(T0)
    await vi.waitFor(() => expect(saved.get('doc-1')).toHaveLength(1))

    const late = client(url)
    await late.signIn('other')
    const snapshot = await threadsMessage(late)
    expect(snapshot.threads).toEqual([expect.objectContaining({ id: 't1' })])
  })

  it('charges every reader join for the comment snapshot against the outgoing limit', async () => {
    const threads = Array.from({ length: 20 }, (_, index) => ({
      ...ownThread(`t${index}`),
      comments: [
        {
          id: 'c1',
          author: { id: OTHER.id, name: OTHER.name },
          body: 'x'.repeat(400),
          created: T0,
        },
      ],
    }))
    const budget = 40_000
    const { url } = await startThreads(threads, {
      limits: { documentSize: budget, outgoingBytes: budget },
    })
    const first = client(url)
    await first.signIn('reader')
    const snapshot = (await first.take(MESSAGE.threads)).arr.byteLength
    first.close()
    const outcomes: (number | 'open')[] = []

    for (let attempt = 1; attempt <= Math.floor(budget / snapshot) + 1; attempt += 1) {
      const reader = client(url)
      await reader.signIn('reader')
      outcomes.push(await outcome(reader))
      reader.close()
    }

    expect(snapshot).toBeGreaterThan(8_000)
    expect(outcomes.slice(0, -2).every((result) => result === 'open')).toBe(true)
    expect(outcomes.slice(-1)).toEqual([CLOSE.tooMany])
  })

  it('refuses a reader, a repeated id and a reply to a missing thread out loud', async () => {
    const { url } = await startThreads([ownThread('t1')])
    const reader = await joined(url, 'reader')
    const writer = await joined(url, 'writer')

    op(reader, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })
    op(writer, 'op-2', { type: 'create', thread: ownThread('t1') })
    op(writer, 'op-3', { type: 'reply', threadId: 'nope', comment: { id: 'c9', body: 'x' } })
    op(writer, 'op-4', { type: 'reply', threadId: 't1', comment: { id: 'c1', body: 'x' } })
    op(writer, 'op-5', { type: 'reply', threadId: 't1', comment: { id: 'c2', body: ' ' } })

    expect(await threadsMessage(reader)).toEqual({
      type: 'reject',
      opId: 'op-1',
      reason: 'read-only',
    })
    const answers: Record<string, unknown> = {}
    for (let index = 0; index < 4; index++) {
      const answer = await threadsMessage(writer)
      answers[answer.opId as string] = answer.reason
    }
    expect(answers).toEqual({
      'op-2': 'exists',
      'op-3': 'missing',
      'op-4': 'exists',
      'op-5': 'invalid',
    })
  })

  it('lets people change only their own comments unless they moderate', async () => {
    const { url } = await startThreads([ownThread('t1'), ownThread('t2')])
    const writer = await joined(url, 'writer')
    const moderator = await joined(url, 'moderator')

    op(writer, 'op-1', { type: 'edit', threadId: 't1', commentId: 'c1', body: 'Mine now' })
    op(writer, 'op-2', { type: 'removeComment', threadId: 't1', commentId: 'c1' })
    op(writer, 'op-3', { type: 'remove', threadId: 't1' })
    for (const opId of ['op-1', 'op-2', 'op-3']) {
      expect(await threadsMessage(writer)).toEqual({ type: 'reject', opId, reason: 'forbidden' })
    }

    op(moderator, 'op-4', { type: 'edit', threadId: 't1', commentId: 'c1', body: 'Tidied' })
    op(moderator, 'op-5', { type: 'remove', threadId: 't2' })
    const edit = await threadsMessage(moderator)
    expect(edit.action).toMatchObject({ type: 'edit', body: 'Tidied', edited: expect.any(String) })
    expect(await threadsMessage(moderator)).toMatchObject({
      opId: 'op-5',
      action: { type: 'remove' },
    })
  })

  it('asks the host before resolving and fails closed when the hook throws', async () => {
    const canResolve = vi.fn(({ user }: { user: { id: string } }) => {
      if (user.id === 'u3') throw new Error('down')
      return user.id === 'u1'
    })
    const { url, events } = await startThreads([ownThread('t1')], { canResolve })
    const writer = await joined(url, 'writer')
    const other = await joined(url, 'other')
    const moderator = await joined(url, 'moderator')

    op(other, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })
    op(moderator, 'op-2', { type: 'resolve', threadId: 't1', resolved: true })
    expect(await threadsMessage(other)).toMatchObject({ opId: 'op-1', reason: 'forbidden' })
    expect(await threadsMessage(moderator)).toMatchObject({ opId: 'op-2', reason: 'forbidden' })
    expect(events).toContainEqual({ type: 'failed', stage: 'resolve', document: 'doc-1' })

    op(writer, 'op-3', { type: 'resolve', threadId: 't1', resolved: true })
    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-3', action: { resolved: true } })
    op(writer, 'op-4', { type: 'resolve', threadId: 't1', resolved: true })
    expect(await threadsMessage(writer)).toEqual({ type: 'action', opId: 'op-4', action: null })
    expect(canResolve).toHaveBeenCalledTimes(3)
  })

  it('keeps the comments under their size, per-person and rate limits', async () => {
    const { url } = await startThreads([], {
      limits: { threadsSize: 600, threadsPerUser: 2, threadsBurst: 4 },
    })
    const writer = await joined(url, 'writer')
    const create = (id: string, body = 'x') => ({
      type: 'create',
      thread: { id, comments: [{ id: 'c1', body }] },
    })

    op(writer, 'op-1', create('t1'))
    op(writer, 'op-2', create('t2', 'y'.repeat(500)))
    op(writer, 'op-3', create('t3'))
    op(writer, 'op-4', create('t4'))
    op(writer, 'op-5', create('t5'))
    const answers: Record<string, unknown> = {}
    for (let index = 0; index < 5; index++) {
      const answer = await threadsMessage(writer)
      answers[answer.opId as string] = answer.reason ?? 'ok'
    }
    expect(answers).toEqual({
      'op-1': 'ok',
      'op-2': 'full',
      'op-3': 'ok',
      'op-4': 'full',
      'op-5': 'busy',
    })
  })

  it('refuses growth past the size limit without changing anything and still allows shrinking', async () => {
    const big = { ...ownThread('t1', WRITER) }
    big.comments = [{ ...big.comments[0], body: 'z'.repeat(400) }] as typeof big.comments
    const { url } = await startThreads([big], { limits: { threadsSize: 560 } })
    const writer = await joined(url, 'writer')
    const other = await joined(url, 'other')

    op(writer, 'op-1', {
      type: 'reply',
      threadId: 't1',
      comment: { id: 'c2', body: 'y'.repeat(100) },
    })
    op(writer, 'op-2', { type: 'edit', threadId: 't1', commentId: 'c1', body: 'z'.repeat(500) })
    op(writer, 'op-3', { type: 'edit', threadId: 't1', commentId: 'c1', body: 'short' })
    const answers: Record<string, unknown> = {}
    for (let index = 0; index < 3; index++) {
      const answer = await threadsMessage(writer)
      answers[answer.opId as string] = answer.reason ?? 'ok'
    }
    expect(answers).toEqual({ 'op-1': 'full', 'op-2': 'full', 'op-3': 'ok' })
    const seen = await threadsMessage(other)
    expect(seen.action).toMatchObject({ type: 'edit', body: 'short' })
    expect(other.has(MESSAGE.threads)).toBe(false)
  })

  it('limits waiting operations per connection and re-checks access after the host answers', async () => {
    let release: (value: boolean) => void = () => undefined
    const canResolve = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve
        }),
    )
    const { url, server } = await startThreads([ownThread('t1'), ownThread('t2')], {
      canResolve,
      limits: { threadsPending: 2 },
    })
    const writer = await joined(url, 'writer')

    op(writer, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })
    op(writer, 'op-2', { type: 'resolve', threadId: 't2', resolved: true })
    op(writer, 'op-3', { type: 'resolve', threadId: 't2', resolved: true })
    expect(await threadsMessage(writer)).toEqual({ type: 'reject', opId: 'op-3', reason: 'busy' })
    await vi.waitFor(() => expect(canResolve).toHaveBeenCalledTimes(1))
    server.setAccess({ userId: WRITER.id }, 'read')
    release(true)

    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-1', reason: 'read-only' })
    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-2', reason: 'read-only' })
  })

  it('drops a resolve that waited for the host when the person is revoked meanwhile', async () => {
    let release: (value: boolean) => void = () => undefined
    const canResolve = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve
        }),
    )
    const { url, server, saved } = await startThreads([ownThread('t1')], { canResolve })
    const writer = await joined(url, 'writer')
    const other = await joined(url, 'other')
    op(writer, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })
    await vi.waitFor(() => expect(canResolve).toHaveBeenCalledTimes(1))

    server.revoke({ userId: WRITER.id })
    await writer.closed
    release(true)
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(other.inbox.filter((message) => message[0] === MESSAGE.threads)).toEqual([])
    expect(saved.size).toBe(0)
  })

  it('reports stored threads larger than the size limit', async () => {
    const big = { ...ownThread('t1') }
    big.comments = [{ ...big.comments[0], body: 'z'.repeat(400) }] as typeof big.comments
    const { url, events } = await startThreads([big], { limits: { threadsSize: 100 } })
    await joined(url, 'writer')
    expect(events).toContainEqual({ type: 'failed', stage: 'threads', document: 'doc-1' })
  })

  it('lowers moderator rights through a renewed token or setAccess but never raises them by token', async () => {
    const { url, server } = await startThreads([ownThread('t1'), ownThread('t2')])
    const readAccess = async (socket: Client) => {
      const decoder = await socket.take(MESSAGE.access)
      return [decoding.readVarString(decoder), decoding.readVarUint(decoder)]
    }

    const writer = client(url)
    expect(await writer.signIn('writer')).toMatchObject({ moderator: false })
    writer.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'writer-mod'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    op(writer, 'op-1', { type: 'remove', threadId: 't1' })
    expect(await threadsMessage(writer)).toMatchObject({ type: 'threads' })
    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-1', reason: 'forbidden' })
    expect(writer.has(MESSAGE.access)).toBe(false)

    const lowered = client(url)
    expect(await lowered.signIn('writer-mod')).toMatchObject({ moderator: true })
    await threadsMessage(lowered)
    lowered.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'writer'))
    expect(await readAccess(lowered)).toEqual(['write', 0])

    const moderator = await joined(url, 'moderator')
    expect(server.setAccess({ userId: MODERATOR.id }, 'write', { moderator: false })).toBe(1)
    expect(await readAccess(moderator)).toEqual(['write', 0])
    op(moderator, 'op-2', { type: 'remove', threadId: 't2' })
    expect(await threadsMessage(moderator)).toMatchObject({ opId: 'op-2', reason: 'forbidden' })
    expect(() =>
      server.setAccess({ userId: 'u1' }, 'write', { moderator: 'yes' as never }),
    ).toThrow(/moderator/)
  })

  it('applies a moderator change made while the sign-in is still running', async () => {
    let finish: () => void = () => undefined
    const { url, server } = await startThreads([ownThread('t1')], {
      authenticate: ({ token }) =>
        new Promise((resolve) => {
          finish = () => resolve(grantFor(token))
        }),
    })
    const socket = client(url)
    await socket.auth('moderator')
    await new Promise((resolve) => setTimeout(resolve, 20))
    server.setAccess({ userId: MODERATOR.id }, 'write', { moderator: false })
    finish()
    expect(readJson(await socket.take(MESSAGE.auth))).toMatchObject({ moderator: false })
  })

  it('refuses a resolve when the host does not answer in time', async () => {
    const { url, events } = await startThreads([ownThread('t1')], {
      canResolve: () => new Promise<boolean>(() => undefined),
      limits: { resolveTimeout: 50 },
    })
    const writer = await joined(url, 'writer')

    op(writer, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })

    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-1', reason: 'forbidden' })
    expect(events).toContainEqual({ type: 'failed', stage: 'resolve', document: 'doc-1' })
  })

  it('answers busy when the room queue is full', async () => {
    let release: (value: boolean) => void = () => undefined
    const { url } = await startThreads([ownThread('t1')], {
      canResolve: () =>
        new Promise<boolean>((resolve) => {
          release = resolve
        }),
      limits: { threadQueue: 1 },
    })
    const writer = await joined(url, 'writer')
    const other = await joined(url, 'other')

    op(writer, 'op-1', { type: 'resolve', threadId: 't1', resolved: true })
    op(other, 'op-2', { type: 'reply', threadId: 't1', comment: { id: 'c2', body: 'x' } })

    expect(await threadsMessage(other)).toEqual({ type: 'reject', opId: 'op-2', reason: 'busy' })
    release(true)
    expect(await threadsMessage(writer)).toMatchObject({ opId: 'op-1', action: { resolved: true } })
  })

  it('closes a comment message that is too large or has no operation id', async () => {
    const { url } = await startThreads()
    const big = await joined(url, 'writer')
    op(big, 'op-1', {
      type: 'reply',
      threadId: 't1',
      comment: { id: 'c', body: 'x'.repeat(70_000) },
    })
    expect(await big.closed).toBe(CLOSE.tooLarge)

    const nameless = await joined(url, 'other')
    op(nameless, 'not an id!', { type: 'remove', threadId: 't1' })
    expect(await nameless.closed).toBe(CLOSE.badMessage)
  })

  it('answers that comments are off when the host keeps no threads', async () => {
    const { url } = await start()
    const writer = client(url)
    await writer.signIn('writer')
    op(writer, 'op-1', { type: 'remove', threadId: 't1' })
    expect(await threadsMessage(writer)).toEqual({
      type: 'reject',
      opId: 'op-1',
      reason: 'disabled',
    })
  })

  it('needs both thread hooks and refuses stored threads that are not a list', async () => {
    expect(() =>
      createCollabServer({
        authenticate: () => null,
        load: () => null,
        store: () => undefined,
        loadThreads: () => [],
        origins: [ORIGIN],
        extensions: basicExtensions,
      }),
    ).toThrow(/both loadThreads/)
    const { url, events } = await startThreads({ threads: [] })
    const writer = client(url)
    await writer.auth('writer')
    expect(await writer.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'load', document: 'doc-1' })
  })

  it('stores the threads again after a failed store', async () => {
    let fail = true
    const saved: unknown[] = []
    const { url } = await start({
      loadThreads: () => [],
      storeThreads: (_document, threads) => {
        if (fail) {
          fail = false
          throw new Error('disk')
        }
        saved.push(threads)
      },
    })
    const writer = client(url)
    await writer.signIn('writer')
    op(writer, 'op-1', {
      type: 'create',
      thread: { id: 't1', comments: [{ id: 'c1', body: 'a' }] },
    })
    await vi.waitFor(() => expect(saved).toEqual([[expect.objectContaining({ id: 't1' })]]))
  })
})

describe('connection limits', () => {
  it('limits new connections per address per minute and open connections per address', async () => {
    const paced = await start({ limits: { connectsPerMinute: 2 } })
    expect(await upgradeStatus(paced.url, ORIGIN)).toBe(101)
    expect(await upgradeStatus(paced.url, ORIGIN)).toBe(101)
    expect(await upgradeStatus(paced.url, ORIGIN)).toBe(429)

    const crowded = await start({ limits: { connectionsPerAddress: 1 } })
    await client(crowded.url).signIn('writer')
    expect(await upgradeStatus(crowded.url, ORIGIN)).toBe(429)
  })

  it('caps a grant at the longest allowed time and closes when it runs out', async () => {
    const { url } = await start({ limits: { longestGrant: 300 } })
    const socket = client(url)
    const before = Date.now()

    const granted = await socket.signIn('writer')

    expect(granted.expiresAt as number).toBeLessThanOrEqual(before + 300 + 1000)
    expect(await socket.closed).toBe(CLOSE.unauthorized)
  })

  it('limits the people in one document and the open documents', async () => {
    const full = await start({ limits: { connectionsPerDocument: 1 } })
    await client(full.url).signIn('writer')
    const late = client(full.url)
    await late.auth('other')
    expect(await late.closed).toBe(CLOSE.tooMany)

    const few = await start({ limits: { rooms: 1 } })
    await client(few.url).signIn('writer', 'doc-1')
    const elsewhere = client(few.url)
    await elsewhere.auth('other', 'doc-2')
    expect(await elsewhere.closed).toBe(CLOSE.tooMany)
  })

  it('closes a connection that sends messages faster than allowed', async () => {
    const { url } = await start({ limits: { messagesPerSecond: 5 } })
    const socket = client(url)
    await socket.signIn('writer')

    for (let index = 0; index < 10; index++) socket.send(MESSAGE.seed, () => undefined)

    expect(await socket.closed).toBe(CLOSE.tooMany)
  })

  it('drops a connection that stops answering pings', async () => {
    const { url, events } = await start({ limits: { pingInterval: 50 } })
    const silent = new WebSocket(url, { origin: ORIGIN, autoPong: false })
    silent.on('error', () => undefined)
    const closed = new Promise<number>((resolve) => silent.on('close', resolve))
    let answering = true
    silent.on('ping', () => {
      if (answering) silent.pong()
    })
    await new Promise<void>((resolve) => silent.on('open', resolve))
    silent.send(
      encodeAuth({ protocol: PROTOCOL_VERSION, token: 'writer', document: 'doc-1', fingerprint }),
    )
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'connected', userId: WRITER.id }),
      ),
    )
    answering = false

    expect(await closed).toBe(1006)
    await vi.waitFor(() =>
      expect(events).toContainEqual(expect.objectContaining({ type: 'closed', userId: WRITER.id })),
    )
  })

  it('closes a connection that renews its token too often', async () => {
    const { url } = await start()
    const socket = client(url)
    await socket.signIn('writer')

    socket.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'writer'))
    socket.send(MESSAGE.reauth, (encoder) => encoding.writeVarString(encoder, 'writer'))

    expect(await socket.closed).toBe(CLOSE.tooMany)
  })
})

describe('large changes', () => {
  class OriginSocket extends WebSocket {
    constructor(address: string) {
      super(address, { origin: ORIGIN })
    }
  }
  const schema = createSchema(basicExtensions)
  const shared = (url: string, token: string) => {
    const created = createCollabProvider({
      url,
      document: 'doc-1',
      token,
      WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
      minRetry: 20,
      maxRetry: 40,
    })
    created.attach(schema)
    stops.push(async () => created.destroy())
    return created
  }
  const signIns = (events: CollabServerEvent[], userId: string) =>
    events.filter((event) => event.type === 'connected' && event.userId === userId).length

  it('tells the browser the largest change and document it takes', async () => {
    const { url } = await start()

    const granted = await client(url).signIn('writer')

    expect(granted).toMatchObject({
      limits: { message: DEFAULT_LIMITS.message, documentSize: DEFAULT_LIMITS.documentSize },
    })
    expect(DEFAULT_LIMITS.message).toBeGreaterThan(DEFAULT_LIMITS.documentSize)
    expect(DEFAULT_LIMITS.bytesBurst).toBeGreaterThanOrEqual(DEFAULT_LIMITS.message)
  })

  it('takes one change as large as a message even though the rate is lower', async () => {
    const { url, stored } = await start({
      limits: {
        message: 65_536,
        bytesBurst: 70_000,
        bytesPerSecond: 1000,
        roomBytesBurst: 140_000,
        roomBytesPerSecond: 1000,
      },
    })
    const socket = client(url)
    await socket.signIn('writer')

    push(socket, (fragment) => fragment.push([paragraph('k'.repeat(60_000))]))

    expect(await outcome(socket)).toBe('open')
    await vi.waitFor(() => expect(stored.get('doc-1')?.state.byteLength).toBeGreaterThan(60_000))
  })

  it('closes a change larger than its burst as too large, never as busy', async () => {
    const { url } = await start({ limits: { bytesBurst: 4000 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(1, 'b'.repeat(5000))

    expect(await socket.closed).toBe(CLOSE.tooLarge)
    expect(socket.closeReason).toBe('update')
  })

  it('still closes a writer as busy when changes keep coming faster than the rate', async () => {
    const { url } = await start({ limits: { bytesBurst: 6000, bytesPerSecond: 1000 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(1, 'r'.repeat(4000))
    socket.write(1, 's'.repeat(4000))

    expect(await socket.closed).toBe(CLOSE.tooMany)
  })

  it('names a full document as the reason when a change does not fit', async () => {
    const { url } = await start({ limits: { documentSize: 300 } })
    const socket = client(url)
    await socket.signIn('writer')

    socket.write(40, 'long enough paragraph text')

    expect(await socket.closed).toBe(CLOSE.tooLarge)
    expect(socket.closeReason).toBe('document')
  })

  it('lets a writer delete from a document that is exactly full', async () => {
    const seed = new Y.Doc()
    for (let index = 0; index < 4; index++) {
      seed.getXmlFragment('default').push([paragraph(`paragraph ${index}`)])
    }
    const state = Y.encodeStateAsUpdate(seed)
    const { url, stored } = await start({
      load: () => ({ state, epoch: 'e1' }),
      limits: { documentSize: state.byteLength, measureInterval: 1 },
    })
    const socket = client(url)
    await socket.signIn('writer')
    await catchUp(socket)

    push(socket, (fragment) => fragment.delete(0, 1))

    expect(await outcome(socket)).toBe('open')
    await vi.waitFor(() => {
      const saved = new Y.Doc()
      Y.applyUpdate(saved, stored.get('doc-1')?.state ?? new Uint8Array())
      expect(paragraphs(saved)).toBe(3)
    })
  })

  it('stops reading a connection that streams a large frame before or while signing in', async () => {
    let release: (grant: CollabGrant | null) => void = () => undefined
    const { url, raws } = await start({
      authenticate: () =>
        new Promise<CollabGrant | null>((resolve) => {
          release = resolve
        }),
    })
    const early = client(url)
    await early.opened
    early.socket.send(new Uint8Array(2_097_152))
    const waiting = client(url)
    await waiting.auth('writer')
    await vi.waitFor(() => expect(raws).toHaveLength(2))
    waiting.socket.send(new Uint8Array(2_097_152))

    expect([CLOSE.tooLarge, 1006]).toContain(await early.closed)
    expect([CLOSE.tooLarge, 1006]).toContain(await waiting.closed)
    release(null)
    expect(raws[0]?.bytesRead).toBeLessThan(400_000)
    expect(raws[1]?.bytesRead).toBeLessThan(400_000)
  })

  it('closes a reader that sends more than a reader ever needs to', async () => {
    const { url, raws } = await start()
    const socket = client(url)
    await socket.signIn('reader')

    socket.socket.send(new Uint8Array(1_048_576))

    expect([CLOSE.tooLarge, 1006]).toContain(await socket.closed)
    expect(raws[0]?.bytesRead).toBeLessThan(600_000)
  })

  it('holds a change the server would refuse, stays connected and still receives others', async () => {
    const { url, events } = await start({ limits: { message: 4096 } })
    const first = shared(url, 'writer')
    const second = shared(url, 'other')
    const seen: unknown[] = []
    first.on('too-large', (event) => seen.push(event))
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))

    first.doc.getXmlFragment('default').push([paragraph('h'.repeat(8000))])
    second.doc.getXmlFragment('default').push([paragraph('from Lin')])

    await vi.waitFor(() => expect(paragraphs(first.doc)).toBe(2))
    expect(first.status).toBe('too-large')
    expect(first.unsent).toBe(true)
    expect(seen).toEqual([{ reason: 'update', size: expect.any(Number), limit: 4096 }])
    expect(paragraphs(second.doc)).toBe(1)
    expect(events.filter((event) => event.type === 'closed')).toEqual([])
  })

  it('sends the held change once undoing it makes it fit, and the server stores the rest', async () => {
    const { url, stored } = await start({ limits: { message: 4096 } })
    const first = shared(url, 'writer')
    const second = shared(url, 'other')
    await vi.waitFor(() => expect(first.synced && second.synced).toBe(true))
    const fragment = first.doc.getXmlFragment('default')
    const undo = new Y.UndoManager(fragment)
    fragment.push([paragraph('kept')])
    undo.stopCapturing()
    fragment.push([paragraph('u'.repeat(8000))])
    await vi.waitFor(() => expect(first.status).toBe('too-large'))

    undo.undo()

    await vi.waitFor(() => expect(first.status).toBe('connected'))
    expect(first.unsent).toBe(false)
    await vi.waitFor(() =>
      expect(second.doc.getXmlFragment('default').toString()).toContain('kept'),
    )
    expect(paragraphs(second.doc)).toBe(1)
    await vi.waitFor(() => expect(stored.has('doc-1')).toBe(true))
  })

  it('learns from a too large close and stops resending the same change', async () => {
    const { url, events } = await start({ limits: { documentSize: 300 } })
    const writer = shared(url, 'writer')
    await vi.waitFor(() => expect(writer.synced).toBe(true))

    for (let index = 0; index < 40; index++) {
      writer.doc.getXmlFragment('default').push([paragraph('long enough paragraph text')])
    }
    await vi.waitFor(() => expect(writer.tooLarge?.reason).toBe('document'))
    await new Promise((resolve) => setTimeout(resolve, 400))

    expect(writer.status).toBe('too-large')
    expect(signIns(events, WRITER.id)).toBeLessThanOrEqual(2)
  })
})

describe('after the third review', () => {
  const sendUpdate = (socket: Client, update: Uint8Array): void =>
    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
  const textAt = (doc: Y.Doc, index = 0): Y.XmlText =>
    (doc.getXmlFragment('default').get(index) as Y.XmlElement).get(0) as Y.XmlText
  const itemsOf = (text: Y.XmlText): Y.Item[] => {
    const items: Y.Item[] = []
    for (let node = text._start; node; node = node.right) items.push(node)
    return items
  }
  const writeDeletes = (
    encoder: encoding.Encoder,
    deletes: Map<number, { clock: number; len: number }[]>,
  ): void => {
    encoding.writeVarUint(encoder, deletes.size)
    for (const [client, ranges] of deletes) {
      encoding.writeVarUint(encoder, client)
      encoding.writeVarUint(encoder, ranges.length)
      for (const { clock, len } of ranges) {
        encoding.writeVarUint(encoder, clock)
        encoding.writeVarUint(encoder, len)
      }
    }
  }

  async function pair(stored: Y.XmlElement): Promise<{ first: Client; second: Client }> {
    const { url } = await start({ extensions: TRACKED })
    const first = client(url)
    const second = client(url)
    await tracked(first, 'writer')
    await tracked(second, 'other')
    push(first, (fragment) => fragment.push([stored]))
    await catchUp(second)
    return { first, second }
  }

  it('refuses text whose right origin makes Yjs place it inside someone else’s suggestion', async () => {
    const { second } = await pair(paragraph('xyz', { insertion: change(WRITER) }))
    const target = itemsOf(textAt(second.doc)).find(
      (item) => item.content instanceof Y.ContentString,
    ) as Y.Item
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarUint(encoder, 4_294_967_295)
    encoding.writeVarUint(encoder, 0)
    encoding.writeUint8(encoder, 0x40 | 4)
    encoding.writeVarUint(encoder, target.id.client)
    encoding.writeVarUint(encoder, target.id.clock + 1)
    encoding.writeVarString(encoder, 'EVIL')
    writeDeletes(encoder, new Map())

    sendUpdate(second, encoding.toUint8Array(encoder))

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses deleting the end of someone else’s suggestion so later text reads as theirs', async () => {
    const content = new Y.XmlText()
    content.insert(0, 'abc', { insertion: change(WRITER) })
    content.insert(3, ' attacker text', {})
    const stored = new Y.XmlElement('paragraph')
    stored.insert(0, [content])
    const { second } = await pair(stored)
    const closing = itemsOf(textAt(second.doc))
      .filter((item) => item.content instanceof Y.ContentFormat)
      .pop() as Y.Item
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 0)
    writeDeletes(encoder, new Map([[closing.id.client, [{ clock: closing.id.clock, len: 1 }]]]))

    sendUpdate(second, encoding.toUint8Array(encoder))

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses scrambling through an origin inside a longer new piece', async () => {
    const known = change(WRITER)
    const { second } = await pair(paragraph('do not pay ', { insertion: known }))
    const before = Y.encodeStateVector(second.doc)
    second.doc.transact(() => {
      textAt(second.doc).delete(0, 11)
      const content = new Y.XmlText()
      content.insert(0, 'do not ', { insertion: known })
      content.insert(3, 'pay ', { insertion: known })
      const element = new Y.XmlElement('paragraph')
      element.insert(0, [content])
      second.doc.getXmlFragment('default').push([element])
    })
    const { structs, ds } = Y.decodeUpdate(Y.encodeStateAsUpdate(second.doc, before))
    const own = structs.filter((struct) => struct.id.client === second.doc.clientID) as Y.Item[]
    const index = own.findIndex(
      (item) => item.content instanceof Y.ContentString && item.content.str === 'do ',
    )
    const head = own[index] as Y.Item
    const tail = own[index + 1] as Y.Item
    own.splice(
      index,
      2,
      new Y.Item(
        head.id,
        null,
        head.origin,
        null,
        tail.rightOrigin,
        head.parent,
        head.parentSub,
        new Y.ContentString('do not '),
      ),
    )
    const encoder = new Y.UpdateEncoderV1()
    encoding.writeVarUint(encoder.restEncoder, 1)
    encoding.writeVarUint(encoder.restEncoder, own.length)
    encoder.writeClient(second.doc.clientID)
    encoding.writeVarUint(encoder.restEncoder, (own[0] as Y.Item).id.clock)
    for (const item of own) item.write(encoder, 0)
    writeDeletes(encoder.restEncoder, ds.clients)

    sendUpdate(second, encoder.toUint8Array())

    expect(await second.closed).toBe(CLOSE.invalidUpdate)
  })

  it('accepts two people typing at the same spot at once', async () => {
    const { first, second } = await pair(paragraph('ab'))

    push(first, () => textAt(first.doc).insert(1, 'X'))
    push(second, () => textAt(second.doc).insert(1, 'Y'))

    expect(await outcome(first)).toBe('open')
    expect(await outcome(second)).toBe('open')
  })

  it('reports running out of inspection work as a change too large', () => {
    expect(() => new WorkBudget(2).spend(3)).toThrow(Refused)
    expect(() => new WorkBudget(2).spend(3)).toThrow('inspection')
  })

  it.skipIf(!process.env.PERF)('checks 40 000 moved empty changed blocks within budget', () => {
    const checker = new UpdateChecker(SCHEMA, { ...DEFAULT_LIMITS, updateStructs: 500_000 })
    const value = { ...change(WRITER), kind: 'insert' }
    const blocks = (count: number): Y.XmlElement[] =>
      Array.from({ length: count }, () => {
        const element = new Y.XmlElement('paragraph')
        element.setAttribute('change', value as never)
        element.insert(0, [new Y.XmlText()])
        return element
      })
    const stored = new Y.Doc()
    stored.getXmlFragment('default').push(blocks(40_000))
    const moving = new Y.Doc()
    Y.applyUpdate(moving, Y.encodeStateAsUpdate(stored))
    const before = Y.encodeStateVector(moving)
    moving.transact(() => {
      const fragment = moving.getXmlFragment('default')
      fragment.delete(0, 40_000)
      fragment.push(blocks(40_000))
    })
    const update = Y.encodeStateAsUpdate(moving, before)
    const writer = { id: OTHER.id, name: OTHER.name, heldBy: () => undefined }

    const started = performance.now()
    const verdict = checker.check(stored, update, writer)

    expect(verdict.ok).toBe(true)
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe('after the fourth review', () => {
  const checker = new UpdateChecker(SCHEMA, DEFAULT_LIMITS)
  const noted = new UpdateChecker(NOTED, DEFAULT_LIMITS)
  const writerOf = (user: { id: string; name: string }) => ({
    id: user.id,
    name: user.name,
    heldBy: () => undefined,
  })
  const textAt = (doc: Y.Doc, index = 0): Y.XmlText =>
    (doc.getXmlFragment('default').get(index) as Y.XmlElement).get(0) as Y.XmlText
  const lastId = (text: Y.XmlText): Y.ID => {
    let node = text._start as Y.Item
    while (node.right) node = node.right
    return Y.createID(node.id.client, node.id.clock + node.length - 1)
  }
  const crafted = (
    client: number,
    clock: number,
    origin: Y.ID | null,
    content: Y.ContentString | Y.ContentFormat,
    rightOrigin: Y.ID | null = null,
  ) => new Y.Item(Y.createID(client, clock), null, origin, null, rightOrigin, null, null, content)
  const encodeSections = (sections: [number, Y.Item[]][]): Uint8Array => {
    const encoder = new Y.UpdateEncoderV1()
    encoding.writeVarUint(encoder.restEncoder, sections.length)
    for (const [client, items] of sections) {
      encoding.writeVarUint(encoder.restEncoder, items.length)
      encoder.writeClient(client)
      encoding.writeVarUint(encoder.restEncoder, (items[0] as Y.Item).id.clock)
      for (const item of items) item.write(encoder, 0)
    }
    encoding.writeVarUint(encoder.restEncoder, 0)
    return encoder.toUint8Array()
  }
  const storedDoc = (build: (fragment: Y.XmlFragment) => void): Y.Doc => {
    const doc = new Y.Doc()
    doc.clientID = 10
    doc.transact(() => build(doc.getXmlFragment('default')))
    return doc
  }
  const copyOf = (doc: Y.Doc, clientID: number): Y.Doc => {
    const copy = new Y.Doc()
    copy.clientID = clientID
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
    return copy
  }

  it('refuses a client that appears in two sections of one update', () => {
    const known = change(WRITER)
    const doc = storedDoc((fragment) => {
      fragment.push([paragraph('ab'), paragraph('plain'), paragraph('other')])
    })
    doc.transact(() => {
      textAt(doc).insert(2, 'cd', { insertion: known })
      textAt(doc).insert(4, 'ef')
    })
    let node = textAt(doc)._start
    while (node && !(node.content instanceof Y.ContentString && node.content.str === 'cd')) {
      node = node.right
    }
    const c = (node as Y.Item).id
    const d = Y.createID(c.client, c.clock + 1)
    const update = encodeSections([
      [20, [crafted(20, 0, lastId(textAt(doc, 1)), new Y.ContentString('z'))]],
      [21, [crafted(21, 0, lastId(textAt(doc, 2)), new Y.ContentString('k'))]],
      [
        20,
        [
          crafted(20, 0, c, new Y.ContentFormat('insertion', known), d),
          crafted(20, 1, Y.createID(20, 0), new Y.ContentString('EVIL')),
        ],
      ],
    ])
    const trimmed = Y.diffUpdate(update, Y.encodeStateVector(doc))

    expect(checker.check(doc, trimmed, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses one writer split into two sections even when the clocks follow on', () => {
    const doc = storedDoc((fragment) => fragment.push([paragraph('ab'), paragraph('cd')]))
    const update = encodeSections([
      [20, [crafted(20, 0, lastId(textAt(doc)), new Y.ContentString('z'))]],
      [21, [crafted(21, 0, lastId(textAt(doc, 1)), new Y.ContentString('k'))]],
      [20, [crafted(20, 1, Y.createID(20, 0), new Y.ContentString('y'))]],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses a section that starts before what the server already has', () => {
    const doc = storedDoc((fragment) => fragment.push([paragraph('ab')]))
    const state = Y.getState(doc.store, 10)
    const update = encodeSections([
      [10, [crafted(10, state - 1, Y.createID(10, state - 2), new Y.ContentString('again'))]],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses text that hangs on a later piece of the same writer', () => {
    const doc = storedDoc((fragment) => fragment.push([paragraph('ab')]))
    const update = encodeSections([
      [
        20,
        [
          crafted(20, 0, Y.createID(20, 1), new Y.ContentString('a')),
          crafted(20, 1, lastId(textAt(doc)), new Y.ContentString('b')),
        ],
      ],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('accepts real updates merged from several writers and offline edits', () => {
    const doc = storedDoc((fragment) => fragment.push([paragraph('ab'), paragraph('cd')]))
    const writers = [copyOf(doc, 30), copyOf(doc, 40), copyOf(doc, 50)]
    const state = Y.encodeStateVector(doc)
    const updates: Uint8Array[] = []
    for (const [index, writer] of writers.entries()) {
      writer.on('update', (update: Uint8Array) => updates.push(update))
      textAt(writer, index % 2).insert(1, `w${index}`)
      textAt(writer, index % 2).insert(0, 'x')
      writer.getXmlFragment('default').push([paragraph(`more ${index}`)])
    }
    const merged = Y.mergeUpdates(updates)
    const offline = Y.mergeUpdates(writers.map((writer) => Y.encodeStateAsUpdate(writer, state)))

    expect(checker.check(doc, Y.diffUpdate(merged, state), null).ok).toBe(true)
    expect(checker.check(doc, Y.diffUpdate(offline, state), null).ok).toBe(true)
  })

  for (const [first, second] of [
    [50, 60],
    [60, 50],
  ] as const) {
    it(`accepts two people typing at one spot inside a suggestion (clients ${first}, ${second})`, () => {
      const own = change(WRITER)
      const doc = storedDoc((fragment) => fragment.push([paragraph('ab')]))
      doc.transact(() => {
        textAt(doc).insert(2, 'cd', { insertion: own })
        textAt(doc).insert(4, 'ef', {})
      })
      const writer = copyOf(doc, first)
      const other = copyOf(doc, second)
      const writerState = Y.encodeStateVector(writer)
      const otherState = Y.encodeStateVector(other)
      textAt(writer).insert(3, 'X', { insertion: own })
      textAt(other).insert(3, 'Q', { insertion: change(OTHER) })
      const fromWriter = Y.encodeStateAsUpdate(writer, writerState)
      const fromOther = Y.encodeStateAsUpdate(other, otherState)

      expect(checker.check(doc, fromWriter, writerOf(WRITER)).ok).toBe(true)
      Y.applyUpdate(doc, fromWriter)
      const trimmed = Y.diffUpdate(fromOther, Y.encodeStateVector(doc))
      expect(checker.check(doc, trimmed, writerOf(OTHER)).ok).toBe(true)
    })
  }

  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const keyOf = (index: number): string => {
    let suffix = ''
    for (let digit = 0, rest = index; digit < 8; digit++, rest = Math.floor(rest / 64)) {
      suffix += DIGITS[rest % 64]
    }
    return `note--${suffix}`
  }
  it('still refuses text whose right origin lands it inside someone else’s suggestion', () => {
    const doc = storedDoc((fragment) =>
      fragment.push([paragraph('xyz', { insertion: change(WRITER) })]),
    )
    let node = textAt(doc)._start
    while (node && !(node.content instanceof Y.ContentString)) node = node.right
    const { client, clock } = (node as Y.Item).id
    const update = encodeSections([
      [
        4_000_000_000,
        [
          crafted(
            4_000_000_000,
            0,
            null,
            new Y.ContentString('EVIL'),
            Y.createID(client, clock + 1),
          ),
        ],
      ],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  const keyed = (count: number) => {
    const doc = storedDoc((fragment) => fragment.push([paragraph('z')]))
    const writer = copyOf(doc, 20)
    const state = Y.encodeStateVector(writer)
    const own = change(OTHER)
    writer.transact(() => {
      textAt(writer).insert(1, 'a'.repeat(count))
      for (let index = 0; index < count; index++) {
        textAt(writer).format(1 + index, count - index, { [keyOf(index)]: own })
      }
    })
    return { doc, update: Y.encodeStateAsUpdate(writer, state) }
  }

  it('refuses a change that keeps too many suggestions open at once', () => {
    const { doc, update } = keyed(300)

    expect(noted.check(doc, update, writerOf(OTHER))).toEqual({ ok: false, tooLarge: true })
  })

  it('accepts a change with a few suggestions open at once', () => {
    const { doc, update } = keyed(20)

    expect(noted.check(doc, update, writerOf(OTHER)).ok).toBe(true)
  })

  it('never raises a work budget that was restricted', () => {
    const budget = new WorkBudget(10)
    budget.restrict(2)
    budget.restrict(50)

    expect(() => budget.spend(3)).toThrow('inspection')
  })

  it('refuses workers with a memory limit out of range', () => {
    const options = {
      authenticate: () => null,
      load: () => null,
      store: () => undefined,
      origins: [ORIGIN],
      extensions: basicExtensions,
    }

    expect(() =>
      createCollabServer({ ...options, workers: { module: WORKER_MODULE, memory: 10 } }),
    ).toThrow(/memory/)
  })

  it.skipIf(!process.env.PERF)(
    'checks 16 000 distinct suggestion keys within budget',
    () => {
      const checker = new UpdateChecker(NOTED, { ...DEFAULT_LIMITS, updateStructs: 500_000 })
      const { doc, update } = keyed(16_000)

      const started = performance.now()
      checker.check(doc, update, writerOf(OTHER))

      expect(performance.now() - started).toBeLessThan(500)
    },
    120_000,
  )

  it.skipIf(!process.env.PERF)(
    'checks many conflicts in a long stored paragraph quickly',
    () => {
      const doc = new Y.Doc()
      doc.clientID = 10
      const text = new Y.XmlText()
      doc.transact(() => {
        const element = new Y.XmlElement('paragraph')
        element.insert(0, [text])
        doc.getXmlFragment('default').push([element])
      })
      doc.transact(() => {
        for (let index = 0; index < 200_000; index++) text.insert(0, 'a')
      })
      const first = (text._start as Y.Item).id
      const last = lastId(text)
      const items = Array.from({ length: 240 }, (_, index) =>
        crafted(20, index, first, new Y.ContentString('x'), last),
      )
      const update = encodeSections([[20, items]])

      const started = performance.now()
      checker.check(doc, update, writerOf(OTHER))

      expect(performance.now() - started).toBeLessThan(20)
    },
    120_000,
  )
})

describe('after the fifth review', () => {
  const checker = new UpdateChecker(SCHEMA, DEFAULT_LIMITS)
  const writerOf = (user: { id: string; name: string }) => ({
    id: user.id,
    name: user.name,
    heldBy: () => undefined,
  })
  const textAt = (doc: Y.Doc, index = 0): Y.XmlText =>
    (doc.getXmlFragment('default').get(index) as Y.XmlElement).get(0) as Y.XmlText
  const storedDoc = (build: (text: Y.XmlText) => void): Y.Doc => {
    const doc = new Y.Doc()
    doc.clientID = 10
    doc.transact(() => {
      const element = new Y.XmlElement('paragraph')
      const text = new Y.XmlText()
      element.insert(0, [text])
      doc.getXmlFragment('default').push([element])
      build(text)
    })
    return doc
  }
  const copyOf = (doc: Y.Doc, clientID: number): Y.Doc => {
    const copy = new Y.Doc()
    copy.clientID = clientID
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
    return copy
  }
  const edit = (doc: Y.Doc, clientID: number, change: (copy: Y.Doc) => void): Uint8Array => {
    const copy = copyOf(doc, clientID)
    const state = Y.encodeStateVector(copy)
    copy.transact(() => change(copy))
    return Y.encodeStateAsUpdate(copy, state)
  }
  const withDeletes = (update: Uint8Array, deletes: [number, Range[]][]): Uint8Array => {
    const byClient = new Map<number, Y.Item[]>()
    for (const struct of Y.decodeUpdate(update).structs) {
      const list = byClient.get(struct.id.client) ?? []
      list.push(struct as Y.Item)
      byClient.set(struct.id.client, list)
    }
    const encoder = new Y.UpdateEncoderV1()
    encoding.writeVarUint(encoder.restEncoder, byClient.size)
    for (const [client, items] of byClient) {
      encoding.writeVarUint(encoder.restEncoder, items.length)
      encoder.writeClient(client)
      encoding.writeVarUint(encoder.restEncoder, (items[0] as Y.Item).id.clock)
      for (const item of items) item.write(encoder, 0)
    }
    encoding.writeVarUint(encoder.restEncoder, deletes.length)
    for (const [client, ranges] of deletes) {
      encoding.writeVarUint(encoder.restEncoder, client)
      encoding.writeVarUint(encoder.restEncoder, ranges.length)
      for (const { clock, len } of ranges) {
        encoding.writeVarUint(encoder.restEncoder, clock)
        encoding.writeVarUint(encoder.restEncoder, len)
      }
    }
    return encoder.toUint8Array()
  }
  type Range = { clock: number; len: number }
  const EMPTY = new Uint8Array([0, 0])
  const closingOf = (text: Y.XmlText): { closing: Y.Item; after: Y.Item } => {
    let closing: Y.Item | null = null
    for (let node = text._start; node; node = node.right) {
      if (node.content instanceof Y.ContentFormat) closing = node
    }
    return { closing: closing as Y.Item, after: (closing as Y.Item).right as Y.Item }
  }
  const suggested = () =>
    storedDoc((text) => {
      text.insert(0, 'abc', { insertion: change(WRITER) })
      text.insert(3, ' attacker text', {})
    })

  it('refuses an unsorted delete set that hides the deleted end of someone else’s suggestion', () => {
    const doc = suggested()
    const { closing, after } = closingOf(textAt(doc))
    const update = withDeletes(EMPTY, [
      [
        closing.id.client,
        [
          { clock: after.id.clock, len: 1 },
          { clock: closing.id.clock, len: 1 },
        ],
      ],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses a delete range of length zero', () => {
    const doc = suggested()
    const { closing } = closingOf(textAt(doc))
    const update = withDeletes(EMPTY, [
      [
        closing.id.client,
        [
          { clock: closing.id.clock + 1, len: 0 },
          { clock: closing.id.clock, len: 1 },
        ],
      ],
    ])

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses a repeated delete range that multiplies moved suggestion text', () => {
    const own = change(WRITER)
    const doc = storedDoc((text) => text.insert(0, 'do not pay ', { insertion: own }))
    const update = edit(doc, 20, (copy) => {
      textAt(copy).delete(0, 11)
      copy.getXmlFragment('default').push([paragraph('pay do not pay do not ', { insertion: own })])
    })
    const ranges = [...Y.decodeUpdate(update).ds.clients]
    const repeated = withDeletes(
      update,
      ranges.map(([client, list]) => [client, [...list, ...list, ...list]]),
    )

    expect(
      checker.check(doc, Y.diffUpdate(repeated, Y.encodeStateVector(doc)), writerOf(OTHER)).ok,
    ).toBe(false)
  })

  const deleting = (own: ReturnType<typeof change>) =>
    storedDoc((text) => {
      text.insert(0, 'do ')
      text.insert(3, 'not ', { deletion: own })
      text.insert(7, 'pay')
    })

  it('refuses retyping someone else’s suggested deletion as their insertion', () => {
    const own = change(WRITER)
    const doc = deleting(own)
    const update = edit(doc, 20, (copy) => {
      textAt(copy).delete(3, 4)
      textAt(copy).insert(3, 'not ', { insertion: own })
    })

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('refuses moving someone else’s suggested deletion into a new paragraph as their insertion', () => {
    const own = change(WRITER)
    const doc = deleting(own)
    const update = edit(doc, 20, (copy) => {
      textAt(copy).delete(3, 4)
      copy.getXmlFragment('default').push([paragraph('not ', { insertion: own })])
    })

    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })

  it('accepts moving a replacement suggestion with its deletion and insertion kept apart', () => {
    const own = change(WRITER)
    const doc = storedDoc((text) => {
      text.insert(0, 'do ')
      text.insert(3, 'not ', { deletion: own })
      text.insert(7, 'never ', { insertion: own })
      text.insert(13, 'pay')
    })
    const moved = (copy: Y.Doc) => {
      textAt(copy).delete(3, 10)
      const element = new Y.XmlElement('paragraph')
      const text = new Y.XmlText()
      element.insert(0, [text])
      copy.getXmlFragment('default').push([element])
      text.insert(0, 'not ', { deletion: own })
      text.insert(4, 'never ', { insertion: own })
    }

    expect(checker.check(doc, edit(doc, 20, moved), writerOf(WRITER)).ok).toBe(true)
    expect(checker.check(doc, edit(doc, 21, moved), writerOf(OTHER)).ok).toBe(true)
  })

  it('accepts merged real updates that delete next to and across each other', () => {
    const doc = storedDoc((text) => text.insert(0, 'abcdefghijklmnop'))
    const copy = copyOf(doc, 20)
    const state = Y.encodeStateVector(copy)
    const updates: Uint8Array[] = []
    copy.on('update', (update: Uint8Array) => updates.push(update))
    textAt(copy).delete(2, 2)
    textAt(copy).delete(2, 2)
    textAt(copy).insert(1, 'xyz')
    textAt(copy).delete(0, 3)
    textAt(copy).delete(5, 1)
    const other = copyOf(doc, 30)
    const otherState = Y.encodeStateVector(other)
    textAt(other).delete(10, 3)
    updates.push(Y.encodeStateAsUpdate(other, otherState))

    expect(checker.check(doc, Y.mergeUpdates(updates), writerOf(WRITER)).ok).toBe(true)
    expect(checker.check(doc, Y.encodeStateAsUpdate(copy, state), writerOf(WRITER)).ok).toBe(true)
  })

  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const keyOf = (index: number): string => {
    let suffix = ''
    for (let digit = 0, rest = index; digit < 8; digit++, rest = Math.floor(rest / 64)) {
      suffix += DIGITS[rest % 64]
    }
    return `insertion--${suffix}`
  }
  const noteOf = (index: number): string => keyOf(index).replace('insertion', 'note')

  it('refuses opening too many of your own suggestions over stored text without typing', () => {
    const doc = storedDoc((text) => text.insert(0, 'hello'))
    const own = change(OTHER)
    const update = edit(doc, 20, (copy) => {
      const attributes: Record<string, unknown> = {}
      for (let index = 0; index < 300; index++) attributes[noteOf(index)] = own
      textAt(copy).format(0, 5, attributes)
    })

    expect(new UpdateChecker(NOTED, DEFAULT_LIMITS).check(doc, update, writerOf(OTHER))).toEqual({
      ok: false,
      tooLarge: true,
    })
  })

  it('refuses removing the ends of many of your own suggestions so too many stay open', () => {
    const own = change(OTHER)
    const doc = storedDoc((text) => {
      for (let index = 0; index < 300; index++) text.insert(index, 'a', { [keyOf(index)]: own })
    })
    const closings: Range[] = []
    for (let node = textAt(doc)._start; node; node = node.right) {
      if (node.content instanceof Y.ContentFormat && node.content.value === null) {
        closings.push({ clock: node.id.clock, len: 1 })
      }
    }
    closings.sort((first, second) => first.clock - second.clock)
    const update = withDeletes(EMPTY, [[10, closings]])

    expect(closings.length).toBeGreaterThan(256)
    expect(checker.check(doc, update, writerOf(OTHER)).ok).toBe(false)
  })
})

describe('after the sixth review', () => {
  const writerOf = (user: { id: string; name: string }) => ({
    id: user.id,
    name: user.name,
    heldBy: () => undefined,
  })
  const Figure = defineExtension({
    name: 'figure',
    defaultOptions: {},
    nodes: () => ({
      figure: { group: 'block', atom: true, attrs: { src: {} }, toDOM: () => ['figure'] },
    }),
  })
  const FIGURES = [...basicExtensions, Figure]
  const figures = new UpdateChecker(createSchema(FIGURES), DEFAULT_LIMITS)
  const figureOf = (doc: Y.Doc): Y.XmlElement =>
    doc.getXmlFragment('default').get(0) as Y.XmlElement
  const storedFigure = (): Y.Doc => {
    const doc = new Y.Doc()
    doc.clientID = 10
    doc.transact(() => {
      const figure = new Y.XmlElement('figure')
      figure.setAttribute('src', 'a.png')
      doc.getXmlFragment('default').push([figure])
    })
    return doc
  }
  const srcOf = (doc: Y.Doc): Y.ID =>
    ((figureOf(doc) as unknown as { _map: Map<string, Y.Item> })._map.get('src') as Y.Item).id
  const crafted = (
    clock: number,
    origin: Y.ID,
    content: Y.ContentAny | Y.ContentDeleted,
    client = 20,
  ) => new Y.Item(Y.createID(client, clock), null, origin, null, null, null, null, content)
  const encode = (items: Y.Item[], deletes: [number, number][] = [], client = 20): Uint8Array => {
    const encoder = new Y.UpdateEncoderV1()
    encoding.writeVarUint(encoder.restEncoder, items.length > 0 ? 1 : 0)
    if (items.length > 0) {
      encoding.writeVarUint(encoder.restEncoder, items.length)
      encoder.writeClient(client)
      encoding.writeVarUint(encoder.restEncoder, (items[0] as Y.Item).id.clock)
      for (const item of items) item.write(encoder, 0)
    }
    encoding.writeVarUint(encoder.restEncoder, deletes.length > 0 ? 1 : 0)
    if (deletes.length > 0) {
      encoding.writeVarUint(encoder.restEncoder, client)
      encoding.writeVarUint(encoder.restEncoder, deletes.length)
      for (const [clock, len] of deletes) {
        encoding.writeVarUint(encoder.restEncoder, clock)
        encoding.writeVarUint(encoder.restEncoder, len)
      }
    }
    return encoder.toUint8Array()
  }
  const suffixed = (count: number): Record<string, unknown> => {
    const own = change(WRITER)
    const attributes: Record<string, unknown> = {}
    for (let index = 0; index < count; index++) {
      attributes[`insertion--${index.toString(36).padStart(8, '0')}`] = own
    }
    return attributes
  }

  it('refuses suggestions under the suffix the editor only adds to overlapping marks', async () => {
    const { url } = await start({ extensions: TRACKED })
    const socket = client(url)
    await tracked(socket, 'writer')

    push(socket, (fragment) => fragment.push([paragraph('hello world', suffixed(256))]))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses a single suggestion under a suffix', () => {
    const doc = new Y.Doc()
    const copy = new Y.Doc()
    copy.getXmlFragment('default').push([paragraph('x', suffixed(1))])

    const verdict = new UpdateChecker(SCHEMA, DEFAULT_LIMITS).check(
      doc,
      Y.encodeStateAsUpdate(copy),
      writerOf(WRITER),
    )

    expect(verdict).toEqual({ ok: false, tooLarge: false })
  })

  it('accepts a real suggestion written through the editor binding next to overlapping comments', () => {
    const schema = createSchema([...TRACKED, Comments])
    const { comment, insertion } = schema.marks as Record<string, MarkType>
    const first = (comment as MarkType).create({ id: 'thread-1' })
    const second = (comment as MarkType).create({ id: 'thread-2' })
    const suggestion = (insertion as MarkType).create(change(WRITER))
    const page = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('ab', [first]),
        schema.text('cd', [first, second]),
        schema.text('ef', [second, suggestion]),
        schema.text('gh', [suggestion]),
      ]),
    ])
    const doc = new Y.Doc()
    const copy = new Y.Doc()
    const fragment = copy.getXmlFragment('default')
    const { meta } = initProseMirrorDoc(fragment, schema)
    copy.transact(() => updateYFragment(copy, fragment, page, meta))
    const keys = new Set<string>()
    for (const struct of Y.decodeUpdate(Y.encodeStateAsUpdate(copy)).structs) {
      if (struct instanceof Y.Item && struct.content instanceof Y.ContentFormat) {
        keys.add(struct.content.key.replace(/--.*/, '--'))
      }
    }

    expect(keys).toEqual(new Set(['comment--', 'insertion']))
    expect(
      new UpdateChecker(schema, DEFAULT_LIMITS).check(
        doc,
        Y.encodeStateAsUpdate(copy),
        writerOf(WRITER),
      ).ok,
    ).toBe(true)
  })

  it('refuses removing a required attribute with a deleted replacement', async () => {
    const { url } = await start({ extensions: FIGURES })
    const socket = client(url)
    await socket.auth('writer', 'doc-1', await schemaFingerprint(createSchema(FIGURES)))
    await socket.take(MESSAGE.auth)
    push(socket, (fragment) => {
      const figure = new Y.XmlElement('figure')
      figure.setAttribute('src', 'a.png')
      fragment.push([figure])
    })
    const update = encode(
      [crafted(0, srcOf(socket.doc), new Y.ContentDeleted(1), socket.doc.clientID + 1)],
      [],
      socket.doc.clientID + 1,
    )

    socket.send(MESSAGE.sync, (encoder) => writeUpdate(encoder, update))

    expect(await socket.closed).toBe(CLOSE.invalidUpdate)
  })

  it('refuses removing a required attribute with a replacement deleted in the same change', () => {
    const doc = storedFigure()
    const update = encode([crafted(0, srcOf(doc), new Y.ContentAny(['b.png']))], [[0, 1]])

    expect(figures.check(doc, update, writerOf(WRITER)).ok).toBe(false)
  })

  it('refuses removing a required attribute at the end of a replacement chain', () => {
    const doc = storedFigure()
    const update = encode(
      [
        crafted(0, srcOf(doc), new Y.ContentAny(['b.png'])),
        crafted(1, Y.createID(20, 0), new Y.ContentAny(['c.png'])),
      ],
      [[1, 1]],
    )

    expect(figures.check(doc, update, writerOf(WRITER)).ok).toBe(false)
  })

  it('refuses a new block whose required attribute is set and removed in the same change', () => {
    const copy = new Y.Doc()
    copy.clientID = 20
    copy.transact(() => {
      const figure = new Y.XmlElement('figure')
      copy.getXmlFragment('default').push([figure])
      figure.setAttribute('src', 'a.png')
    })
    const clock = Y.getState(copy.store, 20)
    const update = Y.mergeUpdates([
      Y.encodeStateAsUpdate(copy),
      encode([crafted(clock, srcOf(copy), new Y.ContentAny(['b.png']))], [[clock, 1]]),
    ])

    expect(figures.check(new Y.Doc(), update, writerOf(WRITER)).ok).toBe(false)
  })

  it('accepts honest changes of a required attribute', () => {
    const doc = storedFigure()
    const copy = new Y.Doc()
    copy.clientID = 21
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
    const state = Y.encodeStateVector(copy)
    copy.transact(() => figureOf(copy).setAttribute('src', 'b.png'))
    copy.transact(() => figureOf(copy).setAttribute('src', 'c.png'))

    expect(figures.check(doc, Y.encodeStateAsUpdate(copy, state), writerOf(WRITER)).ok).toBe(true)
  })
})
