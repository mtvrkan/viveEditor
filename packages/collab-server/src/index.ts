export { CLOSE, ERROR, PROTOCOL_VERSION } from '@viveeditor/collab/protocol'
export type { AuthenticateRequest, CollabServerEvent, CollabTarget } from './connection.js'
export type { CollabGrant } from './grant.js'
export { type CollabServerLimits, DEFAULT_LIMITS } from './limits.js'
export type { StoredDocument } from './room.js'
export {
  type AccessOptions,
  type CollabServer,
  type CollabServerOptions,
  createCollabServer,
} from './server.js'
export type { CanResolve, ResolveRequest } from './threads.js'
export type { CollabWorkers } from './worker-protocol.js'
