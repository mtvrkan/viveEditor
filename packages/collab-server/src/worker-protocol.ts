import type { Thread } from '@viveeditor/ext-comments/threads'
import type { ClientOwner } from './awareness.js'
import type { CollabGrant } from './grant.js'
import type { CollabServerLimits } from './limits.js'
import type { StoredDocument } from './room.js'
import type { ResolveRequest } from './threads.js'

export interface CollabWorkers {
  module: URL | string
  count?: number
  memory?: number
}

export type StoreStage = 'store' | 'check' | 'resolve' | 'threads'

export interface RoomWorkerData {
  module: string
  limits: CollabServerLimits
}

export interface OpenRequest {
  document: string
  epoch: string
  state: Uint8Array | null
  owners: readonly ClientOwner[]
  threads: readonly Thread[] | null
}

export type ToWorker =
  | ({
      type: 'open'
      call: number
      room: number
      storesThreads: boolean
      resolves: boolean
    } & OpenRequest)
  | { type: 'join'; room: number; peer: number; grant: CollabGrant }
  | { type: 'frame'; peer: number; data: Uint8Array; now: number }
  | { type: 'access'; peer: number; grant: CollabGrant }
  | { type: 'leave'; peer: number }
  | { type: 'flush'; call: number; room: number }
  | { type: 'destroy'; room: number }
  | { type: 'reply'; call: number; ok: boolean; value?: unknown }

export type FromWorker =
  | { type: 'ready'; fingerprint: string | null }
  | { type: 'opened'; call: number; ok: boolean; mismatch: boolean }
  | { type: 'flushed'; call: number; dirty: boolean }
  | { type: 'send'; peers: number[]; data: Uint8Array; counted: boolean }
  | { type: 'close'; peer: number; code: number; reason?: string | undefined }
  | { type: 'crash'; peer: number }
  | { type: 'store'; call: number; document: string; stored: StoredDocument }
  | { type: 'storeThreads'; call: number; document: string; threads: Thread[] }
  | { type: 'resolve'; call: number; request: ResolveRequest }
  | { type: 'failed'; document: string; stage: StoreStage; userId?: string }
