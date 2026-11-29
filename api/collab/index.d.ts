import { l as CollabAccess, n as AuthResult, r as CLOSE, u as CollabUser, y as PROTOCOL_VERSION } from "./protocol.chunk.js";
import { a as OfflineOptions, c as createCollabProvider, i as CollabStatus, n as CollabProvider, o as TooLargeChange, r as CollabProviderOptions, s as clearAllOfflineData, t as CollabEvents } from "./provider.chunk.js";
import { Editor, Extension } from "@viveeditor/core";
export declare function followCollabUser(editor: Editor, provider: CollabProvider): () => void;
interface CursorUser {
  name?: unknown;
  color?: unknown;
}
export declare function cursorColor(value: unknown): string;
export declare function cursorTextColor(color: string): string;
export declare function cursorName(value: unknown): string;
export declare function buildCursor(user: CursorUser): HTMLElement;
export declare function buildSelection(user: CursorUser): {
  class: string;
  style: string;
};
interface CollaborationOptions {
  provider: CollabProvider | null;
  cursors: boolean;
}
declare module "@viveeditor/core" {
  interface QueryRegistry {
    collabStatus: () => CollabProvider["status"] | null;
  }
}
export declare const FRAGMENT = "default";
export declare const Collaboration: Extension<CollaborationOptions>;
export { type AuthResult, CLOSE, type CollabAccess, type CollabEvents, type CollabProvider, type CollabProviderOptions, type CollabStatus, type CollabUser, type CollaborationOptions, type OfflineOptions, PROTOCOL_VERSION, type TooLargeChange, clearAllOfflineData, createCollabProvider };
