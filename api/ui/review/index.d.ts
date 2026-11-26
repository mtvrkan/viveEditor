import { n as Locale } from "../commands.chunk.js";
import { n as UiPlugin } from "../plugins.chunk.js";
import { CommentAuthor, ThreadStore } from "@viveeditor/ext-comments/threads";
interface ReviewMessages {
  comments: string;
  addComment: string;
  closeComments: string;
  openThreads: string;
  resolvedThreads: string;
  filter: string;
  detached: string;
  empty: string;
  emptyResolved: string;
  placeholder: string;
  replyPlaceholder: string;
  save: string;
  cancel: string;
  reply: string;
  resolve: string;
  reopen: string;
  edit: string;
  remove: string;
  more: string;
  confirmRemove: string;
  goToText: string;
  edited: string;
  you: string;
  fromWord: string;
  selectFirst: string;
  textChanged: string;
  refused: string;
  added: string;
  replied: string;
  resolved: string;
  reopened: string;
  removed: string;
  readOnly: string;
  count: string;
}
export declare const reviewMessages: (locale: Locale, overrides?: Partial<ReviewMessages>) => ReviewMessages;
interface CommentsPanelOptions {
  threads: ThreadStore;
  user: CommentAuthor | null | (() => CommentAuthor | null);
  open?: boolean;
  messages?: Partial<ReviewMessages>;
}
export declare function commentsPanel(options: CommentsPanelOptions): UiPlugin;
export type { CommentsPanelOptions, ReviewMessages };
