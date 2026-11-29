import { type CollabUser, encodeMessage, MESSAGE } from '@viveeditor/collab/protocol'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'

export interface AwarenessEntry {
  clientId: number
  clock: number
  state: Record<string, unknown> | null
}

interface Owned {
  clientClock: number
  state: Record<string, unknown>
  owner: AwarenessOwner
}

export interface AwarenessOwner {
  readonly userId: string | null
}

const MAX_CLIENT = 0xffffffff
const MAX_CLOCK = 0xffffffff
const RESERVE = 60_000
const KEPT = 1024
const FRAGMENT = 'default'
const POSITION_KEYS = new Set(['type', 'tname', 'item', 'assoc'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isInteger = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max

function cleanId(value: unknown): { client: number; clock: number } | null | undefined {
  if (value === null || value === undefined) return null
  if (!isRecord(value) || Object.keys(value).some((key) => key !== 'client' && key !== 'clock')) {
    return undefined
  }
  const { client, clock } = value
  return isInteger(client, MAX_CLIENT) && isInteger(clock, MAX_CLOCK)
    ? { client, clock }
    : undefined
}

function cleanPosition(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => !POSITION_KEYS.has(key)))
    return undefined
  const type = cleanId(value.type)
  const item = cleanId(value.item)
  const tname = value.tname ?? null
  const assoc = value.assoc ?? 0
  if (type === undefined || item === undefined) return undefined
  if (tname !== null && tname !== FRAGMENT) return undefined
  if (assoc !== -1 && assoc !== 0 && assoc !== 1) return undefined
  return { type, tname, item, assoc }
}

export function cleanCursor(value: unknown): Record<string, unknown> | null | undefined {
  if (value === null || value === undefined) return null
  if (!isRecord(value) || Object.keys(value).some((key) => key !== 'anchor' && key !== 'head')) {
    return undefined
  }
  const anchor = cleanPosition(value.anchor)
  const head = cleanPosition(value.head)
  return anchor && head ? { anchor, head } : undefined
}

export function readAwareness(update: Uint8Array, most: number): AwarenessEntry[] {
  const decoder = decoding.createDecoder(update)
  const count = decoding.readVarUint(decoder)
  if (count > most) throw new RangeError('Too many awareness entries.')
  const entries: AwarenessEntry[] = []
  for (let index = 0; index < count; index++) {
    const clientId = decoding.readVarUint(decoder)
    const clock = decoding.readVarUint(decoder)
    const state: unknown = JSON.parse(decoding.readVarString(decoder))
    if (state !== null && !isRecord(state)) throw new RangeError('Bad awareness state.')
    if (isInteger(clientId, MAX_CLIENT) && isInteger(clock, MAX_CLOCK)) {
      entries.push({ clientId, clock, state })
    }
  }
  if (decoding.hasContent(decoder)) throw new RangeError('Trailing awareness data.')
  return entries
}

export function encodeAwareness(entries: readonly AwarenessEntry[]): Uint8Array {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, entries.length)
  for (const entry of entries) {
    encoding.writeVarUint(encoder, entry.clientId)
    encoding.writeVarUint(encoder, entry.clock)
    encoding.writeVarString(encoder, JSON.stringify(entry.state))
  }
  return encoding.toUint8Array(encoder)
}

export type AwarenessResult = { accepted: AwarenessEntry[] } | { refused: 'many' | 'state' }

interface Planned {
  entry: AwarenessEntry
  cursor: Record<string, unknown> | null
}

export type ClientOwner = readonly [clientId: number, userId: string]

export class RoomAwareness {
  private readonly entries = new Map<number, Owned>()
  private readonly clocks = new Map<number, number>()
  private readonly reserved = new Map<number, { userId: string | null; until: number }>()
  private readonly writers = new Map<number, string>()

  owners(): [number, string][] {
    return [...this.writers]
  }

  restore(owners: readonly ClientOwner[]): void {
    for (const [clientId, userId] of owners) {
      if (!this.writers.has(clientId)) this.writers.set(clientId, userId)
    }
  }

  wrote(clientIds: readonly number[], userId: string): void {
    for (const clientId of clientIds) {
      if (!this.writers.has(clientId)) this.writers.set(clientId, userId)
    }
  }

  apply(
    owner: AwarenessOwner,
    user: CollabUser,
    incoming: readonly AwarenessEntry[],
    most: number,
    now: number = Date.now(),
  ): AwarenessResult {
    const planned: Planned[] = []
    let added = 0
    for (const entry of incoming) {
      const current = this.entries.get(entry.clientId)
      const mine = current?.owner === owner
      if (mine && entry.clock <= current.clientClock) continue
      if (entry.state === null) {
        if (mine) planned.push({ entry, cursor: null })
        continue
      }
      if (current && !mine && current.owner.userId !== owner.userId) continue
      if (!current && this.reservedFor(entry.clientId, owner.userId, now)) continue
      const writer = this.writers.get(entry.clientId)
      if (writer !== undefined && writer !== owner.userId) continue
      const cursor = cleanCursor(entry.state.cursor)
      if (cursor === undefined) return { refused: 'state' }
      if (!mine) {
        added += 1
        if (this.owned(owner) + added > most) return { refused: 'many' }
      }
      planned.push({ entry, cursor })
    }
    const shown = { name: user.name, color: user.color }
    const accepted: AwarenessEntry[] = []
    for (const { entry, cursor } of planned) {
      const clock = this.tick(entry.clientId, entry.clock)
      if (entry.state === null) {
        this.entries.delete(entry.clientId)
        accepted.push({ clientId: entry.clientId, clock, state: null })
        continue
      }
      const state = { user: shown, cursor }
      this.entries.set(entry.clientId, { clientClock: entry.clock, state, owner })
      this.reserved.delete(entry.clientId)
      accepted.push({ clientId: entry.clientId, clock, state })
    }
    return { accepted }
  }

  snapshot(): AwarenessEntry[] {
    return [...this.entries].map(([clientId, { state }]) => ({
      clientId,
      clock: this.clocks.get(clientId) ?? 0,
      state,
    }))
  }

  remove(owner: AwarenessOwner, now: number = Date.now()): AwarenessEntry[] {
    const removed: AwarenessEntry[] = []
    for (const [clientId, entry] of this.entries) {
      if (entry.owner !== owner) continue
      this.entries.delete(clientId)
      this.reserve(clientId, owner, now)
      removed.push({ clientId, clock: this.tick(clientId, 0), state: null })
    }
    return removed
  }

  heldBy(clientId: number, now: number = Date.now()): string | null | undefined {
    const writer = this.writers.get(clientId)
    if (writer !== undefined) return writer
    const entry = this.entries.get(clientId)
    if (entry) return entry.owner.userId
    const hold = this.reserved.get(clientId)
    return hold && hold.until > now ? hold.userId : undefined
  }

  private reservedFor(clientId: number, userId: string | null, now: number): boolean {
    const hold = this.reserved.get(clientId)
    if (!hold) return false
    if (hold.until <= now) {
      this.reserved.delete(clientId)
      return false
    }
    return hold.userId !== userId
  }

  private reserve(clientId: number, owner: AwarenessOwner, now: number): void {
    this.reserved.delete(clientId)
    this.reserved.set(clientId, { userId: owner.userId, until: now + RESERVE })
    for (const [id, hold] of this.reserved) {
      if (this.reserved.size <= KEPT && hold.until > now) break
      this.reserved.delete(id)
    }
  }

  private tick(clientId: number, wanted: number): number {
    const clock = Math.min(MAX_CLOCK, Math.max(wanted, (this.clocks.get(clientId) ?? -1) + 1))
    this.clocks.delete(clientId)
    this.clocks.set(clientId, clock)
    for (const id of this.clocks.keys()) {
      if (this.clocks.size <= KEPT) break
      if (!this.entries.has(id) && !this.reserved.has(id)) this.clocks.delete(id)
    }
    return clock
  }

  private owned(owner: AwarenessOwner): number {
    let count = 0
    for (const entry of this.entries.values()) if (entry.owner === owner) count += 1
    return count
  }
}

export const awarenessMessage = (entries: readonly AwarenessEntry[]): Uint8Array =>
  encodeMessage(MESSAGE.awareness, (encoder) =>
    encoding.writeVarUint8Array(encoder, encodeAwareness(entries)),
  )
