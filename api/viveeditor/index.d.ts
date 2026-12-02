import { a as MountCoreOptions, c as MountValue, d as mountEditorCore, l as MountedUI, n as EditorCoreMount, o as MountDestroyedError, s as MountInput, u as ValueFormat } from "./mount-core.chunk.js";
import { Editor, EditorOptions, Extension } from "@viveeditor/core";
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
interface EditorMount<F extends ValueFormat = "html"> extends EditorCoreMount<F, EditorUI> {}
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
export { type ClassicPresetOptions, type ClassicSuggestions, type ClassicUpload, type EditorCoreMount, type EditorMount, type MountCoreOptions, MountDestroyedError, type MountInput, type MountOptions, type MountValue, type MountedUI, type TextareaEditor, type TextareaEditorOptions, type ValueFormat, mountEditorCore };
