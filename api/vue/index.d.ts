import { Editor, JSONContent, MountInput, MountOptions, MountValue, ValueFormat } from "viveeditor";
import { DefineSetupFnComponent, ShallowRef } from "vue";
export interface ViveEditorOptions<F extends ValueFormat = "html"> extends Pick<MountOptions<F>, "format" | "extensions" | "ui" | "locale" | "label" | "onError"> {
  value?: MountInput<F>;
  editable?: boolean;
  onChange?: (value: MountValue<F>, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  onFocus?: (editor: Editor) => void;
  onBlur?: (editor: Editor) => void;
}
export interface ViveEditorHandle {
  el: ShallowRef<HTMLElement | null>;
  editor: ShallowRef<Editor | null>;
}
export declare function useViveEditor<F extends ValueFormat = "html">(options: () => ViveEditorOptions<F>): ViveEditorHandle;
export interface ViveEditorProps extends Pick<ViveEditorOptions, "extensions" | "ui" | "locale" | "label" | "editable"> {
  format?: ValueFormat;
  modelValue?: string;
  json?: JSONContent | string | null;
}
export type ViveEditorEmits = {
  "update:modelValue": (html: string) => boolean;
  "update:json": (json: JSONContent | null) => boolean;
  ready: (editor: Editor) => boolean;
  focus: (editor: Editor) => boolean;
  blur: (editor: Editor) => boolean;
  error: (error: unknown) => boolean;
};
export declare const ViveEditor: DefineSetupFnComponent<ViveEditorProps, ViveEditorEmits>;
