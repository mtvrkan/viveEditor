import { type Editor, SCHEMA_VERSION } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MountDestroyedError, mountEditorCore } from '../src/mount-core.js'

const extensions = [...basicExtensions, ...listExtensions]
let mounts: Array<{ destroy(): void }> = []

function host(): HTMLElement {
  const element = document.createElement('div')
  document.body.append(element)
  return element
}

afterEach(() => {
  for (const result of mounts) result.destroy()
  mounts = []
  document.body.innerHTML = ''
})

describe('mountEditorCore', () => {
  it('mounts only the given extensions and no toolbar', async () => {
    const result = mountEditorCore(host(), {
      extensions,
      value: '<ul><li><p><strong>a</strong></p></li></ul>',
    })
    mounts.push(result)

    const editor = await result.ready

    expect(editor.getHTML()).toBe('<ul><li><p><strong>a</strong></p></li></ul>')
    expect(editor.schema.nodes.table).toBeUndefined()
    expect(result.ui).toBeNull()
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
  })

  it('builds the interface from the factory before onReady and destroys it with the mount', async () => {
    const order: string[] = []
    const destroyUi = vi.fn()
    const factory = vi.fn((_editor: Editor) => {
      order.push('ui')
      return { destroy: destroyUi }
    })
    const result = mountEditorCore(host(), {
      extensions,
      ui: factory,
      onReady: () => order.push('ready'),
    })

    const editor = await result.ready

    expect(factory).toHaveBeenCalledWith(editor)
    expect(order).toEqual(['ui', 'ready'])
    result.destroy()
    expect(destroyUi).toHaveBeenCalledOnce()
    expect(editor.isDestroyed).toBe(true)
  })

  it('takes and gives JSON with format json', async () => {
    const onChange = vi.fn()
    const result = mountEditorCore(host(), {
      extensions,
      format: 'json',
      value: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
      },
      onChange,
    })
    mounts.push(result)
    const editor = await result.ready

    editor.setContent('<p>b</p>')

    const expected = {
      type: 'doc',
      schemaVersion: SCHEMA_VERSION,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }],
    }
    expect(onChange).toHaveBeenLastCalledWith(expected, editor)
    expect(result.getValue()).toEqual(expected)
  })

  it('never builds the interface when destroyed before the editor is ready', async () => {
    const factory = vi.fn(() => ({ destroy: () => undefined }))
    const onReady = vi.fn()
    const result = mountEditorCore(host(), { extensions, ui: factory, onReady })

    result.destroy()

    await expect(result.ready).rejects.toBeInstanceOf(MountDestroyedError)
    expect(factory).not.toHaveBeenCalled()
    expect(onReady).not.toHaveBeenCalled()
    expect(document.querySelector('.vive-editor')).toBeNull()
  })
})
