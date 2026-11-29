import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { type CollabProvider, createCollabProvider } from '@viveeditor/collab'
import { encodeAuth, encodeMessage, MESSAGE, PROTOCOL_VERSION } from '@viveeditor/collab/protocol'
import { createSchema, schemaFingerprint } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import * as decoding from 'lib0/decoding'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { prosemirrorToYXmlFragment } from 'y-prosemirror'
import { writeSyncStep1 } from 'y-protocols/sync'
import * as Y from 'yjs'
import { type CollabGrant, createCollabServer, type StoredDocument } from '../src/index.js'

const ORIGIN = 'https://app.example.test'
const HOUR = 3_600_000
const PARAGRAPHS = 5000
const LARGE_PARAGRAPHS = 34_000
const ROOMS = 5
const LARGE_ROOMS = 2
const EDITS = 60
const MB = 1_048_576

const BUDGET = {
  openMs: 1500,
  remoteP95Ms: 50,
  seedMs: 3000,
  roomMb: 40,
  largeSeedMs: 10_000,
  largeBlockMs: 1500,
  largeRoomMb: 150,
}

const WORDS = ['editör', 'metin', 'yazı', 'başlık', 'paragraf', 'İstanbul', 'ırmak', 'öğrenci']
const schema = createSchema(basicExtensions)
let fingerprint = ''

const people: Record<string, CollabGrant['user']> = {
  ada: { id: 'u1', name: 'Ada', color: '#1d4ed8' },
  lin: { id: 'u2', name: 'Lin', color: '#b91c1c' },
}

class OriginSocket extends WebSocket {
  constructor(address: string) {
    super(address, { origin: ORIGIN })
  }
}

function words(seed: number, count: number): string {
  return Array.from({ length: count }, (_, index) => WORDS[(seed * 7 + index * 3) % WORDS.length])
    .join(' ')
    .concat(' ')
}

function articleFragment(doc: Y.Doc, paragraphs = PARAGRAPHS): void {
  const content = Array.from({ length: paragraphs }, (_, index) =>
    index % 50 === 0
      ? { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: words(index, 6) }] }
      : {
          type: 'paragraph',
          content: [
            { type: 'text', text: words(index, 12) },
            { type: 'text', marks: [{ type: 'bold' }], text: 'kalın yazı' },
            { type: 'text', text: ` ${words(index + 1, 12)}` },
          ],
        },
  )
  prosemirrorToYXmlFragment(
    schema.nodeFromJSON({ type: 'doc', content }),
    doc.getXmlFragment('default'),
  )
}

function articleState(paragraphs = PARAGRAPHS): Uint8Array {
  const doc = new Y.Doc()
  articleFragment(doc, paragraphs)
  return Y.encodeStateAsUpdate(doc)
}

const textLength = (doc: Y.Doc): number => doc.getXmlFragment('default').toString().length

const percentile = (values: readonly number[], rank: number): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((rank / 100) * sorted.length) - 1)] ?? 0
}

function report(name: string, value: number, budget: number, unit = 'ms'): void {
  console.log(`${name}: ${value.toFixed(1)} ${unit} (budget ${budget} ${unit})`)
}

const stops: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop()
})

async function start(stored: Map<string, StoredDocument>): Promise<string> {
  const server = createCollabServer({
    authenticate: ({ token }) => {
      const user = people[token]
      return user ? { access: 'write', user, expiresAt: Date.now() + HOUR } : null
    },
    load: (document) => stored.get(document) ?? null,
    store: (document, value) => {
      stored.set(document, value)
    },
    origins: [ORIGIN],
    extensions: basicExtensions,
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
  return `ws://127.0.0.1:${(http.address() as AddressInfo).port}`
}

function provider(url: string, token: string, document: string): CollabProvider {
  const created = createCollabProvider({
    url,
    document,
    token,
    WebSocket: OriginSocket as unknown as typeof globalThis.WebSocket,
  })
  created.attach(schema)
  stops.push(() => created.destroy())
  return created
}

async function openRoom(url: string, document: string): Promise<WebSocket> {
  const socket = new OriginSocket(url)
  stops.push(() => socket.terminate())
  const synced = new Promise<void>((resolve) => {
    socket.on('message', (data: Buffer) => {
      const decoder = decoding.createDecoder(new Uint8Array(data))
      const type = decoding.readVarUint(decoder)
      if (type === MESSAGE.auth) {
        socket.send(encodeMessage(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, new Y.Doc())))
      } else if (type === MESSAGE.sync && decoding.readVarUint(decoder) === 1) resolve()
    })
  })
  await new Promise<void>((resolve) => socket.on('open', resolve))
  socket.send(encodeAuth({ protocol: PROTOCOL_VERSION, token: 'ada', document, fingerprint }))
  await synced
  return socket
}

function collectGarbage(): () => void {
  setFlagsFromString('--expose-gc')
  return runInNewContext('gc') as () => void
}

async function roomMemory(state: Uint8Array, rooms: number): Promise<number> {
  const gc = collectGarbage()
  const stored = new Map(
    Array.from({ length: rooms }, (_, index) => [`room-${index}`, { state, epoch: 'e1' }]),
  )
  const url = await start(stored)
  gc()
  const before = process.memoryUsage().heapUsed
  for (let index = 0; index < rooms; index++) await openRoom(url, `room-${index}`)
  gc()
  return (process.memoryUsage().heapUsed - before) / rooms / MB
}

beforeAll(async () => {
  fingerprint = await schemaFingerprint(schema)
})

describe.skipIf(!process.env.PERF)('collaboration server performance', () => {
  it('opens a stored 1 MB document for two people within budget', async () => {
    const state = articleState()
    const url = await start(new Map([['big', { state, epoch: 'e1' }]]))

    const began = performance.now()
    const ada = provider(url, 'ada', 'big')
    const lin = provider(url, 'lin', 'big')
    await vi.waitFor(() => expect(ada.synced && lin.synced).toBe(true), { timeout: 10_000 })
    const openMs = performance.now() - began

    report(
      `open stored ${(state.length / MB).toFixed(2)} MB document for two`,
      openMs,
      BUDGET.openMs,
    )
    expect(textLength(lin.doc)).toBeGreaterThan(MB)
    expect(openMs).toBeLessThan(BUDGET.openMs)
  }, 30_000)

  it('carries each keystroke to the other person within budget in a 1 MB document', async () => {
    const url = await start(new Map([['big', { state: articleState(), epoch: 'e1' }]]))
    const ada = provider(url, 'ada', 'big')
    const lin = provider(url, 'lin', 'big')
    await vi.waitFor(() => expect(ada.synced && lin.synced).toBe(true), { timeout: 10_000 })
    const middle = (doc: Y.Doc) =>
      (doc.getXmlFragment('default').get(PARAGRAPHS / 2) as Y.XmlElement).get(0) as Y.XmlText

    const durations: number[] = []
    for (let index = 0; index < EDITS; index++) {
      const expected = middle(lin.doc).length + 1
      const began = performance.now()
      middle(ada.doc).insert(0, 'a')
      await vi.waitFor(() => expect(middle(lin.doc).length).toBe(expected), { interval: 1 })
      durations.push(performance.now() - began)
    }

    const p95 = percentile(durations, 95)
    report('remote keystroke p95 in 1 MB document', p95, BUDGET.remoteP95Ms)
    expect(p95).toBeLessThan(BUDGET.remoteP95Ms)
  }, 30_000)

  it('accepts a 1 MB document written in one change and shares it within budget', async () => {
    const url = await start(new Map())
    const ada = provider(url, 'ada', 'fresh')
    const lin = provider(url, 'lin', 'fresh')
    await vi.waitFor(() => expect(ada.synced && lin.synced).toBe(true))

    const began = performance.now()
    ada.doc.transact(() => articleFragment(ada.doc))
    await vi.waitFor(() => expect(textLength(lin.doc)).toBeGreaterThan(MB), { timeout: 10_000 })
    const seedMs = performance.now() - began

    report('share a 1 MB document written in one change', seedMs, BUDGET.seedMs)
    expect(ada.status).toBe('connected')
    expect(seedMs).toBeLessThan(BUDGET.seedMs)
  }, 30_000)

  it('keeps server memory per open 1 MB document within budget', async () => {
    const perRoom = await roomMemory(articleState(), ROOMS)

    report('server heap per open 1 MB document', perRoom, BUDGET.roomMb, 'MB')
    expect(perRoom).toBeLessThan(BUDGET.roomMb)
  }, 60_000)

  it('keeps server memory per open 10 MB document within budget', async () => {
    const perRoom = await roomMemory(articleState(LARGE_PARAGRAPHS), LARGE_ROOMS)

    report('server heap per open 10 MB document', perRoom, BUDGET.largeRoomMb, 'MB')
    expect(perRoom).toBeLessThan(BUDGET.largeRoomMb)
  }, 60_000)

  it('accepts a 10 MB document written in one change within budget', async () => {
    const url = await start(new Map())
    const ada = provider(url, 'ada', 'large')
    const lin = provider(url, 'lin', 'large')
    await vi.waitFor(() => expect(ada.synced && lin.synced).toBe(true))
    const draft = new Y.Doc()
    articleFragment(draft, LARGE_PARAGRAPHS)
    const size = Y.encodeStateAsUpdate(draft).byteLength
    const structs = Y.decodeUpdate(Y.encodeStateAsUpdate(draft)).structs.length
    draft.destroy()
    const delay = monitorEventLoopDelay({ resolution: 10 })
    delay.enable()

    const began = performance.now()
    ada.doc.transact(() => articleFragment(ada.doc, LARGE_PARAGRAPHS))
    const expected = textLength(ada.doc)
    await vi.waitFor(() => expect(textLength(lin.doc)).toBe(expected), {
      timeout: 30_000,
      interval: 50,
    })
    const seedMs = performance.now() - began
    delay.disable()

    const blockMs = delay.max / 1e6
    console.log(`10 MB change: ${(size / MB).toFixed(2)} MB, ${structs} structs`)
    report('share a 10 MB document written in one change', seedMs, BUDGET.largeSeedMs)
    report(
      'longest event loop block while sharing it (two clients in process)',
      blockMs,
      BUDGET.largeBlockMs,
    )
    expect(ada.status).toBe('connected')
    expect(seedMs).toBeLessThan(BUDGET.largeSeedMs)
    expect(blockMs).toBeLessThan(BUDGET.largeBlockMs)
  }, 60_000)
})
