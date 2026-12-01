import {
  Editor,
  type Extension,
  type JSONContent,
  repairContent,
  ViveEditorError,
} from '@viveeditor/core'
import { createUI, type EditorUI, type UiOptions } from '@viveeditor/ui'
import { classicPreset } from './presets.js'

export type ValueFormat = 'html' | 'json'

export type MountValue<F extends ValueFormat = 'html'> = F extends 'json'
  ? JSONContent | null
  : string

export type MountInput<F extends ValueFormat = 'html'> = F extends 'json'
  ? JSONContent | string | null
  : string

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

export interface EditorMount<F extends ValueFormat = 'html'> {
  readonly ready: Promise<Editor>
  readonly editor: Editor | null
  readonly ui: EditorUI | null
  getValue(): MountInput<F>
  setValue(value: MountInput<F>): void
  setEditable(editable: boolean): void
  destroy(): void
}

export class MountDestroyedError extends ViveEditorError {
  constructor() {
    super('DESTROYED', 'The editor was destroyed before it was ready.')
    this.name = 'MountDestroyedError'
  }
}

const htmlOf = (editor: Editor): string => (editor.isEmpty ? '' : editor.getHTML())

const jsonOf = (editor: Editor): JSONContent | null => (editor.isEmpty ? null : editor.getJSON())

const canonical = (editor: Editor, content: JSONContent): string | null => {
  try {
    return JSON.stringify(
      editor.schema.nodeFromJSON(repairContent(editor.schema, content)).toJSON(),
    )
  } catch {
    return null
  }
}

const textOf = (value: unknown): string | null => {
  try {
    return JSON.stringify(value)
  } catch {
    return null
  }
}

const raise = (error: unknown): void => {
  queueMicrotask(() => {
    throw error
  })
}

export function mountEditor<F extends ValueFormat = 'html'>(
  host: HTMLElement,
  options: MountOptions<F> = {},
): EditorMount<F> {
  const json = options.format === 'json'
  const currentValue = (editor: Editor): MountValue<F> =>
    (json ? jsonOf(editor) : htmlOf(editor)) as MountValue<F>
  const empty = (json ? null : '') as MountInput<F>
  const container = host.ownerDocument.createElement('div')
  container.className = 'vive-editor'
  host.append(container)
  const locale = options.locale ?? (options.ui ? options.ui.locale : undefined)
  const initial = options.value ?? empty
  let value = initial
  let editable = options.editable ?? true
  let editor: Editor | null = null
  let ui: EditorUI | null = null
  let destroyed = false
  let applying = false
  let shown: MountInput<F> | MountValue<F> = initial
  let shownText: string | null = null
  const unsubscribers: Array<() => void> = []
  const shared =
    options.extensions?.some((extension) => extension.name === 'collaboration') ?? false

  const report = (error: unknown): void => {
    try {
      if (!options.onError) throw error
      options.onError(error)
    } catch (unhandled) {
      raise(unhandled)
    }
  }

  const matches = (target: Editor, next: MountInput<F>): boolean => {
    if (next === null) return target.isEmpty
    if (typeof next !== 'string') {
      const wanted = canonical(target, next)
      return wanted !== null && wanted === canonical(target, target.getJSON())
    }
    return next === htmlOf(target)
  }

  const show = (next: MountInput<F> | MountValue<F>): void => {
    shown = next
    shownText = null
  }

  const sameAsShown = (next: MountInput<F>): boolean => {
    if (typeof next !== 'object' || next === null) return false
    if (typeof shown !== 'object' || shown === null) return false
    shownText ??= textOf(shown)
    return shownText !== null && textOf(next) === shownText
  }

  const apply = (target: Editor, next: MountInput<F>): void => {
    if (shared || next === shown) return
    if (sameAsShown(next)) {
      shown = next
      return
    }
    if (!matches(target, next)) {
      applying = true
      try {
        target.setContent(next ?? '')
      } catch (error) {
        report(error)
        return
      } finally {
        applying = false
      }
    }
    show(next)
  }

  const ready = Editor.create(container, {
    extensions: options.extensions ?? classicPreset(locale),
    content: initial ?? '',
    editable,
    ...(options.label === undefined ? {} : { label: options.label }),
  }).then(
    (created) => {
      if (destroyed) {
        created.destroy()
        throw new MountDestroyedError()
      }
      editor = created
      if (value !== initial) apply(created, value)
      if (created.isEditable !== editable) created.setEditable(editable)
      unsubscribers.push(
        created.on('change', () => {
          if (applying) return
          const next = currentValue(created)
          show(next)
          options.onChange?.(next, created)
        }),
        created.on('focus', () => options.onFocus?.(created)),
        created.on('blur', () => options.onBlur?.(created)),
      )
      if (options.ui !== false) {
        ui = createUI(created, { ...(locale === undefined ? {} : { locale }), ...options.ui })
      }
      options.onReady?.(created)
      return created
    },
    (error: unknown) => {
      container.remove()
      if (!destroyed) report(error)
      throw error
    },
  )
  ready.catch(() => undefined)

  return {
    ready,
    get editor() {
      return editor
    },
    get ui() {
      return ui
    },
    getValue: () => (editor ? currentValue(editor) : value),
    setValue: (next) => {
      value = next
      if (editor && !destroyed) apply(editor, next)
    },
    setEditable: (next) => {
      editable = next
      if (editor && !destroyed) editor.setEditable(next)
    },
    destroy: () => {
      if (destroyed) return
      destroyed = true
      for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
      ui?.destroy()
      editor?.destroy()
      container.remove()
    },
  }
}
