import { Extension } from "@viveeditor/core";
import { Command } from "prosemirror-state";
import "prosemirror-model";
interface ChangeAuthor {
  id: string;
  name: string;
}
interface ChangeAttrs {
  id: string;
  author: string;
  name: string;
  time: string;
}
type BreakKind = "insert" | "delete";
interface BreakChange extends ChangeAttrs {
  kind: BreakKind;
}
interface ChangeLimits {
  readonly id: number;
  readonly author: number;
  readonly name: number;
}
export declare const CHANGE_LIMITS: ChangeLimits;
export declare function isChangeId(value: unknown): value is string;
export declare function isChangeAuthor(value: unknown): value is ChangeAuthor;
export declare function isBreakChange(value: unknown): value is BreakChange;
export declare function createChangeId(): string;
type ChangeKind = "insert" | "delete" | "replace";
interface TrackedChange {
  id: string;
  kind: ChangeKind;
  author: string;
  name: string;
  time: string;
  from: number;
  to: number;
  inserted: string;
  deleted: string;
}
export interface TrackChangesOptions {
  user: ChangeAuthor | null;
  suggesting: boolean;
  locked: boolean;
  types: readonly string[];
}
declare module "@viveeditor/core" {
  interface CommandRegistry {
    setSuggesting: (on: boolean) => Command;
    toggleSuggesting: () => Command;
    setChangeAuthor: (user: ChangeAuthor | null) => Command;
    commitSuggestions: () => Command;
    acceptChange: (id: string) => Command;
    rejectChange: (id: string) => Command;
    acceptAllChanges: () => Command;
    rejectAllChanges: () => Command;
  }
  interface QueryRegistry {
    isSuggesting: () => boolean;
    suggestionsLocked: () => boolean;
    changeAuthor: () => ChangeAuthor | null;
    changes: () => readonly TrackedChange[];
    changesAt: () => readonly string[];
    suggestionRefusals: () => number;
  }
}
export declare const TrackChanges: Extension<TrackChangesOptions>;
export type { BreakChange, BreakKind, ChangeAttrs, ChangeAuthor, ChangeKind, ChangeLimits, TrackedChange };
