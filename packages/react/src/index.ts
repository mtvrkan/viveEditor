import {
  type CSSProperties,
  createElement,
  type ForwardRefExoticComponent,
  forwardRef,
  type ReactNode,
  type RefAttributes,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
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
  defaultValue?: MountInput<F>
  editable?: boolean
  onChange?: (value: MountValue<F>, editor: Editor) => void
  onReady?: (editor: Editor) => void
  onFocus?: (editor: Editor) => void
  onBlur?: (editor: Editor) => void
}

export interface ViveEditorProps<F extends ValueFormat = 'html'> extends ViveEditorOptions<F> {
  id?: string
  className?: string
  style?: CSSProperties
}

export interface ViveEditorHandle {
  ref: RefObject<HTMLDivElement | null>
  editor: Editor | null
}

export function useViveEditor<F extends ValueFormat = 'html'>(
  options: ViveEditorOptions<F>,
): ViveEditorHandle {
  const ref = useRef<HTMLDivElement | null>(null)
  const mount = useRef<EditorMount<F> | null>(null)
  const latest = useRef(options)
  latest.current = options
  const [editor, setEditor] = useState<Editor | null>(null)

  useEffect(() => {
    const host = ref.current
    if (!host) return
    const { format, value, defaultValue, editable, extensions, ui, locale, label } = latest.current
    const created = mountEditor<F>(host, {
      ...(format === undefined ? {} : { format }),
      ...(value === undefined && defaultValue === undefined
        ? {}
        : { value: (value === undefined ? defaultValue : value) as MountInput<F> }),
      editable: editable ?? true,
      ...(extensions === undefined ? {} : { extensions }),
      ...(ui === undefined ? {} : { ui }),
      ...(locale === undefined ? {} : { locale }),
      ...(label === undefined ? {} : { label }),
      onChange: (next, current) => latest.current.onChange?.(next, current),
      onReady: (current) => {
        setEditor(current)
        latest.current.onReady?.(current)
      },
      onFocus: (current) => latest.current.onFocus?.(current),
      onBlur: (current) => latest.current.onBlur?.(current),
      onError: (error) => {
        const handler = latest.current.onError
        if (!handler) throw error
        handler(error)
      },
    })
    mount.current = created
    return () => {
      created.destroy()
      mount.current = null
      setEditor(null)
    }
  }, [])

  useEffect(() => {
    if (options.value !== undefined) mount.current?.setValue(options.value)
  }, [options.value])

  useEffect(() => {
    mount.current?.setEditable(options.editable ?? true)
  }, [options.editable])

  return { ref, editor }
}

export interface ViveEditorJsonProps extends ViveEditorProps<'json'> {
  format: 'json'
}

export interface ViveEditorComponent
  extends ForwardRefExoticComponent<ViveEditorProps & RefAttributes<Editor | null>> {
  (props: ViveEditorJsonProps & RefAttributes<Editor | null>): ReactNode
  (props: ViveEditorProps & RefAttributes<Editor | null>): ReactNode
}

export const ViveEditor: ViveEditorComponent = forwardRef<
  Editor | null,
  ViveEditorProps<ValueFormat>
>(function ViveEditor(props, forwarded) {
  const { id, className, style, ...options } = props
  const { ref, editor } = useViveEditor(options)
  useImperativeHandle<Editor | null, Editor | null>(forwarded, () => editor, [editor])
  return createElement('div', { ref, id, className, style })
}) as ViveEditorComponent
