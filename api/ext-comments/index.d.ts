import { isCommentId } from "./threads.js";
import { Extension } from "@viveeditor/core";
import { Command } from "prosemirror-state";
export interface CommentAnchor {
  id: string;
  from: number;
  to: number;
  text: string;
}
declare module "@viveeditor/core" {
  interface CommandRegistry {
    addComment: (id: string) => Command;
    removeComment: (id: string) => Command;
    setActiveComment: (id: string | null) => Command;
  }
  interface QueryRegistry {
    comments: () => readonly CommentAnchor[];
    commentsAt: () => readonly string[];
    activeComment: () => string | null;
  }
}
export declare const Comments: Extension<Record<string, never>>;
export { isCommentId };
