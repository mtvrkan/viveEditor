import { CSSProperties, ForwardRefExoticComponent, ReactNode, RefAttributes, RefObject } from "react";
import { Editor, MountInput, MountOptions, MountValue, ValueFormat } from "viveeditor";
export interface ViveEditorOptions<F extends ValueFormat = "html"> extends Pick<MountOptions<F>, "format" | "extensions" | "ui" | "locale" | "label" | "onError"> {
  value?: MountInput<F>;
  defaultValue?: MountInput<F>;
  editable?: boolean;
  onChange?: (value: MountValue<F>, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  onFocus?: (editor: Editor) => void;
  onBlur?: (editor: Editor) => void;
}
export interface ViveEditorProps<F extends ValueFormat = "html"> extends ViveEditorOptions<F> {
  id?: string;
  className?: string;
  style?: CSSProperties;
}
export interface ViveEditorHandle {
  ref: RefObject<HTMLDivElement | null>;
  editor: Editor | null;
}
export declare function useViveEditor<F extends ValueFormat = "html">(options: ViveEditorOptions<F>): ViveEditorHandle;
export interface ViveEditorJsonProps extends ViveEditorProps<"json"> {
  format: "json";
}
export interface ViveEditorComponent extends ForwardRefExoticComponent<ViveEditorProps & RefAttributes<Editor | null>> {
  (props: ViveEditorJsonProps & RefAttributes<Editor | null>): ReactNode;
  (props: ViveEditorProps & RefAttributes<Editor | null>): ReactNode;
}
export declare const ViveEditor: ViveEditorComponent;
