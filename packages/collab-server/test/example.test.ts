import { encodeAuth, MESSAGE, PROTOCOL_VERSION, readJson } from '@viveeditor/collab/protocol'
import { createSchema, schemaFingerprint } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import * as decoding from 'lib0/decoding'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { CollabGrant } from '../src/index.js'

interface TokenModule {
  TOKEN_LIFETIME: number
  signToken(claims: unknown, secret: string): string
  verifyToken(
    token: unknown,
    options: {
      secret: string
      audience: string
      document: string
      now?: number
      revokedBefore?: (userId: string) => number
    },
  ): CollabGrant | null
}

interface ServerModule {
  proxyAddress(request: {
    headers: Record<string, string | undefined>
    socket: { remoteAddress?: string }
  }): string
  startExampleServer(options: {
    secret: string
    origins: string[]
    port?: number
    limits?: Record<string, number>
  }): Promise<{ port: number; revokeUser(userId: string): number; close(): Promise<void> }>
}

const load = <T>(name: string): Promise<T> =>
  import(new URL(`../example/${name}`, import.meta.url).href) as Promise<T>

const { signToken, TOKEN_LIFETIME, verifyToken } = await load<TokenModule>('token.mjs')
const { proxyAddress, startExampleServer } = await load<ServerModule>('server.mjs')

const SECRET = 'a-test-secret-that-is-long-enough-1234'
const ORIGIN = 'https://app.example.test'
const NOW = 1_800_000_000_000
const options = { secret: SECRET, audience: 'viveeditor-collab', document: 'doc-1', now: NOW }
const claims = {
  sub: 'u1',
  name: 'Ada',
  color: '#1d4ed8',
  aud: 'viveeditor-collab',
  doc: 'doc-1',
  exp: Math.floor((NOW + 60_000) / 1000),
  access: 'write',
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function respell(token: string): string {
  const last = token.at(-1) as string
  return `${token.slice(0, -1)}${ALPHABET[ALPHABET.indexOf(last) ^ 1]}`
}

async function signIn(port: number, token: string, fingerprint: string): Promise<number> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/collab`, { origin: ORIGIN })
  socket.on('error', () => undefined)
  const answer = new Promise<number>((resolve) => {
    socket.on('message', (data) => resolve(new Uint8Array(data)[0] as number))
    socket.on('close', (code) => resolve(code))
  })
  await new Promise<void>((resolve) => socket.on('open', resolve))
  socket.send(encodeAuth({ protocol: PROTOCOL_VERSION, token, document: 'doc-1', fingerprint }))
  const result = await answer
  socket.terminate()
  return result
}

const stops: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop()
})

describe('example token', () => {
  it('turns a signed token into a grant for its document', () => {
    expect(verifyToken(signToken(claims, SECRET), options)).toEqual({
      access: 'write',
      user: { id: 'u1', name: 'Ada', color: '#1d4ed8' },
      expiresAt: claims.exp * 1000,
      moderator: false,
    })
  })

  it.each([
    ['another secret', signToken(claims, 'another-secret-that-is-long-enough-12')],
    ['another document', signToken({ ...claims, doc: 'doc-2' }, SECRET)],
    ['another audience', signToken({ ...claims, aud: 'other' }, SECRET)],
    ['no subject', signToken({ ...claims, sub: '' }, SECRET)],
    ['an expired time', signToken({ ...claims, exp: Math.floor(NOW / 1000) - 1 }, SECRET)],
    [
      'a lifetime past five minutes',
      signToken({ ...claims, exp: Math.floor((NOW + TOKEN_LIFETIME + 60_000) / 1000) }, SECRET),
    ],
    ['an unknown access', signToken({ ...claims, access: 'admin' }, SECRET)],
    ['a time that is not a whole number', signToken({ ...claims, exp: 'soon' }, SECRET)],
    ['a list instead of claims', signToken([claims], SECRET)],
    ['three parts', `${signToken(claims, SECRET)}.x`],
    ['no issue time', signToken({ ...claims, iat: undefined }, SECRET)],
    [
      'an issue time in the future',
      signToken({ ...claims, iat: Math.floor(NOW / 1000) + 120 }, SECRET),
    ],
    ['a second spelling of the same signature', respell(signToken(claims, SECRET))],
    ['characters outside base64url', `${signToken(claims, SECRET)}=`],
    [
      'a changed body',
      `${Buffer.from(JSON.stringify({ ...claims, access: 'write', sub: 'u2' })).toString('base64url')}.${signToken(claims, SECRET).split('.')[1]}`,
    ],
  ])('refuses a token with %s', (_name, token) => {
    expect(verifyToken(token, options)).toBeNull()
  })

  it('refuses a token issued before the person was revoked', () => {
    const token = signToken({ ...claims, iat: Math.floor(NOW / 1000) - 10 }, SECRET)
    expect(verifyToken(token, { ...options, revokedBefore: () => NOW - 60_000 })).not.toBeNull()
    expect(verifyToken(token, { ...options, revokedBefore: () => NOW - 1000 })).toBeNull()
  })

  it('refuses a token that is not a string or is too long', () => {
    expect(verifyToken(42, options)).toBeNull()
    expect(verifyToken('a'.repeat(5000), options)).toBeNull()
  })
})

describe('example server', () => {
  it('needs a long secret and the allowed origins', async () => {
    await expect(
      startExampleServer({ secret: 'short', origins: [ORIGIN], port: 0 }),
    ).rejects.toThrow(/32 bytes/)
    await expect(startExampleServer({ secret: SECRET, origins: [], port: 0 })).rejects.toThrow(
      /origins/,
    )
  })

  it('signs in a browser with a token and refuses other paths', async () => {
    const running = await startExampleServer({ secret: SECRET, origins: [ORIGIN], port: 0 })
    stops.push(() => running.close())
    const token = signToken(
      { ...claims, exp: Math.floor((Date.now() + 60_000) / 1000), moderator: true },
      SECRET,
    )
    const fingerprint = await schemaFingerprint(createSchema(basicExtensions))

    const socket = new WebSocket(`ws://127.0.0.1:${running.port}/collab`, { origin: ORIGIN })
    socket.on('error', () => undefined)
    const first = new Promise<Uint8Array>((resolve) =>
      socket.on('message', (data) => resolve(new Uint8Array(data))),
    )
    await new Promise<void>((resolve) => socket.on('open', resolve))
    socket.send(encodeAuth({ protocol: PROTOCOL_VERSION, token, document: 'doc-1', fingerprint }))
    const decoder = decoding.createDecoder(await first)
    expect(decoding.readVarUint(decoder)).toBe(MESSAGE.auth)
    expect(readJson(decoder)).toMatchObject({
      access: 'write',
      user: { id: 'u1', name: 'Ada' },
      moderator: true,
    })
    socket.terminate()
  })

  it('answers other paths with 404 and keeps a revoked person out with their old token', async () => {
    const running = await startExampleServer({ secret: SECRET, origins: [ORIGIN], port: 0 })
    stops.push(() => running.close())
    const fingerprint = await schemaFingerprint(createSchema(basicExtensions))
    const token = signToken(
      {
        ...claims,
        iat: Math.floor(Date.now() / 1000) - 5,
        exp: Math.floor((Date.now() + 60_000) / 1000),
      },
      SECRET,
    )
    const status = await new Promise<number>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${running.port}/other`, { origin: ORIGIN })
      socket.on('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0))
      socket.on('error', () => resolve(0))
    })
    expect(status).toBe(404)

    expect(await signIn(running.port, token, fingerprint)).toBe(MESSAGE.auth)
    running.revokeUser('u1')
    expect(await signIn(running.port, token, fingerprint)).toBe(4403)
  })

  it('passes its limits to the collaboration server', async () => {
    const running = await startExampleServer({
      secret: SECRET,
      origins: [ORIGIN],
      port: 0,
      limits: { connectsPerMinute: 1 },
    })
    stops.push(() => running.close())
    const upgrade = () =>
      new Promise<number>((resolve) => {
        const socket = new WebSocket(`ws://127.0.0.1:${running.port}/collab`, { origin: ORIGIN })
        socket.on('open', () => {
          socket.terminate()
          resolve(101)
        })
        socket.on('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0))
        socket.on('error', () => resolve(0))
      })

    const first = await upgrade()
    const second = await upgrade()

    expect([first, second]).toEqual([101, 429])
  })

  it('reads the client address from the last forwarded entry behind a trusted proxy', () => {
    const socket = { remoteAddress: '10.0.0.2' }
    expect(proxyAddress({ headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }, socket })).toBe(
      '203.0.113.7',
    )
    expect(proxyAddress({ headers: {}, socket })).toBe('10.0.0.2')
  })
})
