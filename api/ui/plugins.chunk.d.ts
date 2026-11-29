import { a as Messages, n as Locale, t as CommandAccess } from "./commands.chunk.js";
import { Editor } from "@viveeditor/core";
type IconName = "strike" | "code" | "bulletList" | "orderedList" | "blockquote" | "link" | "undo" | "redo" | "more" | "paragraph" | "heading" | "heading1" | "heading2" | "heading3" | "eyedropper" | "horizontalRule" | "chevron" | "check" | "alert" | "video" | "unlink" | "alignLeft" | "alignCenter" | "alignRight" | "alignJustify" | "textColor" | "outline" | "accessibility" | "keyboard" | "fullscreen" | "highlight" | "clear" | "clearFormatting" | "formatPainter" | "tidy" | "paste" | "textStyle" | "specialCharacters" | "indent" | "outdent" | "taskList" | "codeBlock" | "table" | "search" | "arrowUp" | "arrowDown" | "image" | "upload" | "source" | "file" | "folder" | "download" | "print" | "lineHeight" | "comment" | "suggest" | "close" | "listStyle";
interface DocxComment {
  readonly id?: string;
  readonly author: {
    readonly id?: string;
    readonly name: string;
  };
  readonly body: string;
  readonly created: string;
}
interface DocxThread {
  readonly id: string;
  readonly resolved?: boolean;
  readonly comments: readonly DocxComment[];
}
interface DocumentThreads {
  export(): readonly DocxThread[];
  import(threads: readonly DocxThread[]): void;
}
interface DocxImportResult {
  html: string;
  warnings: readonly {
    code: string;
    count: number;
  }[];
  threads?: readonly DocxThread[];
}
interface DocxModule {
  importDocx(file: Blob, options?: {
    upload?: FileImageUploader;
    allowBase64?: boolean;
    signal?: AbortSignal;
    fontFamilies?: readonly string[];
    comments?: boolean;
    trackedChanges?: "accept" | "keep";
  }): Promise<DocxImportResult>;
  exportDocx(editor: Editor, options?: {
    title?: string;
    signal?: AbortSignal;
    threads?: readonly DocxThread[];
  }): Promise<Blob>;
}
interface MarkdownModule {
  markdownToHtml(source: string): string;
  toMarkdown(editor: Editor): string;
}
type FileImageUploader = (file: File, context: {
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
}) => Promise<string | {
  src: string;
  width?: number;
  height?: number;
}>;
interface FileOptions {
  docx?: () => Promise<DocxModule>;
  markdown?: () => Promise<MarkdownModule>;
  html?: boolean;
  print?: boolean;
  fileName?: string;
  upload?: FileImageUploader;
  allowBase64?: boolean;
}
declare function safeFileName(name: string, extension: string, fallback: string): string;
interface SlashEntry {
  id: string;
  label: string;
  keywords: string;
  icon?: IconName | Node;
  hint?: string;
  run(): void;
}
interface UiPluginHost {
  readonly editor: Editor;
  readonly commands: CommandAccess;
  readonly messages: Messages;
  readonly locale: Locale;
  readonly root: HTMLElement;
  announce(text: string): void;
  report(error: unknown): void;
  closeFloating(): void;
}
interface UiPluginInstance {
  slash?: readonly SlashEntry[];
  bubble?: readonly HTMLButtonElement[];
  toolbar?: readonly HTMLButtonElement[];
  handleKey?(event: KeyboardEvent): boolean;
  update?(focused: boolean): void;
  tools?: Readonly<Record<string, (anchor: HTMLElement) => void>>;
  threads?: DocumentThreads;
  isOpen?(): boolean;
  destroy?(): void;
}
type UiPlugin = (host: UiPluginHost) => UiPluginInstance;
export { DocumentThreads as a, DocxThread as c, MarkdownModule as d, safeFileName as f, UiPluginInstance as i, FileImageUploader as l, UiPlugin as n, DocxComment as o, UiPluginHost as r, DocxModule as s, SlashEntry as t, FileOptions as u };
