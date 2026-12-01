import { act, cleanup, render, waitFor } from '@testing-library/react'
import { createElement, StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ViveEditor, type ViveEditorJsonProps, type ViveEditorProps } from '../src/index.js'

const editorCount = (container: HTMLElement): number =>
  container.querySelectorAll('.vive-content').length

function renderEditor(props: ViveEditorProps) {
  const onReady = vi.fn(props.onReady)
  const view = render(
    createElement(StrictMode, null, createElement(ViveEditor, { ...props, onReady })),
  )
  return { ...view, onReady }
}

afterEach(() => {
  cleanup()
})

describe('ViveEditor for React', () => {
  it('mounts one editor with the toolbar even in StrictMode', async () => {
    const { container, onReady } = renderEditor({ defaultValue: '<p>Merhaba</p>', locale: 'tr' })

    await waitFor(() => expect(onReady).toHaveBeenCalled())

    expect(editorCount(container)).toBe(1)
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull()
    expect(container.querySelector('.vive-content')?.innerHTML).toContain('Merhaba')
  })

  it('reports changes through onChange', async () => {
    const onChange = vi.fn()
    const { onReady } = renderEditor({ value: '<p>a</p>', onChange })
    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const editor = onReady.mock.calls.at(-1)?.[0]

    act(() => editor?.setContent('<p>b</p>'))

    expect(onChange).toHaveBeenLastCalledWith('<p>b</p>', editor)
  })

  it('follows a new value from the parent without echoing it back', async () => {
    const onChange = vi.fn()
    const { onReady, rerender, container } = renderEditor({ value: '<p>a</p>', onChange })
    await waitFor(() => expect(onReady).toHaveBeenCalled())

    rerender(
      createElement(
        StrictMode,
        null,
        createElement(ViveEditor, { value: '<p>yeni</p>', onChange }),
      ),
    )

    expect(container.querySelector('.vive-content')?.innerHTML).toBe('<p>yeni</p>')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes and gives JSON with format json, null for an empty document', async () => {
    const onChange = vi.fn()
    const onReady = vi.fn()
    const start = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
    }
    const view = render(
      createElement<ViveEditorJsonProps>(ViveEditor, {
        format: 'json',
        value: start,
        onChange,
        onReady,
      }),
    )
    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const editor = onReady.mock.calls.at(-1)?.[0]

    expect(view.container.querySelector('.vive-content')?.innerHTML).toBe('<p>a</p>')
    act(() => editor?.setContent('<p>b</p>'))
    expect(onChange).toHaveBeenLastCalledWith(editor?.getJSON(), editor)

    view.rerender(
      createElement<ViveEditorJsonProps>(ViveEditor, { format: 'json', value: null, onChange }),
    )
    expect(editor?.isEmpty).toBe(true)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('starts from a JSON defaultValue once in StrictMode and reports bad values to onError', async () => {
    const onReady = vi.fn()
    const onError = vi.fn()
    const start = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ilk' }] }],
    }
    const props: ViveEditorJsonProps = { format: 'json', defaultValue: start, onReady, onError }
    const view = render(
      createElement(StrictMode, null, createElement<ViveEditorJsonProps>(ViveEditor, props)),
    )
    await waitFor(() => expect(onReady).toHaveBeenCalled())

    view.rerender(
      createElement(
        StrictMode,
        null,
        createElement<ViveEditorJsonProps>(ViveEditor, {
          ...props,
          value: { type: 'doc', content: [{ type: 'table' }] },
        }),
      ),
    )

    expect(editorCount(view.container)).toBe(1)
    expect(view.container.querySelector('.vive-content')?.innerHTML).toBe('<p>ilk</p>')
    expect(onError.mock.calls.at(-1)?.[0]).toMatchObject({ code: 'INVALID_CONTENT' })
  })

  it('removes the editor when it unmounts', async () => {
    const { onReady, unmount, container } = renderEditor({})
    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const editor = onReady.mock.calls.at(-1)?.[0]

    unmount()

    expect(editor?.isDestroyed).toBe(true)
    expect(editorCount(container)).toBe(0)
  })
})
