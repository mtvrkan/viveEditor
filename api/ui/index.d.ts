import { h as DocumentMessages, t as panel_kit_d_exports } from "./panel-kit.chunk.js";
import { a as Messages, i as MessageKey, n as Locale, o as resolveLocale, r as MESSAGES } from "./commands.chunk.js";
import { a as DocumentThreads, c as DocxThread, d as MarkdownModule, f as safeFileName, i as UiPluginInstance, l as FileImageUploader, n as UiPlugin, o as DocxComment, r as UiPluginHost, s as DocxModule, t as SlashEntry, u as FileOptions } from "./plugins.chunk.js";
import { Editor } from "@viveeditor/core";
type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";
interface AutosaveOptions {
  key: string;
  wait?: number;
  storage?: "local" | "session" | false;
  save?: (editor: Editor, context: {
    signal: AbortSignal;
  }) => Promise<void> | void;
  onError?: (error: unknown) => void;
}
interface AutosaveDraft {
  readonly savedAt: number;
}
interface Autosave {
  draft(): AutosaveDraft | null;
  restore(): boolean;
  discard(): void;
  clear(): void;
  status(): AutosaveStatus;
  flush(): Promise<void>;
  onChange(listener: () => void): () => void;
  destroy(): void;
}
export declare function createAutosave(editor: Editor, options: AutosaveOptions): Autosave;
type PanelKit = typeof panel_kit_d_exports;
type PanelKitLoader = () => Promise<PanelKit>;
type PanelSource = PanelKit | PanelKitLoader;
export declare function normalizeHref(value: string): string;
type ReadabilityFormula = "atesman" | "flesch";
type ReadabilityBand = 0 | 1 | 2 | 3 | 4;
interface TextMeasure {
  words: number;
  characters: number;
  sentences: number;
  syllables: number;
  averageSentence: number;
  readingMinutes: number;
  score: number | null;
  band: ReadabilityBand | null;
}
export declare const MIN_WORDS_FOR_SCORE = 10;
export declare function measureText(text: string, formula?: ReadabilityFormula): TextMeasure;
interface PrintOptions {
  title?: string;
  css?: string;
  imageTimeout?: number;
}
export declare function printableHtml(editor: Editor, options?: PrintOptions): string;
export declare function printDocument(editor: Editor, options?: PrintOptions): Promise<void>;
type UiTheme = "light" | "dark" | "auto";
type ContextMenuMode = "objects" | "always" | false;
interface UiOptions {
  locale?: string;
  messages?: Partial<Messages & DocumentMessages>;
  theme?: UiTheme;
  readability?: ReadabilityFormula | false;
  bubble?: boolean;
  slash?: boolean;
  contextMenu?: ContextMenuMode;
  source?: boolean;
  files?: FileOptions | false;
  plugins?: readonly UiPlugin[];
  panels?: PanelSource;
  exclude?: readonly string[];
  autosave?: AutosaveOptions;
  onError?: (error: unknown) => void;
}
interface EditorUI {
  readonly root: HTMLElement;
  readonly toolbar: HTMLElement;
  readonly autosave: Autosave | null;
  refresh(): void;
  destroy(): void;
}
export declare function createUI(editor: Editor, options?: UiOptions): EditorUI;
export { type Autosave, type AutosaveDraft, type AutosaveOptions, type AutosaveStatus, type ContextMenuMode, type DocumentMessages, type DocumentThreads, type DocxComment, type DocxModule, type DocxThread, type EditorUI, type FileImageUploader, type FileOptions, type Locale, MESSAGES, type MarkdownModule, type MessageKey, type Messages, type PanelKit, type PanelKitLoader, type PanelSource, type PrintOptions, type ReadabilityBand, type ReadabilityFormula, type SlashEntry, type TextMeasure, type UiOptions, type UiPlugin, type UiPluginHost, type UiPluginInstance, type UiTheme, resolveLocale, safeFileName };
