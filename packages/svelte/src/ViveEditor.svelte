<script lang="ts">
import type { Editor, JSONContent, MountValue, ValueFormat } from 'viveeditor'
import { type ViveEditorOptions, viveEditor } from './action.js'

interface Props
  extends Pick<ViveEditorOptions, 'extensions' | 'ui' | 'locale' | 'label' | 'editable'> {
  format?: ValueFormat
  value?: string
  json?: JSONContent | string | null
  editor?: Editor | null
  id?: string
  class?: string
  onchange?: (html: string, editor: Editor) => void
  onjsonchange?: (json: JSONContent | null, editor: Editor) => void
  onready?: (editor: Editor) => void
  onfocus?: (editor: Editor) => void
  onblur?: (editor: Editor) => void
  onerror?: (error: unknown) => void
}

let {
  value = $bindable(''),
  json = $bindable(null),
  format,
  editor = $bindable(null),
  id,
  class: className,
  onchange,
  onjsonchange,
  onready,
  onfocus,
  onblur,
  onerror,
  ...options
}: Props = $props()

const actionOptions = (): ViveEditorOptions<ValueFormat> => ({
  ...options,
  ...(format === 'json' ? { format, value: json } : { value }),
  onChange: (next: MountValue<ValueFormat>, current: Editor) => {
    if (format === 'json') {
      const changed = next as JSONContent | null
      json = changed
      onjsonchange?.(changed, current)
    } else {
      value = next as string
      onchange?.(value, current)
    }
  },
  onReady: (current: Editor) => {
    editor = current
    onready?.(current)
  },
  onFocus: (current: Editor) => onfocus?.(current),
  onBlur: (current: Editor) => onblur?.(current),
  onError: (error: unknown) => {
    if (!onerror) throw error
    onerror(error)
  },
})
</script>

<div
  {id}
  class={className}
  use:viveEditor={actionOptions()}
></div>
