import { type Editor, type MountInput, type MountOptions, type MountValue, type ValueFormat } from 'viveeditor';
export interface ViveEditorOptions<F extends ValueFormat = 'html'> extends Pick<MountOptions<F>, 'format' | 'extensions' | 'ui' | 'locale' | 'label' | 'onError'> {
    value?: MountInput<F>;
    editable?: boolean;
    onChange?: (value: MountValue<F>, editor: Editor) => void;
    onReady?: (editor: Editor) => void;
    onFocus?: (editor: Editor) => void;
    onBlur?: (editor: Editor) => void;
}
export interface ViveEditorAction<F extends ValueFormat = 'html'> {
    update(options: ViveEditorOptions<F>): void;
    destroy(): void;
}
export declare function viveEditor<F extends ValueFormat = 'html'>(host: HTMLElement, options?: ViveEditorOptions<F>): ViveEditorAction<F>;
