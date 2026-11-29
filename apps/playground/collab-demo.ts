import { randomBytes } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Connect, Plugin } from 'vite'
import { classicExtensions } from 'viveeditor'
import { startExampleServer } from '../../packages/collab-server/example/server.mjs'
import { signToken } from '../../packages/collab-server/example/token.mjs'

const DOCUMENT = /^[a-z0-9-]{1,64}$/
const LONGEST_BODY = 1024
const LIFETIME = 300
const LOCAL_LIMITS = {
  connectsPerMinute: 1000,
  failuresPerMinute: 1000,
  pendingPerAddress: 200,
  connectionsPerAddress: 500,
  connectionsPerUser: 200,
}
const PEOPLE: Record<string, { name: string; color: string }> = {
  ada: { name: 'Ada', color: '#1d4ed8' },
  lin: { name: 'Lin', color: '#b91c1c' },
  okur: { name: 'Okur', color: '#047857' },
}

interface Running {
  port: number
  close(): Promise<void>
}

function answer(response: ServerResponse, status: number, body?: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(body === undefined ? '' : JSON.stringify(body))
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > LONGEST_BODY) throw new RangeError('Body too long')
  }
  return JSON.parse(body)
}

function collabDemo(httpServer: Server | null): Connect.NextHandleFunction {
  const secret = randomBytes(32).toString('hex')
  let running: Promise<Running> | null = null
  const start = (port: number): Promise<Running> => {
    running ??= startExampleServer({
      secret,
      origins: [`http://localhost:${port}`, `http://127.0.0.1:${port}`],
      port: 0,
      host: '127.0.0.1',
      extensions: classicExtensions,
      limits: LOCAL_LIMITS,
    })
    return running
  }
  httpServer?.once('close', () => {
    void running?.then((server) => server.close())
  })
  return (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname !== '/collab-token') {
      next()
      return
    }
    void (async () => {
      const port = (httpServer?.address() as AddressInfo | null)?.port ?? 0
      const contentType = request.headers['content-type'] ?? ''
      if (
        request.method !== 'POST' ||
        !contentType.startsWith('application/json') ||
        request.headers['sec-fetch-site'] === 'cross-site'
      ) {
        answer(response, 415)
        return
      }
      const body = await readBody(request).catch(() => null)
      const document = typeof body === 'object' && body ? Reflect.get(body, 'document') : null
      const id = url.searchParams.get('as') ?? 'ada'
      const person = PEOPLE[id]
      if (typeof document !== 'string' || !DOCUMENT.test(document) || !person) {
        answer(response, 403)
        return
      }
      const server = await start(port)
      const now = Math.floor(Date.now() / 1000)
      const token = signToken(
        {
          sub: id,
          name: person.name,
          color: person.color,
          aud: 'viveeditor-collab',
          doc: document,
          exp: now + LIFETIME,
          access: id === 'okur' ? 'read' : 'write',
          moderator: id === 'ada',
        },
        secret,
      )
      answer(response, 200, { url: `ws://localhost:${server.port}/collab`, token })
    })().catch(() => answer(response, 500))
  }
}

export function collabDemoPlugin(): Plugin {
  return {
    name: 'viveeditor-collab-demo',
    configureServer(server) {
      server.middlewares.use(collabDemo(server.httpServer as Server | null))
    },
    configurePreviewServer(server) {
      if (process.env.VIVE_COLLAB_DEMO !== 'e2e') return
      server.middlewares.use(collabDemo(server.httpServer as Server | null))
    },
  }
}
