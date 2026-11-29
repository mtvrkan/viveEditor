import { COLOR, type CollabAccess, type CollabUser } from '@viveeditor/collab/protocol'
import { cleanAuthor } from '@viveeditor/ext-comments/threads'

export interface CollabGrant {
  access: CollabAccess
  user: CollabUser
  expiresAt: number
  moderator?: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function checkGrant(value: unknown, now: number, longest: number): CollabGrant | null {
  if (!isRecord(value) || !isRecord(value.user)) return null
  const { access, expiresAt } = value
  if (access !== 'read' && access !== 'write') return null
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= now) return null
  const author = cleanAuthor(value.user)
  const color = value.user.color
  if (!author || typeof color !== 'string' || !COLOR.test(color)) return null
  return {
    access,
    user: { id: author.id, name: author.name, color },
    expiresAt: Math.min(expiresAt, now + longest),
    moderator: value.moderator === true,
  }
}
