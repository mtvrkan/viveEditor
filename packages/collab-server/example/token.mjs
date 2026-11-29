import { createHmac, timingSafeEqual } from 'node:crypto'

export const TOKEN_LIFETIME = 5 * 60 * 1000
const CLOCK_SKEW = 30_000
const LONGEST_TOKEN = 4096
const PART = /^[A-Za-z0-9_-]+$/

const sign = (body, secret) => createHmac('sha256', secret).update(body).digest()

export function signToken(claims, secret) {
  const stamped = { iat: Math.floor(Date.now() / 1000), ...claims }
  const body = Buffer.from(JSON.stringify(stamped)).toString('base64url')
  return `${body}.${sign(body, secret).toString('base64url')}`
}

function readClaims(body) {
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    return typeof claims === 'object' && claims !== null && !Array.isArray(claims) ? claims : null
  } catch {
    return null
  }
}

export function verifyToken(
  token,
  { secret, audience, document, now = Date.now(), revokedBefore = () => 0 },
) {
  if (typeof token !== 'string' || token.length > LONGEST_TOKEN) return null
  const parts = token.split('.')
  if (parts.length !== 2 || !parts.every((part) => PART.test(part))) return null
  const [body, signature] = parts
  const expected = sign(body, secret)
  const given = Buffer.from(signature, 'base64url')
  if (given.toString('base64url') !== signature) return null
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  const claims = readClaims(body)
  if (!claims) return null
  const { sub, name, color, aud, doc, iat, exp, access, moderator } = claims
  if (typeof sub !== 'string' || sub === '' || aud !== audience || doc !== document) return null
  if (!Number.isSafeInteger(exp) || !Number.isSafeInteger(iat)) return null
  const expiresAt = exp * 1000
  const issuedAt = iat * 1000
  if (expiresAt <= now || expiresAt > now + TOKEN_LIFETIME + CLOCK_SKEW) return null
  if (issuedAt > now + CLOCK_SKEW || issuedAt < revokedBefore(sub)) return null
  if (access !== 'read' && access !== 'write') return null
  return {
    access,
    user: {
      id: sub,
      name: typeof name === 'string' ? name : sub,
      color: typeof color === 'string' ? color : '#1d4ed8',
    },
    expiresAt,
    moderator: moderator === true,
  }
}
