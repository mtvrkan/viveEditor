import { S as ServerThreadsMessage, l as CollabAccess, u as CollabUser } from "./protocol.chunk.js";
import { JSONContent } from "@viveeditor/core";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Schema } from "prosemirror-model";
type CollabStatus = "connecting" | "connected" | "offline" | "too-large" | "refused" | "diverged" | "denied" | "reset";
interface TooLargeChange {
  reason: "update" | "document";
  size: number;
  limit: number | null;
}
interface OfflineOptions {
  userId: string;
}
interface CollabProviderOptions {
  url: string;
  document: string;
  token?: string;
  getToken?: () => string | Promise<string>;
  offline?: OfflineOptions | null;
  WebSocket?: typeof WebSocket;
  minRetry?: number;
  maxRetry?: number;
}
interface CollabEvents {
  status: {
    status: CollabStatus;
    code: number | null;
  };
  access: {
    access: CollabAccess;
    moderator: boolean;
  };
  synced: Record<string, never>;
  seed: Record<string, never>;
  threads: ServerThreadsMessage;
  error: {
    code: string;
  };
  "too-large": TooLargeChange;
}
type Listener<Name extends keyof CollabEvents> = (event: CollabEvents[Name]) => void;
interface CollabProvider {
  readonly doc: Y.Doc;
  readonly awareness: Awareness;
  readonly status: CollabStatus;
  readonly access: CollabAccess | null;
  readonly user: CollabUser | null;
  readonly moderator: boolean;
  readonly synced: boolean;
  readonly canSeed: boolean;
  readonly offline: boolean;
  readonly unsent: boolean;
  readonly tooLarge: TooLargeChange | null;
  readonly localDocument: JSONContent | null;
  attach(schema: Schema): void;
  reconnect(): void;
  on<Name extends keyof CollabEvents>(name: Name, listener: Listener<Name>): () => void;
  sendThreads(opId: string, action: unknown): boolean;
  takeSeed(): boolean;
  declineSeed(): void;
  clearOffline(): Promise<void>;
  destroy(): void;
}
declare function clearAllOfflineData(): Promise<void>;
declare function createCollabProvider(options: CollabProviderOptions): CollabProvider;
export { OfflineOptions as a, createCollabProvider as c, CollabStatus as i, CollabProvider as n, TooLargeChange as o, CollabProviderOptions as r, clearAllOfflineData as s, CollabEvents as t };
