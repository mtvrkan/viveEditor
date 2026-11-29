import type { EditorView } from 'prosemirror-view'

export function readPendingSelection(view: EditorView): void {
  ;(view as unknown as { domObserver?: { flush?(): void } }).domObserver?.flush?.()
}
