import { Editor, EditorOptions, Extension, JSONContent, ViveEditorError } from "@viveeditor/core";
import { ImageUploader } from "@viveeditor/ext-image";
import { EditorUI, UiOptions } from "@viveeditor/ui";
import { ChangeAuthor } from "@viveeditor/ext-track-changes";
import { MarkdownConverter } from "@viveeditor/markdown/paste";
export * from "@viveeditor/core";
export * from "@viveeditor/ext-basic";
export * from "@viveeditor/ext-code-block";
export * from "@viveeditor/ext-embed";
export * from "@viveeditor/ext-format";
export * from "@viveeditor/ext-image";
export * from "@viveeditor/ext-list";
export * from "@viveeditor/ext-office-paste";
export * from "@viveeditor/ext-search";
export * from "@viveeditor/ext-table";
export * from "@viveeditor/ext-task-list";
export * from "@viveeditor/ui";
type ValueFormat = "html" | "json";
type MountValue<F extends ValueFormat = "html"> = F extends "json" ? JSONContent | null : string;
type MountInput<F extends ValueFormat = "html"> = F extends "json" ? JSONContent | string | null : string;
interface MountOptions<F extends ValueFormat = "html"> {
  format?: F;
  value?: MountInput<F>;
  extensions?: readonly Extension[];
  ui?: UiOptions | false;
  locale?: string;
  label?: string;
  editable?: boolean;
  onChange?: (value: MountValue<F>, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  onFocus?: (editor: Editor) => void;
  onBlur?: (editor: Editor) => void;
  onError?: (error: unknown) => void;
}
interface EditorMount<F extends ValueFormat = "html"> {
  readonly ready: Promise<Editor>;
  readonly editor: Editor | null;
  readonly ui: EditorUI | null;
  getValue(): MountInput<F>;
  setValue(value: MountInput<F>): void;
  setEditable(editable: boolean): void;
  destroy(): void;
}
export declare class MountDestroyedError extends ViveEditorError {
  constructor();
}
export declare function mountEditor<F extends ValueFormat = "html">(host: HTMLElement, options?: MountOptions<F>): EditorMount<F>;
interface ClassicSuggestions {
  user: ChangeAuthor | null;
  suggesting?: boolean;
  locked?: boolean;
}
interface ClassicUpload {
  upload: ImageUploader;
  mimeTypes?: readonly string[];
}
interface ClassicPresetOptions {
  markdown?: () => Promise<MarkdownConverter>;
  suggestions?: ClassicSuggestions;
  upload?: ClassicUpload;
}
export declare function classicPreset(locale?: string, options?: ClassicPresetOptions): readonly Extension[];
export declare const classicExtensions: readonly Extension[];
interface TextareaEditorOptions extends Omit<EditorOptions, "content"> {
  ui?: UiOptions | false;
}
interface TextareaEditor {
  readonly editor: Editor;
  readonly ui: EditorUI | null;
  readonly textarea: HTMLTextAreaElement;
  readonly container: HTMLElement;
  sync(): void;
  destroy(): void;
}
export declare function upgradeTextarea(textarea: HTMLTextAreaElement, options?: TextareaEditorOptions): Promise<TextareaEditor>;
export declare function upgradeAll(root?: ParentNode, options?: TextareaEditorOptions): Promise<TextareaEditor[]>;
export type { ClassicPresetOptions, ClassicSuggestions, ClassicUpload, EditorMount, MountInput, MountOptions, MountValue, TextareaEditor, TextareaEditorOptions, ValueFormat };
