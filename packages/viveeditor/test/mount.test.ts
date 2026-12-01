import { defineExtension, type JSONContent, SCHEMA_VERSION } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  type EditorMount,
  MountDestroyedError,
  type MountOptions,
  mountEditor,
  ViveEditorError,
} from '../src/index.js'

let mounts: Array<{ destroy(): void }> = []

function host(): HTMLElement {
  const element = document.createElement('div')
  document.body.append(element)
  return element
}

function mount(options: MountOptions = {}): EditorMount {
  const result = mountEditor(host(), options)
  mounts.push(result)
  return result
}

function mountJson(options: Omit<MountOptions<'json'>, 'format'> = {}): EditorMount<'json'> {
  const result = mountEditor(host(), { ...options, format: 'json' })
  mounts.push(result)
  return result
}

const paragraphs = (...texts: string[]): JSONContent => ({
  type: 'doc',
  schemaVersion: SCHEMA_VERSION,
  content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})

afterEach(() => {
  for (const result of mounts) result.destroy()
  mounts = []
  document.body.innerHTML = ''
})

describe('mountEditor', () => {
  it('creates the editor with the classic preset and the toolbar', async () => {
    const onReady = vi.fn()
    const result = mount({ value: '<p><b>kalın</b></p>', locale: 'tr', onReady })

    const editor = await result.ready

    expect(result.getValue()).toBe('<p><strong>kalın</strong></p>')
    expect(onReady).toHaveBeenCalledWith(editor)
    expect(document.querySelector('[role="toolbar"][aria-label="Biçimlendirme"]')).not.toBeNull()
    expect(editor.schema.nodes.table).toBeDefined()
  })

  it('reports changes as HTML and an empty document as an empty string', async () => {
    const onChange = vi.fn()
    const result = mount({ value: '<p>a</p>', onChange })
    const editor = await result.ready

    editor.setContent('<p>b</p>')
    editor.setContent('')

    expect(onChange.mock.calls.map(([html]) => html)).toEqual(['<p>b</p>', ''])
  })

  it('does not echo values it is given and skips values it already shows', async () => {
    const onChange = vi.fn()
    const result = mount({ value: '<p>a</p>', onChange })
    const editor = await result.ready
    const setContent = vi.spyOn(editor, 'setContent')

    result.setValue('<p>b</p>')
    result.setValue('<p>b</p>')
    result.setValue('<b>c</b>')
    result.setValue('<b>c</b>')

    expect(result.getValue()).toBe('<p><strong>c</strong></p>')
    expect(setContent).toHaveBeenCalledTimes(2)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('never replaces a shared document from the value it is given', async () => {
    const shared = defineExtension({ name: 'collaboration', defaultOptions: {} })
    const result = mount({ value: '<p>a</p>', extensions: [...basicExtensions, shared] })
    const editor = await result.ready
    const setContent = vi.spyOn(editor, 'setContent')

    result.setValue('<p>older</p>')

    expect(setContent).not.toHaveBeenCalled()
    expect(result.getValue()).toBe('<p>a</p>')
  })

  it('keeps a value and editable state set before the editor is ready', async () => {
    const result = mount({ value: '<p>a</p>' })

    result.setValue('<p>sonra</p>')
    result.setEditable(false)
    const editor = await result.ready

    expect(result.getValue()).toBe('<p>sonra</p>')
    expect(editor.isEditable).toBe(false)
  })

  it('destroys an editor that becomes ready after the mount was destroyed', async () => {
    const onReady = vi.fn()
    const target = host()
    const result = mountEditor(target, { onReady })

    result.destroy()
    const error = await result.ready.catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(MountDestroyedError)
    expect(onReady).not.toHaveBeenCalled()
    expect(target.innerHTML).toBe('')
  })

  it('reports an early destroy with the shared DESTROYED error code', async () => {
    const result = mountEditor(host())

    result.destroy()
    const error = await result.ready.catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(ViveEditorError)
    expect((error as ViveEditorError).code).toBe('DESTROYED')
    expect((error as Error).name).toBe('MountDestroyedError')
  })

  it('uses the given extensions without a toolbar when ui is false', async () => {
    const result = mount({ extensions: basicExtensions, ui: false })

    const editor = await result.ready

    expect(editor.schema.nodes.table).toBeUndefined()
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
  })
})

describe('mountEditor with format json', () => {
  it('starts from JSON and reports changes as getJSON output', async () => {
    const onChange = vi.fn()
    const result = mountJson({ value: paragraphs('a'), extensions: basicExtensions, onChange })
    const editor = await result.ready

    editor.setContent('<p>b</p>')

    expect(result.getValue()).toEqual(paragraphs('b'))
    expect(onChange).toHaveBeenCalledWith(paragraphs('b'), editor)
    expect(onChange.mock.calls[0]?.[0]).toEqual(editor.getJSON())
  })

  it('uses null for an empty document in both directions', async () => {
    const onChange = vi.fn()
    const result = mountJson({ value: null, extensions: basicExtensions, onChange })
    const editor = await result.ready

    expect(result.getValue()).toBeNull()
    result.setValue(paragraphs('a'))
    expect(editor.getText()).toBe('a')
    result.setValue(null)
    expect(editor.isEmpty).toBe(true)
    editor.setContent('<p>b</p>')
    editor.setContent('')

    expect(onChange.mock.calls.map(([value]) => value)).toEqual([paragraphs('b'), null])
  })

  it('skips a value equal to the shown document even when it is a new object', async () => {
    const onChange = vi.fn()
    const result = mountJson({ value: paragraphs('a'), extensions: basicExtensions, onChange })
    const editor = await result.ready
    const setContent = vi.spyOn(editor, 'setContent')

    result.setValue(paragraphs('a'))
    result.setValue(structuredClone(editor.getJSON()))
    result.setValue(paragraphs('b'))
    result.setValue(paragraphs('b'))

    expect(setContent).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes back the value it gave out, wrapped in a reactive proxy, without rebuilding it', async () => {
    let emitted: JSONContent | null = null
    const result = mountJson({
      extensions: basicExtensions,
      onChange: (value) => {
        emitted = value
      },
    })
    const editor = await result.ready
    editor.setContent('<p>yazı</p>')
    const rebuild = vi.spyOn(editor.schema, 'nodeFromJSON')
    const setContent = vi.spyOn(editor, 'setContent')

    result.setValue(new Proxy(emitted as unknown as JSONContent, {}))

    expect(rebuild).not.toHaveBeenCalled()
    expect(setContent).not.toHaveBeenCalled()
  })

  it('keeps the document and reports an error for JSON that does not fit the schema', async () => {
    const onError = vi.fn()
    const result = mountJson({ value: paragraphs('a'), extensions: basicExtensions, onError })
    const editor = await result.ready

    result.setValue({ type: 'doc', content: [{ type: 'table' }] })

    expect(result.getValue()).toEqual(paragraphs('a'))
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ code: 'INVALID_CONTENT' })
    expect(editor.isEditable).toBe(true)
  })

  it('keeps the document and the cursor when the same JSON comes back reordered', async () => {
    const result = mountJson({ value: paragraphs('merhaba'), extensions: basicExtensions })
    const editor = await result.ready
    editor.commands.setTextSelection(3)
    const setContent = vi.spyOn(editor, 'setContent')
    const reordered = {
      content: [{ content: [{ text: 'merhaba', type: 'text' }], type: 'paragraph' }],
      type: 'doc',
    }

    result.setValue(reordered)

    expect(setContent).not.toHaveBeenCalled()
    expect(editor.getSelection().from).toBe(3)
  })

  it('refuses a value whose root is not a document and keeps the document', async () => {
    const onError = vi.fn()
    const result = mountJson({ value: paragraphs('a'), extensions: basicExtensions, onError })
    const editor = await result.ready

    result.setValue({ type: 'horizontalRule' })

    expect(editor.getText()).toBe('a')
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ code: 'INVALID_CONTENT' })
  })

  it('raises the error where it can be seen when no onError is given', async () => {
    const raised: unknown[] = []
    const queue = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
      try {
        task()
      } catch (error) {
        raised.push(error)
      }
    })
    const result = mountJson({ value: paragraphs('a'), extensions: basicExtensions })
    const editor = await result.ready

    result.setValue({ type: 'doc', content: [{ type: 'table' }] })
    queue.mockRestore()

    expect(raised).toHaveLength(1)
    expect(raised[0]).toMatchObject({ code: 'INVALID_CONTENT' })
    expect(editor.getText()).toBe('a')
  })

  it('reads stored HTML in JSON mode and then reports JSON', async () => {
    const onChange = vi.fn()
    const result = mountJson({ value: '<p>eski</p>', extensions: basicExtensions, onChange })
    const editor = await result.ready

    result.setValue('<p>eski</p>')
    editor.setContent('<p>yeni</p>')

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]?.[0]).toEqual(paragraphs('yeni'))
  })

  it('gives values the host can change without touching the document', async () => {
    const onChange = vi.fn()
    const result = mountJson({ extensions: basicExtensions, onChange })
    const editor = await result.ready
    editor.setContent('<h2>başlık</h2>')
    const emitted = onChange.mock.calls[0]?.[0] as JSONContent

    ;(emitted.content?.[0]?.attrs as { level: number }).level = 5

    expect(editor.getHTML()).toBe('<h2>başlık</h2>')
  })

  it('refuses JSON written by a newer editor at start', async () => {
    const onError = vi.fn()
    const result = mountJson({
      value: { type: 'doc', schemaVersion: SCHEMA_VERSION + 1, content: [] },
      extensions: basicExtensions,
      onError,
    })

    const error = await result.ready.catch((reason: unknown) => reason)

    expect((error as ViveEditorError).code).toBe('SCHEMA_TOO_NEW')
    expect(onError).toHaveBeenCalledWith(error)
  })
})

describe('classic preset labels', () => {
  it('names the code block copy button in the mount locale', async () => {
    const turkish = mount({ value: '<pre><code>a</code></pre>', locale: 'tr' })
    const english = mount({ value: '<pre><code>b</code></pre>', locale: 'en' })

    const [tr, en] = await Promise.all([turkish.ready, english.ready])

    expect(tr.dom.querySelector('.vive-code-copy')?.textContent).toBe('Kodu kopyala')
    expect(en.dom.querySelector('.vive-code-copy')?.textContent).toBe('Copy code')
  })
})
