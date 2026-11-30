declare module 'ws' {
  import type { ClientRequest, IncomingMessage } from 'node:http'
  import type { Duplex } from 'node:stream'

  export interface ServerOptions {
    noServer: true
    clientTracking: boolean
    perMessageDeflate: false
    maxPayload: number
    maxPendingAutoPongs: number
    closeTimeout: number
  }

  export interface ClientOptions {
    origin?: string
    headers?: Record<string, string>
    autoPong?: boolean
  }

  export class WebSocket {
    constructor(url: string, options?: ClientOptions)
    readonly readyState: number
    readonly bufferedAmount: number
    binaryType: string
    send(data: Uint8Array): void
    close(code?: number, reason?: string): void
    terminate(): void
    ping(): void
    pong(): void
    on(event: 'open' | 'ping' | 'pong', listener: () => void): this
    on(event: 'message', listener: (data: Buffer, isBinary: boolean) => void): this
    on(event: 'close', listener: (code: number, reason: Buffer) => void): this
    on(event: 'error', listener: (error: Error) => void): this
    on(
      event: 'unexpected-response',
      listener: (request: ClientRequest, response: IncomingMessage) => void,
    ): this
  }

  export class WebSocketServer {
    constructor(options: ServerOptions)
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      callback: (socket: WebSocket) => void,
    ): void
    close(): void
  }
}
