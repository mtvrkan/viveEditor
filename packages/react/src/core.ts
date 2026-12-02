import {
  type CSSProperties,
  createElement,
  type ForwardRefExoticComponent,
  forwardRef,
  type ReactNode,
  type RefAttributes,
  useImperativeHandle,
} from 'react'
import {
  type Editor,
  type Extension,
  type MountedUI,
  mountEditorCore,
  type ValueFormat,
} from 'viveeditor/mount'
import { type MountHookOptions, useMount, type ViveEditorHandle } from './hook.js'

export interface ViveEditorOptions<F extends ValueFormat = 'html'> extends MountHookOptions<F> {
  extensions: readonly Extension[]
  ui?: ((editor: Editor) => MountedUI) | false
}

export interface ViveEditorProps<F extends ValueFormat = 'html'> extends ViveEditorOptions<F> {
  id?: string
  className?: string
  style?: CSSProperties
}

export type { ViveEditorHandle } from './hook.js'

export function useViveEditor<F extends ValueFormat = 'html'>(
  options: ViveEditorOptions<F>,
): ViveEditorHandle {
  return useMount<F, ViveEditorOptions<F>>(options, (host, base, { extensions, ui }) =>
    mountEditorCore<F>(host, { ...base, extensions, ...(ui === undefined ? {} : { ui }) }),
  )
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
