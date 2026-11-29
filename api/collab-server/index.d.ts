import { CLOSE, CollabAccess, CollabUser, ERROR, PROTOCOL_VERSION } from "@viveeditor/collab/protocol";
import { Extension } from "@viveeditor/core";
import { Thread } from "@viveeditor/ext-comments/threads";
import "ws";
import "yjs";
import { IncomingMessage } from "node:http";
import { Duplex } from "node:stream";
import "prosemirror-model";
interface CollabGrant {
  access: CollabAccess;
  user: CollabUser;
  expiresAt: number;
  moderator?: boolean;
}
interface CollabServerLimits {
  authTimeout: number;
  authMessage: number;
  authConcurrency: number;
  failuresPerMinute: number;
  connectsPerMinute: number;
  longestGrant: number;
  hookTimeout: number;
  pending: number;
  pendingPerAddress: number;
  connections: number;
  connectionsPerAddress: number;
  connectionsPerUser: number;
  connectionsPerDocument: number;
  roomsPerUser: number;
  rooms: number;
  message: number;
  messagesPerSecond: number;
  awarenessMessage: number;
  awarenessPerSecond: number;
  roomAwarenessPerSecond: number;
  clientIds: number;
  bytesBurst: number;
  bytesPerSecond: number;
  roomBytesBurst: number;
  roomBytesPerSecond: number;
  bufferedAmount: number;
  pingInterval: number;
  syncInterval: number;
  reauthInterval: number;
  documentSize: number;
  documentItems: number;
  outgoingBytes: number;
  updateStructs: number;
  deleteRanges: number;
  stringLength: number;
  depth: number;
  clockSkew: number;
  measureInterval: number;
  storeDelay: number;
  storeMaxWait: number;
  seedTimeout: number;
  threadMessage: number;
  threadsPerSecond: number;
  threadsBurst: number;
  threadsSize: number;
  threadsPerUser: number;
  threadQueue: number;
  threadsPending: number;
  resolveTimeout: number;
}
export declare const DEFAULT_LIMITS: Readonly<CollabServerLimits>;
type ClientOwner = readonly [clientId: number, userId: string];
interface ResolveRequest {
  document: string;
  user: CollabUser;
  moderator: boolean;
  thread: Thread;
  resolved: boolean;
}
type CanResolve = (request: ResolveRequest) => boolean | Promise<boolean>;
interface StoredDocument {
  state: Uint8Array;
  epoch: string;
  owners?: readonly ClientOwner[];
}
interface AuthenticateRequest {
  token: string;
  document: string;
  request: IncomingMessage;
  reauth: boolean;
}
type CollabServerEvent = {
  type: "connected";
  document: string;
  userId: string;
  access: CollabAccess;
} | {
  type: "refused";
  code: number;
  document: string | null;
} | {
  type: "closed";
  code: number;
  document: string | null;
  userId: string | null;
} | {
  type: "failed";
  stage: "authenticate" | "load" | "store" | "check" | "message" | "resolve" | "threads" | "worker";
  document: string | null;
  userId?: string;
};
interface CollabTarget {
  document?: string;
  userId?: string;
}
interface CollabWorkers {
  module: URL | string;
  count?: number;
  memory?: number;
}
interface CollabServerOptions {
  authenticate(request: AuthenticateRequest): Promise<CollabGrant | null | undefined> | CollabGrant | null | undefined;
  load(document: string): Promise<StoredDocument | null> | StoredDocument | null;
  store(document: string, stored: StoredDocument): Promise<void> | void;
  loadThreads?(document: string): Promise<unknown> | unknown;
  storeThreads?(document: string, threads: Thread[]): Promise<void> | void;
  canResolve?: CanResolve;
  origins: readonly string[];
  allowMissingOrigin?: boolean;
  extensions: readonly Extension[];
  limits?: Partial<CollabServerLimits>;
  address?: (request: IncomingMessage) => string;
  onEvent?: (event: CollabServerEvent) => void;
  workers?: CollabWorkers;
}
interface CollabServer {
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void;
  revoke(target: CollabTarget): number;
  setAccess(target: CollabTarget, access: CollabAccess, options?: AccessOptions): number;
  close(): Promise<void>;
}
interface AccessOptions {
  moderator?: boolean;
}
export declare function createCollabServer(options: CollabServerOptions): CollabServer;
export { type AccessOptions, type AuthenticateRequest, CLOSE, type CanResolve, type CollabGrant, type CollabServer, type CollabServerEvent, type CollabServerLimits, type CollabServerOptions, type CollabTarget, type CollabWorkers, ERROR, PROTOCOL_VERSION, type ResolveRequest, type StoredDocument };
