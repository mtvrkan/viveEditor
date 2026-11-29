export interface CommentAuthor {
  id: string;
  name: string;
}
export interface ThreadComment {
  id: string;
  author: CommentAuthor;
  body: string;
  created: string;
  edited?: string;
}
export interface Thread {
  id: string;
  resolved: boolean;
  comments: readonly ThreadComment[];
}
export type ThreadAction = {
  type: "create";
  thread: Thread;
} | {
  type: "reply";
  threadId: string;
  comment: ThreadComment;
} | {
  type: "edit";
  threadId: string;
  commentId: string;
  body: string;
  edited: string;
} | {
  type: "removeComment";
  threadId: string;
  commentId: string;
} | {
  type: "resolve";
  threadId: string;
  resolved: boolean;
} | {
  type: "remove";
  threadId: string;
};
export type ThreadListener = (threads: readonly Thread[], action: ThreadAction | null) => void;
export type ThreadRejectListener = (action: ThreadAction, reason: string) => void;
export interface ThreadStore {
  readonly threads: readonly Thread[];
  get(id: string): Thread | undefined;
  load(value: unknown): void;
  apply(action: ThreadAction): boolean;
  subscribe(listener: ThreadListener): () => void;
  onReject?(listener: ThreadRejectListener): () => void;
  toJSON(): Thread[];
}
export interface ThreadLimits {
  readonly threads: number;
  readonly comments: number;
  readonly id: number;
  readonly authorId: number;
  readonly authorName: number;
  readonly body: number;
}
export declare const THREAD_LIMITS: ThreadLimits;
export declare function isCommentId(value: unknown): value is string;
export declare function createCommentId(): string;
export declare function cleanAuthor(value: unknown): CommentAuthor | null;
export declare function cleanComment(value: unknown): ThreadComment | null;
export declare function cleanThread(value: unknown): Thread | null;
export declare function cleanThreads(value: unknown): Thread[];
export interface ReconcileOptions {
  user: CommentAuthor;
  moderator?: boolean;
  now?: string;
}
export declare function reconcileThreads(stored: unknown, incoming: unknown, options: ReconcileOptions): Thread[];
export declare function createThreadStore(initial?: unknown): ThreadStore;
