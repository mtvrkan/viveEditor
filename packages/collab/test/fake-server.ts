import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness'
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import * as Y from 'yjs'
import { type AuthResult, decodeAuth, MESSAGE } from '../src/protocol.js'

type Grant = Omit<AuthResult, 'expiresAt'> & { expiresAt?: number }

export interface FakeServer {
  doc: Y.Doc
  sockets: FakeSocket[]
  auths: { token: string; document: string; fingerprint: string }[]
  grant: (token: string) => Grant | number
  maxMessage: number | null
  refuseWith: { code: number; reason: string }
  holdStateVector: boolean
  held: (() => void)[]
  Socket: typeof WebSocket
  send(socket: FakeSocket, type: number, write: (encoder: encoding.Encoder) => void): void
}

export class FakeSocket {
  static server: FakeServer
  binaryType = 'blob'
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onerror: (() => void) | null = null
  access: 'read' | 'write' | null = null
  sent: Uint8Array[] = []

  constructor(
    readonly url: string,
    readonly server: FakeServer,
  ) {
    server.sockets.push(this)
    queueMicrotask(() => {
      this.readyState = 1
      this.onopen?.()
    })
  }

  send(data: Uint8Array): void {
    const { maxMessage } = this.server
    if (maxMessage !== null && data.byteLength > maxMessage) {
      this.close(this.server.refuseWith.code, this.server.refuseWith.reason)
      return
    }
    this.sent.push(data)
    queueMicrotask(() => receive(this.server, this, data))
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === 3) return
    this.readyState = 3
    queueMicrotask(() => this.onclose?.({ code, reason }))
  }

  deliver(bytes: Uint8Array): void {
    if (this.readyState !== 1) return
    const copy = bytes.slice().buffer
    queueMicrotask(() => this.onmessage?.({ data: copy }))
  }
}

function receive(server: FakeServer, socket: FakeSocket, data: Uint8Array): void {
  const decoder = decoding.createDecoder(data)
  const type = decoding.readVarUint(decoder)
  if (type === MESSAGE.auth) {
    const request = decodeAuth(decoder)
    server.auths.push(request)
    const grant = server.grant(request.token)
    if (typeof grant === 'number') {
      socket.close(grant)
      return
    }
    socket.access = grant.access
    server.send(socket, MESSAGE.auth, (encoder) =>
      encoding.writeVarString(
        encoder,
        JSON.stringify({ expiresAt: Date.now() + 3_600_000, ...grant }),
      ),
    )
    const sendVector = () =>
      server.send(socket, MESSAGE.sync, (encoder) => writeSyncStep1(encoder, server.doc))
    if (server.holdStateVector) server.held.push(sendVector)
    else sendVector()
    return
  }
  if (type === MESSAGE.sync) {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE.sync)
    if (socket.access === 'write') {
      readSyncMessage(decoder, encoder, server.doc, socket)
    } else {
      const kind = decoding.readVarUint(decoder)
      if (kind === 0) {
        const vector = decoding.readVarUint8Array(decoder)
        encoding.writeVarUint(encoder, 1)
        encoding.writeVarUint8Array(encoder, Y.encodeStateAsUpdate(server.doc, vector))
      }
    }
    if (encoding.length(encoder) > 1) socket.deliver(encoding.toUint8Array(encoder))
    return
  }
  if (type === MESSAGE.awareness) {
    const update = decoding.readVarUint8Array(decoder)
    for (const other of server.sockets) {
      if (other !== socket) {
        server.send(other, MESSAGE.awareness, (encoder) =>
          encoding.writeVarUint8Array(encoder, update),
        )
      }
    }
    applyAwarenessUpdate(new Awareness(new Y.Doc()), update, socket)
  }
}

export function createFakeServer(grant: FakeServer['grant']): FakeServer {
  const doc = new Y.Doc()
  const server: FakeServer = {
    doc,
    sockets: [],
    auths: [],
    grant,
    maxMessage: null,
    refuseWith: { code: 1009, reason: '' },
    holdStateVector: false,
    held: [],
    Socket: class extends FakeSocket {
      constructor(url: string) {
        super(url, server)
      }
    } as unknown as typeof WebSocket,
    send(socket, type, write) {
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, type)
      write(encoder)
      socket.deliver(encoding.toUint8Array(encoder))
    },
  }
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    for (const socket of server.sockets) {
      if (socket !== origin) {
        server.send(socket, MESSAGE.sync, (encoder) => writeUpdate(encoder, update))
      }
    }
  })
  return server
}

export { Y }
