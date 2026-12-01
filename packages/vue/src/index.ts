import {
  type Editor,
  type EditorMount,
  type JSONContent,
  type MountInput,
  type MountOptions,
  type MountValue,
  mountEditor,
  type ValueFormat,
} from 'viveeditor'
import {
  type DefineSetupFnComponent,
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  type PropType,
  type ShallowRef,
  shallowRef,
  watch,
} from 'vue'

export interface ViveEditorOptions<F extends ValueFormat = 'html'>
  extends Pick<MountOptions<F>, 'format' | 'extensions' | 'ui' | 'locale' | 'label' | 'onError'> {
  value?: MountInput<F>
  editable?: boolean
  onChange?: (value: MountValue<F>, editor: Editor) => void
  onReady?: (editor: Editor) => void
  onFocus?: (editor: Editor) => void
  onBlur?: (editor: Editor) => void
}

export interface ViveEditorHandle {
  el: ShallowRef<HTMLElement | null>
  editor: ShallowRef<Editor | null>
}

export function useViveEditor<F extends ValueFormat = 'html'>(
  options: () => ViveEditorOptions<F>,
): ViveEditorHandle {
  const el = shallowRef<HTMLElement | null>(null)
  const editor = shallowRef<Editor | null>(null)
  let mount: EditorMount<F> | null = null

  onMounted(() => {
    const host = el.value
    if (!host) return
    const { format, value, editable, extensions, ui, locale, label } = options()
    mount = mountEditor<F>(host, {
      ...(format === undefined ? {} : { format }),
      ...(value === undefined ? {} : { value }),
      editable: editable ?? true,
      ...(extensions === undefined ? {} : { extensions }),
      ...(ui === undefined ? {} : { ui }),
      ...(locale === undefined ? {} : { locale }),
      ...(label === undefined ? {} : { label }),
      onChange: (next, current) => options().onChange?.(next, current),
      onReady: (current) => {
        editor.value = current
        options().onReady?.(current)
      },
      onFocus: (current) => options().onFocus?.(current),
      onBlur: (current) => options().onBlur?.(current),
      onError: (error) => {
        const handler = options().onError
        if (!handler) throw error
        handler(error)
      },
    })
  })

  onBeforeUnmount(() => {
    mount?.destroy()
    mount = null
    editor.value = null
  })

  watch(
    () => options().value,
    (value) => {
      if (value !== undefined) mount?.setValue(value)
    },
  )

  watch(
    () => options().editable ?? true,
    (editable) => mount?.setEditable(editable),
  )

  return { el, editor }
}

export interface ViveEditorProps
  extends Pick<ViveEditorOptions, 'extensions' | 'ui' | 'locale' | 'label' | 'editable'> {
  format?: ValueFormat
  modelValue?: string
  json?: JSONContent | string | null
}

export type ViveEditorEmits = {
  'update:modelValue': (html: string) => boolean
  'update:json': (json: JSONContent | null) => boolean
  ready: (editor: Editor) => boolean
  focus: (editor: Editor) => boolean
  blur: (editor: Editor) => boolean
  error: (error: unknown) => boolean
}

const isEditor = (editor: Editor): boolean => editor !== null
const emits: ViveEditorEmits = {
  'update:modelValue': (html) => typeof html === 'string',
  'update:json': (json) => json === null || typeof json === 'object',
  ready: isEditor,
  focus: isEditor,
  blur: isEditor,
  error: () => true,
}

export const ViveEditor: DefineSetupFnComponent<ViveEditorProps, ViveEditorEmits> = defineComponent(
  (props: ViveEditorProps, { emit, expose }) => {
    const json = props.format === 'json'
    const instance = getCurrentInstance()
    const listening = (): boolean => Boolean(instance?.vnode.props?.onError)
    const { el, editor } = useViveEditor<ValueFormat>(() => ({
      ...(json ? { format: 'json' as const } : {}),
      ...(json
        ? props.json === undefined
          ? {}
          : { value: props.json }
        : props.modelValue === undefined
          ? {}
          : { value: props.modelValue }),
      ...(props.editable === undefined ? {} : { editable: props.editable }),
      ...(props.extensions === undefined ? {} : { extensions: props.extensions }),
      ...(props.ui === undefined ? {} : { ui: props.ui }),
      ...(props.locale === undefined ? {} : { locale: props.locale }),
      ...(props.label === undefined ? {} : { label: props.label }),
      onChange: (value) => {
        if (json) emit('update:json', value as JSONContent | null)
        else emit('update:modelValue', value as string)
      },
      onReady: (current) => emit('ready', current),
      onFocus: (current) => emit('focus', current),
      onBlur: (current) => emit('blur', current),
      ...(listening() ? { onError: (error: unknown) => emit('error', error) } : {}),
    }))
    expose({ editor })
    return () => h('div', { ref: el })
  },
  {
    name: 'ViveEditor',
    props: {
      format: String as PropType<ValueFormat>,
      modelValue: String,
      json: { type: [Object, String] as PropType<JSONContent | string | null>, default: undefined },
      extensions: Array,
      ui: null,
      locale: String,
      label: String,
      editable: { type: Boolean, default: undefined },
    },
    emits,
  },
)
