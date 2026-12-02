import { Editor, Editor as Editor$1, Extension, Extension as Extension$1, JSONContent, JSONContent as JSONContent$1, ViveEditorError } from "@viveeditor/core";
type ValueFormat = "html" | "json";
type MountValue<F extends ValueFormat = "html"> = F extends "json" ? JSONContent | null : string;
type MountInput<F extends ValueFormat = "html"> = F extends "json" ? JSONContent | string | null : string;
interface MountedUI {
  destroy(): void;
}
interface MountCoreOptions<F extends ValueFormat = "html", U extends MountedUI = MountedUI> {
  extensions: readonly Extension[];
  ui?: ((editor: Editor) => U) | false;
  format?: F;
  value?: MountInput<F>;
  label?: string;
  editable?: boolean;
  onChange?: (value: MountValue<F>, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  onFocus?: (editor: Editor) => void;
  onBlur?: (editor: Editor) => void;
  onError?: (error: unknown) => void;
}
interface EditorCoreMount<F extends ValueFormat = "html", U extends MountedUI = MountedUI> {
  readonly ready: Promise<Editor>;
  readonly editor: Editor | null;
  readonly ui: U | null;
  getValue(): MountInput<F>;
  setValue(value: MountInput<F>): void;
  setEditable(editable: boolean): void;
  destroy(): void;
}
declare class MountDestroyedError extends ViveEditorError {
  constructor();
}
declare function mountEditorCore<F extends ValueFormat = "html", U extends MountedUI = MountedUI>(host: HTMLElement, options: MountCoreOptions<F, U>): EditorCoreMount<F, U>;
export { MountCoreOptions as a, MountValue as c, mountEditorCore as d, JSONContent$1 as i, MountedUI as l, EditorCoreMount as n, MountDestroyedError as o, Extension$1 as r, MountInput as s, Editor$1 as t, ValueFormat as u };
