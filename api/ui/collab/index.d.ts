import { n as Locale } from "../commands.chunk.js";
import { n as UiPlugin } from "../plugins.chunk.js";
interface PresenceMessages {
  people: string;
  you: string;
  alone: string;
  oneOther: string;
  others: string;
  connecting: string;
  connected: string;
  offline: string;
  offlineDetail: string;
  refused: string;
  refusedDetail: string;
  diverged: string;
  divergedDetail: string;
  denied: string;
  deniedDetail: string;
  reset: string;
  resetDetail: string;
  tooLarge: string;
  tooLargeDetail: string;
  documentFull: string;
  documentFullDetail: string;
  retry: string;
  readOnly: string;
  readOnlyDetail: string;
  writable: string;
  restored: string;
}
export declare const presenceMessages: (locale: Locale, overrides?: Partial<PresenceMessages>) => PresenceMessages;
type PresenceStatus = "connecting" | "connected" | "offline" | "too-large" | "refused" | "diverged" | "denied" | "reset";
interface PresenceTooLarge {
  reason: "update" | "document";
  size: number;
  limit: number | null;
}
interface PresenceAwareness {
  readonly clientID: number;
  getStates(): Map<number, unknown>;
  on(event: "change", listener: () => void): void;
  off(event: "change", listener: () => void): void;
}
interface PresenceProvider {
  readonly status: PresenceStatus;
  readonly access: "read" | "write" | null;
  readonly user: {
    name: string;
    color: string;
  } | null;
  readonly awareness: PresenceAwareness;
  readonly unsent?: boolean;
  readonly tooLarge?: PresenceTooLarge | null;
  reconnect?(): void;
  on(name: "status" | "access" | "too-large", listener: () => void): () => void;
}
interface CollabPresenceOptions {
  provider: PresenceProvider;
  messages?: Partial<PresenceMessages>;
}
export declare function collabPresence(options: CollabPresenceOptions): UiPlugin;
export type { CollabPresenceOptions, PresenceAwareness, PresenceMessages, PresenceProvider, PresenceStatus, PresenceTooLarge };
