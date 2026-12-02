import type { Editor, Extension } from '@viveeditor/core'
import { createUI, type EditorUI, type UiOptions } from '@viveeditor/ui'
import {
  type EditorCoreMount,
  type MountInput,
  type MountValue,
  mountEditorCore,
  type ValueFormat,
} from './mount-core.js'
import { classicPreset } from './presets.js'

export {
  type EditorCoreMount,
  type MountCoreOptions,
  MountDestroyedError,
  type MountedUI,
  type MountInput,
  type MountValue,
  mountEditorCore,
  type ValueFormat,
} from './mount-core.js'

export interface MountOptions<F extends ValueFormat = 'html'> {
  format?: F
  value?: MountInput<F>
  extensions?: readonly Extension[]
  ui?: UiOptions | false
  locale?: string
  label?: string
  editable?: boolean
  onChange?: (value: MountValue<F>, editor: Editor) => void
  onReady?: (editor: Editor) => void
  onFocus?: (editor: Editor) => void
  onBlur?: (editor: Editor) => void
  onError?: (error: unknown) => void
}

export interface EditorMount<F extends ValueFormat = 'html'> extends EditorCoreMount<F, EditorUI> {}

export function mountEditor<F extends ValueFormat = 'html'>(
  host: HTMLElement,
  options: MountOptions<F> = {},
): EditorMount<F> {
  const { extensions, ui, locale: requested, ...rest } = options
  const locale = requested ?? (ui ? ui.locale : undefined)
  return mountEditorCore<F, EditorUI>(host, {
    ...rest,
    extensions: extensions ?? classicPreset(locale),
    ui:
      ui === false
        ? false
        : (editor) => createUI(editor, { ...(locale === undefined ? {} : { locale }), ...ui }),
  })
}
