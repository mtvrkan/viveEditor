import { type RefObject, useEffect, useRef, useState } from 'react'
import type {
  Editor,
  EditorCoreMount,
  MountedUI,
  MountInput,
  MountValue,
  ValueFormat,
} from 'viveeditor/mount'

export interface MountHookOptions<F extends ValueFormat = 'html'> {
  format?: F
  value?: MountInput<F>
  defaultValue?: MountInput<F>
  editable?: boolean
  label?: string
  onChange?: (value: MountValue<F>, editor: Editor) => void
  onReady?: (editor: Editor) => void
  onFocus?: (editor: Editor) => void
  onBlur?: (editor: Editor) => void
  onError?: (error: unknown) => void
}

export interface MountBase<F extends ValueFormat> {
  format?: F
  value?: MountInput<F>
  editable: boolean
  label?: string
  onChange: (value: MountValue<F>, editor: Editor) => void
  onReady: (editor: Editor) => void
  onFocus: (editor: Editor) => void
  onBlur: (editor: Editor) => void
  onError: (error: unknown) => void
}

export interface ViveEditorHandle {
  ref: RefObject<HTMLDivElement | null>
  editor: Editor | null
}

export type Mounter<F extends ValueFormat, O> = (
  host: HTMLElement,
  base: MountBase<F>,
  options: O,
) => EditorCoreMount<F, MountedUI>

export function useMount<F extends ValueFormat, O extends MountHookOptions<F>>(
  options: O,
  mounter: Mounter<F, O>,
): ViveEditorHandle {
  const ref = useRef<HTMLDivElement | null>(null)
  const mount = useRef<EditorCoreMount<F, MountedUI> | null>(null)
  const latest = useRef(options)
  latest.current = options
  const mountWith = useRef(mounter)
  const [editor, setEditor] = useState<Editor | null>(null)

  useEffect(() => {
    const host = ref.current
    if (!host) return
    const current = latest.current
    const { format, value, defaultValue, editable, label } = current
    const created = mountWith.current(
      host,
      {
        ...(format === undefined ? {} : { format }),
        ...(value === undefined && defaultValue === undefined
          ? {}
          : { value: (value === undefined ? defaultValue : value) as MountInput<F> }),
        editable: editable ?? true,
        ...(label === undefined ? {} : { label }),
        onChange: (next, target) => latest.current.onChange?.(next, target),
        onReady: (target) => {
          setEditor(target)
          latest.current.onReady?.(target)
        },
        onFocus: (target) => latest.current.onFocus?.(target),
        onBlur: (target) => latest.current.onBlur?.(target),
        onError: (error) => {
          const handler = latest.current.onError
          if (!handler) throw error
          handler(error)
        },
      },
      current,
    )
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
