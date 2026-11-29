import {
  CLOSE,
  CLOSE_REASON,
  type CollabAccess,
  ERROR,
  encodeJson,
  encodeMessage,
  MESSAGE,
  readJson,
} from '@viveeditor/collab/protocol'
import { isCommentId } from '@viveeditor/ext-comments/threads'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { writeSyncStep1 } from 'y-protocols/sync'
import * as Y from 'yjs'
import { awarenessMessage, readAwareness } from './awareness.js'
import type { CollabGrant } from './grant.js'
import { Bucket, type CollabServerLimits } from './limits.js'
import type { Peer, Room } from './room.js'

const SYNC_STEP2 = 1

export interface SessionOuter {
  readonly present: boolean
  send(message: Uint8Array): void
  sendCounted(message: Uint8Array): void
  close(code: number, reason?: string): void
  crash(): void
}

export interface SessionLink {
  receive(data: Uint8Array, now: number): void
  setAccess(grant: CollabGrant): void
  leave(): void
}

export interface HostedRoom {
  readonly name: string
  readonly peerCount: number
  readonly destroyed: boolean
  readonly busy: boolean
  readonly dirty: boolean
  joining: number
  open(outer: SessionOuter, grant: CollabGrant): SessionLink
  flush(): Promise<void>
  destroy(): void
}

export class RoomSession implements Peer, SessionLink {
  private lastStep1: number | null = null
  private readonly presence: Bucket
  private readonly comments: Bucket

  constructor(
    private readonly room: Room,
    private readonly outer: SessionOuter,
    public grant: CollabGrant,
    private readonly limits: CollabServerLimits,
  ) {
    this.presence = new Bucket(limits.awarenessPerSecond, 1000)
    this.comments = new Bucket(
      limits.threadsBurst,
      (limits.threadsBurst / limits.threadsPerSecond) * 1000,
    )
  }

  get access(): CollabAccess {
    return this.grant.access
  }

  get userId(): string {
    return this.grant.user.id
  }

  get present(): boolean {
    return this.outer.present
  }

  send(message: Uint8Array): void {
    this.outer.send(message)
  }

  start(): void {
    const { room, grant } = this
    room.peers.add(this)
    this.send(
      encodeJson(MESSAGE.auth, {
        access: grant.access,
        user: grant.user,
        seed: room.offerSeed(this),
        epoch: room.epoch,
        expiresAt: grant.expiresAt,
        moderator: grant.moderator === true,
        limits: {
          message: this.limits.message,
          documentSize: this.limits.documentSize,
        },
      }),
    )
    if (grant.access === 'write') {
      this.send(encodeMessage(MESSAGE.sync, (encoder) => writeSyncStep1(encoder, room.doc)))
    }
    const present = room.awareness.snapshot()
    if (present.length > 0) this.send(awarenessMessage(present))
    if (room.threads) this.outer.sendCounted(room.threads.message())
  }

  setAccess(grant: CollabGrant): void {
    this.grant = grant
    if (grant.access === 'read') this.room.dropSeed(this)
  }

  leave(): void {
    this.room.leave(this)
  }

  receive(data: Uint8Array, now: number): void {
    const decoder = decoding.createDecoder(data)
    switch (decoding.readVarUint(decoder)) {
      case MESSAGE.sync:
        this.sync(decoder, now)
        return
      case MESSAGE.seed:
        this.room.dropSeed(this)
        return
      case MESSAGE.awareness:
        this.awareness(decoding.readVarUint8Array(decoder), now)
        return
      case MESSAGE.threads:
        this.threads(decoder, data.byteLength, now)
        return
      default:
        this.outer.close(CLOSE.badMessage)
    }
  }

  private close(code: number, reason?: string): void {
    this.outer.close(code, reason)
  }

  private tooLarge(reason: string): void {
    this.close(CLOSE.tooLarge, reason)
  }

  private sync(decoder: decoding.Decoder, now: number): void {
    const { room, grant } = this
    const kind = decoding.readVarUint(decoder)
    if (kind === 0) {
      if (this.lastStep1 !== null && now - this.lastStep1 < this.limits.syncInterval) {
        this.close(CLOSE.tooMany)
        return
      }
      this.lastStep1 = now
      const state = room.stateFor(decoding.readVarUint8Array(decoder))
      this.outer.sendCounted(
        encodeMessage(MESSAGE.sync, (encoder) => {
          encoding.writeVarUint(encoder, SYNC_STEP2)
          encoding.writeVarUint8Array(encoder, state)
        }),
      )
      return
    }
    if (kind !== 1 && kind !== 2) {
      this.close(CLOSE.badMessage)
      return
    }
    const update = decoding.readVarUint8Array(decoder)
    if (grant.access !== 'write') {
      this.send(
        encodeMessage(MESSAGE.error, (encoder) => encoding.writeVarString(encoder, ERROR.readOnly)),
      )
      return
    }
    const size = update.byteLength
    const userBytes = room.userBytes.get(grant.user.id)
    if (size > userBytes.capacity || size > room.bytes.capacity) {
      this.tooLarge(CLOSE_REASON.update)
      return
    }
    if (!userBytes.take(size, now) || !room.takeBytes(grant.user.id, size, now)) {
      this.close(CLOSE.tooMany)
      return
    }
    let trimmed: Uint8Array
    try {
      trimmed = Y.diffUpdate(update, Y.encodeStateVector(room.doc))
    } catch {
      this.close(CLOSE.invalidUpdate)
      return
    }
    const writer = {
      id: grant.user.id,
      name: grant.user.name,
      heldBy: (client: number) => room.awareness.heldBy(client, now),
    }
    const verdict = room.check(trimmed, writer)
    if (!verdict.ok) {
      if (verdict.tooLarge) this.tooLarge(CLOSE_REASON.update)
      else this.close(CLOSE.invalidUpdate)
      return
    }
    const fit = room.fits(trimmed.byteLength, verdict.structs, now)
    if (fit === 'full') this.tooLarge(CLOSE_REASON.document)
    else if (fit === 'busy') this.close(CLOSE.tooMany)
    if (fit !== 'ok') return
    room.accept(trimmed.byteLength)
    Y.applyUpdate(room.doc, trimmed, this)
    room.awareness.wrote(verdict.clients, grant.user.id)
    room.reportBrokenContent(verdict.parents, grant.user.id)
    if (room.pending) {
      room.dropPending()
      this.close(CLOSE.invalidUpdate)
    }
  }

  private awareness(update: Uint8Array, now: number): void {
    const { room, grant, limits } = this
    if (!this.presence.take(1, now)) {
      this.close(CLOSE.tooMany)
      return
    }
    if (update.byteLength > limits.awarenessMessage) {
      this.close(CLOSE.tooLarge)
      return
    }
    const result = room.awareness.apply(
      this,
      grant.user,
      readAwareness(update, limits.clientIds),
      limits.clientIds,
    )
    if ('refused' in result) {
      this.close(CLOSE.badMessage)
      return
    }
    const removed = result.accepted.filter((entry) => entry.state === null)
    const states = result.accepted.filter((entry) => entry.state !== null)
    room.shareAwareness(removed, this)
    if (
      states.length > 0 &&
      room.userPresence.get(grant.user.id).take(1, now) &&
      room.presence.take(1, now)
    ) {
      room.shareAwareness(states, this)
    }
  }

  private threads(decoder: decoding.Decoder, size: number, now: number): void {
    const { room } = this
    if (size > this.limits.threadMessage) {
      this.close(CLOSE.tooLarge)
      return
    }
    const message = readJson(decoder)
    const opId = (message as { opId?: unknown } | null)?.opId
    if (typeof message !== 'object' || message === null || !isCommentId(opId)) {
      this.close(CLOSE.badMessage)
      return
    }
    const reject = (reason: string): void =>
      this.send(encodeJson(MESSAGE.threads, { type: 'reject', opId, reason }))
    if (!room.threads) reject('disabled')
    else if (this.grant.access !== 'write') reject(ERROR.readOnly)
    else if (!this.comments.take(1, now)) reject('busy')
    else room.threads.submit(this, opId, (message as { action?: unknown }).action)
  }
}
