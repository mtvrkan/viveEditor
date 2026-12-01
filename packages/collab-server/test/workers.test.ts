import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  encodeAuth,
  encodeMessage,
  MESSAGE,
  PROTOCOL_VERSION,
  readJson,
} from '@viveeditor/collab/protocol'
import { createSchema, type Extension, schemaFingerprint } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import * as decoding from 'lib0/decoding'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import * as Y from 'yjs'
import type {
  CollabServerEvent,
  CollabServerOptions,
  createCollabServer as CreateCollabServer,
  StoredDocument,
} from '../src/index.js'

const BUILT = '../dist/index.js'
const ORIGIN = 'https://app.example.test'
const WRITER = { id: 'u1', name: 'Ada', color: '#1d4ed8' }
const BASIC = new URL('./fixtures/basic-extensions.mjs', import.meta.url)
const FRAGILE = new URL('./fixtures/fragile-extensions.mjs', import.meta.url)

let createCollabServer: typeof CreateCollabServer
let fragile: readonly Extension[] = []
const stops: (() => Promise<void>)[] = []
const sockets: WebSocket[] = []

beforeAll(async () => {
  createCollabServer = ((await import(BUILT)) as { createCollabServer: typeof CreateCollabServer })
    .createCollabServer
  fragile = ((await import(FRAGILE.href)) as { extensions: readonly Extension[] }).extensions
})

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate()
  for (const stop of stops.splice(0)) await stop()
})

interface Harness {
  url: string
  events: CollabServerEvent[]
  stored: Map<string, StoredDocument>
}

async function start(overrides: Partial<CollabServerOptions> = {}): Promise<Harness> {
  const events: CollabServerEvent[] = []
  const stored = new Map<string, StoredDocument>()
  const server = createCollabServer({
    authenticate: () => ({ access: 'write', user: WRITER, expiresAt: Date.now() + 60_000 }),
    load: (document) => stored.get(document) ?? null,
    store: (document, value) => {
      stored.set(document, value)
    },
    origins: [ORIGIN],
    extensions: basicExtensions,
    workers: { module: BASIC, count: 2 },
    onEvent: (event) => events.push(event),
    ...overrides,
    limits: { storeDelay: 20, ...overrides.limits },
  })
  const http = createServer()
  http.on('upgrade', (request, socket, head) => server.handleUpgrade(request, socket, head))
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  stops.push(async () => {
    await server.close()
    http.closeAllConnections()
    http.close()
  })
  return { url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}`, events, stored }
}

class Peer {
  readonly socket: WebSocket
  readonly inbox: Uint8Array[] = []
  readonly closed: Promise<number>
  readonly opened: Promise<void>

  constructor(url: string) {
    this.socket = new WebSocket(url, { origin: ORIGIN })
    sockets.push(this.socket)
    this.socket.on('message', (data) => this.inbox.push(new Uint8Array(data as Buffer)))
    this.socket.on('error', () => undefined)
    this.closed = new Promise((resolve) => this.socket.on('close', (code) => resolve(code)))
    this.opened = new Promise((resolve) => this.socket.on('open', () => resolve()))
  }

  async signIn(document: string, extensions: readonly Extension[] = basicExtensions) {
    await this.opened
    const fingerprint = await schemaFingerprint(createSchema(extensions))
    this.socket.send(encodeAuth({ protocol: PROTOCOL_VERSION, token: 't', document, fingerprint }))
    return readJson(await this.take(MESSAGE.auth))
  }

  async take(type: number, kind?: number): Promise<decoding.Decoder> {
    let found: decoding.Decoder | null = null
    await vi.waitFor(
      () => {
        const index = this.inbox.findIndex((message) => {
          if (message[0] !== type) return false
          return kind === undefined || message[1] === kind
        })
        expect(index).toBeGreaterThanOrEqual(0)
        const decoder = decoding.createDecoder(this.inbox.splice(index, 1)[0] as Uint8Array)
        decoding.readVarUint(decoder)
        found = decoder
      },
      { timeout: 15_000, interval: 5 },
    )
    return found as unknown as decoding.Decoder
  }

  update(update: Uint8Array): void {
    this.socket.send(encodeMessage(MESSAGE.sync, (encoder) => writeUpdate(encoder, update)))
  }

  askState(): void {
    this.socket.send(encodeMessage(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc())))
  }
}

function heavyUpdate(paragraphs: number): Uint8Array {
  const doc = new Y.Doc()
  const fragment = doc.getXmlFragment('default')
  doc.transact(() => {
    const items = Array.from({ length: paragraphs }, (_, index) => {
      const paragraph = new Y.XmlElement('paragraph')
      paragraph.insert(0, [new Y.XmlText(`p${index}`)])
      return paragraph
    })
    fragment.insert(0, items)
  })
  return Y.encodeStateAsUpdate(doc)
}

const SYNC_STEP2 = 1

describe('rooms in worker threads', () => {
  it('answers another document while a large change is checked in its own worker', async () => {
    const { url } = await start()
    const busy = new Peer(url)
    const watcher = new Peer(url)
    const calm = new Peer(url)
    await busy.signIn('busy')
    await watcher.signIn('busy')
    await calm.signIn('calm')
    const update = heavyUpdate(120_000)

    const sentAt = performance.now()
    busy.update(update)
    calm.askState()
    await calm.take(MESSAGE.sync, SYNC_STEP2)
    const calmAnswered = performance.now() - sentAt
    await watcher.take(MESSAGE.sync, 2)
    const busyShared = performance.now() - sentAt

    expect(calmAnswered).toBeLessThan(500)
    expect(busyShared).toBeGreaterThan(calmAnswered)
  }, 60_000)

  it('closes only the documents of a worker that stops and opens them again', async () => {
    const { url, events } = await start({
      extensions: fragile,
      workers: { module: FRAGILE, count: 2 },
    })
    const broken = new Peer(url)
    const other = new Peer(url)
    await broken.signIn('broken', fragile)
    await other.signIn('other', fragile)
    const doc = new Y.Doc()
    const element = new Y.XmlElement('fragile')
    element.setAttribute('kind', 'stop-worker')
    doc.getXmlFragment('default').push([element])

    broken.update(Y.encodeStateAsUpdate(doc))

    expect(await broken.closed).toBe(1011)
    expect(other.socket.readyState).toBe(1)
    expect(events).toContainEqual({ type: 'failed', stage: 'worker', document: null })
    const again = new Peer(url)
    await vi.waitFor(async () => expect(await again.signIn('broken', fragile)).toBeTruthy(), {
      timeout: 10_000,
    })
  }, 30_000)

  it('stops a worker that passes its memory cap and opens the document again', async () => {
    const { url, events } = await start({
      extensions: fragile,
      workers: { module: FRAGILE, count: 1, memory: 64 },
    })
    const greedy = new Peer(url)
    await greedy.signIn('greedy', fragile)
    const doc = new Y.Doc()
    const element = new Y.XmlElement('fragile')
    element.setAttribute('kind', 'fill-memory')
    doc.getXmlFragment('default').push([element])

    greedy.update(Y.encodeStateAsUpdate(doc))

    expect(await greedy.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'worker', document: null })
    await vi.waitFor(
      async () => {
        const again = new Peer(url)
        expect(await Promise.race([again.signIn('greedy', fragile), again.closed])).toMatchObject({
          access: 'write',
        })
      },
      { timeout: 20_000, interval: 250 },
    )
  }, 30_000)

  it('reports a store hook that fails in the worker as a failed store', async () => {
    const { url, events } = await start({
      store: () => {
        throw new Error('disk full')
      },
    })
    const peer = new Peer(url)
    await peer.signIn('doc')

    peer.update(heavyUpdate(2))

    await vi.waitFor(() =>
      expect(events).toContainEqual({ type: 'failed', stage: 'store', document: 'doc' }),
    )
  })

  it('refuses to open documents when the worker module builds another schema', async () => {
    const { url, events } = await start({ workers: { module: FRAGILE, count: 1 } })
    const peer = new Peer(url)
    await peer.opened
    const fingerprint = await schemaFingerprint(createSchema(basicExtensions))

    peer.socket.send(
      encodeAuth({ protocol: PROTOCOL_VERSION, token: 't', document: 'doc', fingerprint }),
    )

    expect(await peer.closed).toBe(1011)
    expect(events).toContainEqual({ type: 'failed', stage: 'load', document: 'doc' })
  })

  it('stores the document with its client id owners from the worker', async () => {
    const { url, stored } = await start()
    const peer = new Peer(url)
    await peer.signIn('doc')
    const doc = new Y.Doc()
    doc.getXmlFragment('default').push([new Y.XmlElement('paragraph')])

    peer.update(Y.encodeStateAsUpdate(doc))

    await vi.waitFor(() => expect(stored.get('doc')?.owners).toEqual([[doc.clientID, WRITER.id]]))
  })
})
