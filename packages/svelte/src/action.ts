import {
  type Editor,
  type EditorMount,
  type MountInput,
  type MountOptions,
  type MountValue,
  mountEditor,
  type ValueFormat,
} from 'viveeditor'

export interface ViveEditorOptions<F extends ValueFormat = 'html'>
  extends Pick<MountOptions<F>, 'format' | 'extensions' | 'ui' | 'locale' | 'label' | 'onError'> {
  value?: MountInput<F>
  editable?: boolean
  onChange?: (value: MountValue<F>, editor: Editor) => void
  onReady?: (editor: Editor) => void
  onFocus?: (editor: Editor) => void
  onBlur?: (editor: Editor) => void
}

export interface ViveEditorAction<F extends ValueFormat = 'html'> {
  update(options: ViveEditorOptions<F>): void
  destroy(): void
}

export function viveEditor<F extends ValueFormat = 'html'>(
  host: HTMLElement,
  options: ViveEditorOptions<F> = {},
): ViveEditorAction<F> {
  let latest = options
  const { format, value, editable, extensions, ui, locale, label } = options
  const mount: EditorMount<F> = mountEditor<F>(host, {
    ...(format === undefined ? {} : { format }),
    ...(value === undefined ? {} : { value }),
    editable: editable ?? true,
    ...(extensions === undefined ? {} : { extensions }),
    ...(ui === undefined ? {} : { ui }),
    ...(locale === undefined ? {} : { locale }),
    ...(label === undefined ? {} : { label }),
    onChange: (next, current) => latest.onChange?.(next, current),
    onReady: (current) => latest.onReady?.(current),
    onFocus: (current) => latest.onFocus?.(current),
    onBlur: (current) => latest.onBlur?.(current),
    onError: (error) => {
      const handler = latest.onError
      if (!handler) throw error
      handler(error)
    },
  })
  return {
    update(next) {
      latest = next
      if (next.value !== undefined) mount.setValue(next.value)
      mount.setEditable(next.editable ?? true)
    },
    destroy() {
      mount.destroy()
    },
  }
}
