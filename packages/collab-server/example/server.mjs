import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createCollabServer } from '@viveeditor/collab-server'
import { basicExtensions } from '@viveeditor/ext-basic'
import { verifyToken } from './token.mjs'

const SHORTEST_SECRET = 32
const CLOSE_WAIT = 15_000
const NOT_FOUND = 'HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

function pathOf(request) {
  try {
    return new URL(request.url ?? '/', 'http://localhost').pathname
  } catch {
    return null
  }
}

export function proxyAddress(request) {
  const forwarded = request.headers['x-forwarded-for']
  const last = typeof forwarded === 'string' ? forwarded.split(',').at(-1)?.trim() : ''
  return last || (request.socket.remoteAddress ?? '')
}

export async function startExampleServer({
  secret,
  origins,
  port = 1234,
  host = '127.0.0.1',
  audience = 'viveeditor-collab',
  path = '/collab',
  extensions = basicExtensions,
  trustProxy = false,
  limits = {},
}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < SHORTEST_SECRET) {
    throw new TypeError(`COLLAB_SECRET must be at least ${SHORTEST_SECRET} bytes.`)
  }
  const documents = new Map()
  const threads = new Map()
  const revoked = new Map()
  const revokedBefore = (userId) => revoked.get(userId) ?? 0
  const collab = createCollabServer({
    origins,
    extensions,
    limits,
    ...(trustProxy ? { address: proxyAddress } : {}),
    authenticate: ({ token, document }) =>
      verifyToken(token, { secret, audience, document, revokedBefore }),
    load: (document) => documents.get(document) ?? null,
    store: (document, stored) => {
      documents.set(document, stored)
    },
    loadThreads: (document) => threads.get(document) ?? null,
    storeThreads: (document, list) => {
      threads.set(document, list)
    },
  })
  const server = createServer((_request, response) => {
    response.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8', Upgrade: 'websocket' })
    response.end('Upgrade Required')
  })
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (pathOf(request) !== path) {
      socket.end(NOT_FOUND)
      return
    }
    collab.handleUpgrade(request, socket, head)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  return {
    server,
    collab,
    port: server.address().port,
    revokeUser(userId) {
      revoked.set(userId, Date.now())
      return collab.revoke({ userId })
    },
    async close() {
      await collab.close()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

const started = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (started) {
  const { env } = process
  const host = env.HOST ?? '127.0.0.1'
  const running = await startExampleServer({
    secret: env.COLLAB_SECRET,
    origins: (env.COLLAB_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    port: Number(env.PORT ?? 1234),
    host,
    ...(env.COLLAB_AUDIENCE ? { audience: env.COLLAB_AUDIENCE } : {}),
    trustProxy: env.COLLAB_TRUSTED_PROXY === '1',
  })
  console.log(`Collaboration server listening on ws://${host}:${running.port}/collab`)
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      setTimeout(() => process.exit(1), CLOSE_WAIT).unref()
      running.close().then(
        () => process.exit(0),
        () => process.exit(1),
      )
    })
  }
}
