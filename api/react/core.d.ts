import { n as ViveEditorHandle, t as MountHookOptions } from "./hook.chunk.js";
import { CSSProperties, ForwardRefExoticComponent, ReactNode, RefAttributes } from "react";
import { Editor, Extension, MountedUI, ValueFormat } from "viveeditor/mount";
export interface ViveEditorOptions<F extends ValueFormat = "html"> extends MountHookOptions<F> {
  extensions: readonly Extension[];
  ui?: ((editor: Editor) => MountedUI) | false;
}
export interface ViveEditorProps<F extends ValueFormat = "html"> extends ViveEditorOptions<F> {
  id?: string;
  className?: string;
  style?: CSSProperties;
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
export type { ViveEditorHandle };
