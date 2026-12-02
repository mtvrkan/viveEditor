import { act, cleanup, render, waitFor } from '@testing-library/react'
import { createElement, StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { basicExtensions, createUI, listExtensions, SCHEMA_VERSION } from 'viveeditor'
import { ViveEditor, type ViveEditorJsonProps, type ViveEditorProps } from '../src/core.js'

const extensions = [...basicExtensions, ...listExtensions]

const editorCount = (container: HTMLElement): number =>
  container.querySelectorAll('.vive-content').length

function renderEditor(props: Omit<ViveEditorProps, 'extensions'>) {
  const onReady = vi.fn(props.onReady)
  const view = render(
    createElement(StrictMode, null, createElement(ViveEditor, { ...props, extensions, onReady })),
  )
  return { ...view, onReady }
}

afterEach(() => {
  cleanup()
})

describe('ViveEditor from @viveeditor/react/core', () => {
  it('mounts one editor with only the given extensions and no toolbar in StrictMode', async () => {
    const { container, onReady } = renderEditor({ defaultValue: '<ul><li><p>a</p></li></ul>' })

    await waitFor(() => expect(onReady).toHaveBeenCalled())

    const editor = onReady.mock.calls.at(-1)?.[0]
    expect(editorCount(container)).toBe(1)
    expect(container.querySelector('[role="toolbar"]')).toBeNull()
    expect(editor?.schema.nodes.table).toBeUndefined()
    expect(container.querySelector('.vive-content')?.innerHTML).toBe('<ul><li><p>a</p></li></ul>')
  })

  it('adds the toolbar through the ui factory', async () => {
    const { container, onReady } = renderEditor({ ui: (editor) => createUI(editor) })

    await waitFor(() => expect(onReady).toHaveBeenCalled())

    expect(container.querySelector('[role="toolbar"]')).not.toBeNull()
  })

  it('takes and gives JSON and follows a new value without echoing it', async () => {
    const onChange = vi.fn()
    const onReady = vi.fn()
    const paragraph = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })
    const props: ViveEditorJsonProps = {
      format: 'json',
      extensions,
      value: paragraph('a'),
      onChange,
      onReady,
    }
    const view = render(createElement<ViveEditorJsonProps>(ViveEditor, props))
    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const editor = onReady.mock.calls.at(-1)?.[0]

    act(() => editor?.setContent('<p>b</p>'))
    view.rerender(
      createElement<ViveEditorJsonProps>(ViveEditor, { ...props, value: paragraph('c') }),
    )

    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenLastCalledWith(
      { ...paragraph('b'), schemaVersion: SCHEMA_VERSION },
      editor,
    )
    expect(view.container.querySelector('.vive-content')?.innerHTML).toBe('<p>c</p>')
  })

  it('removes the editor and the toolbar when it unmounts', async () => {
    const { onReady, unmount, container } = renderEditor({ ui: (editor) => createUI(editor) })
    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const editor = onReady.mock.calls.at(-1)?.[0]

    unmount()

    expect(editor?.isDestroyed).toBe(true)
    expect(editorCount(container)).toBe(0)
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
  })
})
