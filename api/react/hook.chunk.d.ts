import { RefObject } from "react";
import { Editor, MountInput, MountValue, MountedUI, ValueFormat } from "viveeditor/mount";
interface MountHookOptions<F extends ValueFormat = "html"> {
  format?: F;
  value?: MountInput<F>;
  defaultValue?: MountInput<F>;
  editable?: boolean;
  label?: string;
  onChange?: (value: MountValue<F>, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  onFocus?: (editor: Editor) => void;
  onBlur?: (editor: Editor) => void;
  onError?: (error: unknown) => void;
}
interface ViveEditorHandle {
  ref: RefObject<HTMLDivElement | null>;
  editor: Editor | null;
}
export { ViveEditorHandle as n, MountHookOptions as t };
