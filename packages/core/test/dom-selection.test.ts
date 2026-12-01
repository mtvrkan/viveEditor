import { EditorState } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSchema, readPendingSelection } from '../src/index.js'

let views: EditorView[] = []

function mountView(): EditorView {
  const element = document.createElement('div')
  document.body.append(element)
  const view = new EditorView(element, { state: EditorState.create({ schema: createSchema([]) }) })
  views.push(view)
  return view
}

type Observed = { domObserver?: { flush?(): void } }

afterEach(() => {
  for (const view of views) view.destroy()
  views = []
  document.body.innerHTML = ''
})

describe('readPendingSelection', () => {
  it('finds the flush method prosemirror-view keeps on its DOM observer', () => {
    const view = mountView() as unknown as Observed

    const flush = view.domObserver?.flush

    expect(typeof flush).toBe('function')
  })

  it('asks the DOM observer to read pending changes', () => {
    const view = mountView()
    const flush = vi.spyOn((view as unknown as Required<Observed>).domObserver, 'flush' as never)

    readPendingSelection(view)

    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('does nothing when a view has no DOM observer', () => {
    const view = { domObserver: undefined } as unknown as EditorView

    expect(() => readPendingSelection(view)).not.toThrow()
  })
})
