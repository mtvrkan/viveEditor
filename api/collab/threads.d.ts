import { n as CollabProvider } from "./provider.chunk.js";
import { CommentAuthor, ThreadRejectListener, ThreadStore } from "@viveeditor/ext-comments/threads";
export type SharedThreadsProvider = Pick<CollabProvider, "status" | "access" | "user" | "on" | "sendThreads">;
export interface SharedThreadsOptions {
  inFlight?: number;
  retries?: number;
  retryDelay?: number;
}
export interface SharedThreads extends ThreadStore {
  readonly author: CommentAuthor | null;
  readonly pending: number;
  onReject(listener: ThreadRejectListener): () => void;
  destroy(): void;
}
export declare function createSharedThreads(provider: SharedThreadsProvider, options?: SharedThreadsOptions): SharedThreads;
