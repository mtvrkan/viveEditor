import { defineExtension, Editor, REMOTE_META } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AutosaveOptions, createAutosave, createUI, type EditorUI } from '../src/index.js'
import * as panelKit from '../src/panel-kit.js'

interface RemoteTransaction {
  insertText(text: string, from: number): RemoteTransaction
  setMeta(key: string, value: unknown): RemoteTransaction
}

interface RemoteView {
  state: { tr: RemoteTransaction }
  dispatch(transaction: RemoteTransaction): void
}

const KEY = 'viveeditor:draft:post-1'
let mounted: Array<{ editor: Editor; ui: EditorUI | null }> = []

async function mount(
  content: string,
  autosave: AutosaveOptions = { key: 'post-1' },
): Promise<{ editor: Editor; ui: EditorUI; root: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, { extensions: basicExtensions, content })
  const ui = createUI(editor, { locale: 'tr', panels: panelKit, autosave })
  mounted.push({ editor, ui })
  return { editor, ui, root }
}

const type = (editor: Editor, text: string): void => {
  editor.commands.setTextSelection(1)
  editor.commands.insertText(text)
}

beforeAll(() => {
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
})

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  for (const { editor, ui } of mounted) {
    ui?.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('autosave drafts', () => {
  it('stores a draft after the wait and offers it the next time the editor opens', async () => {
    const first = await mount('<p>ilk</p>')
    type(first.editor, 'yeni ')
    const before = localStorage.getItem(KEY)
    vi.advanceTimersByTime(1000)
    first.ui.destroy()
    first.editor.destroy()

    const second = await mount('<p>ilk</p>')
    const bar = second.root.querySelector<HTMLElement>('.ve-draft')
    const shown = bar?.hidden
    bar?.querySelector<HTMLButtonElement>('.ve-primary')?.click()

    expect(before).toBeNull()
    expect(shown).toBe(false)
    expect(bar?.textContent).toMatch(/kaydedilmemiş bir taslağı var/)
    expect(second.editor.getHTML()).toBe('<p>yeni ilk</p>')
    expect(bar?.hidden).toBe(true)
    second.editor.commands.undo()
    expect(second.editor.getHTML()).toBe('<p>ilk</p>')
  })

  it('does not schedule a save for remote changes', async () => {
    const { editor, ui } = await mount('<p>uzak</p>')
    const { view } = editor as unknown as { view: RemoteView }

    view.dispatch(view.state.tr.insertText('x', 1).setMeta(REMOTE_META, true))

    expect(ui.autosave?.status()).toBe('idle')
  })

  it('offers nothing when the draft matches the loaded content', async () => {
    const first = await mount('<p>aynı</p>')
    type(first.editor, 'x')
    first.editor.commands.undo()
    vi.advanceTimersByTime(1000)

    const second = await mount('<p>aynı</p>')

    expect(second.ui.autosave?.draft()).toBeNull()
    expect(second.root.querySelector<HTMLElement>('.ve-draft')?.hidden).toBe(true)
  })

  it('removes the stored draft when the text is emptied, discarded or cleared', async () => {
    const { editor, ui } = await mount('<p>metin</p>')
    editor.commands.replaceContent('<p></p>')
    vi.advanceTimersByTime(1000)
    const emptied = localStorage.getItem(KEY)

    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, savedAt: 5, content: { type: 'doc', content: [] } }),
    )
    const offered = createAutosave(editor, { key: 'post-1' })
    const draft = offered.draft()
    offered.discard()
    const discarded = localStorage.getItem(KEY)

    type(editor, 'son')
    vi.advanceTimersByTime(1000)
    const saved = localStorage.getItem(KEY) !== null
    ui.autosave?.clear()

    expect(emptied).toBeNull()
    expect(draft).toEqual({ savedAt: 5 })
    expect(discarded).toBeNull()
    expect(saved).toBe(true)
    expect(localStorage.getItem(KEY)).toBeNull()
    offered.destroy()
  })

  it('ignores damaged drafts and storage that throws', async () => {
    localStorage.setItem(KEY, '{"version":1,"savedAt":"dün","content":{}}')
    const { ui } = await mount('<p>a</p>')
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const second = await mount('<p>a</p>', { key: 'other' })

    expect(ui.autosave?.draft()).toBeNull()
    expect(second.ui.autosave?.draft()).toBeNull()
    getItem.mockRestore()
  })

  it('keeps drafts in session storage when asked', async () => {
    const { editor } = await mount('<p>a</p>', { key: 'post-1', storage: 'session' })
    type(editor, 'b')
    vi.advanceTimersByTime(1000)

    expect(sessionStorage.getItem(KEY)).not.toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('refuses an empty key', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const editor = await Editor.create(root, { extensions: basicExtensions })
    mounted.push({ editor, ui: null })

    expect(() => createAutosave(editor, { key: '' })).toThrow(TypeError)
  })
})

describe('autosave to a server', () => {
  it('saves once per pause, one request at a time, and reports the state', async () => {
    const calls: string[] = []
    let finish: () => void = () => {}
    const save = vi.fn(
      (editor: Editor) =>
        new Promise<void>((resolve) => {
          calls.push(editor.getHTML())
          finish = resolve
        }),
    )
    const { editor, ui } = await mount('<p>a</p>', { key: 'post-1', save, wait: 500 })
    const autosave = ui.autosave
    type(editor, '1')
    type(editor, '2')
    const pending = autosave?.status()
    await vi.advanceTimersByTimeAsync(500)
    const saving = autosave?.status()
    type(editor, '3')
    await vi.advanceTimersByTimeAsync(500)
    finish()
    await vi.runAllTimersAsync()
    finish()
    await vi.runAllTimersAsync()

    expect([pending, saving]).toEqual(['pending', 'saving'])
    expect(calls).toEqual(['<p>21a</p>', '<p>321a</p>'])
    expect(autosave?.status()).toBe('saved')
  })

  it('reports a failed save and warns before leaving while a save is pending', async () => {
    const onError = vi.fn()
    const save = vi.fn(() => Promise.reject(new Error('offline')))
    const { editor, ui } = await mount('<p>a</p>', { key: 'post-1', save, onError })
    type(editor, 'b')
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    await ui.autosave?.flush()

    expect(leave.defaultPrevented).toBe(true)
    expect(onError).toHaveBeenCalledWith(new Error('offline'))
    expect(ui.autosave?.status()).toBe('error')
  })
})

describe('autosave in a shared document', () => {
  it('keeps no draft and shows no draft bar when collaboration is on', async () => {
    const Shared = defineExtension({
      name: 'sharedDocument',
      defaultOptions: {},
      queries: () => ({ collabStatus: () => 'connected' }) as never,
    })
    localStorage.setItem(KEY, JSON.stringify({ version: 1, content: '<p>eski</p>', time: 1 }))
    const root = document.createElement('div')
    document.body.append(root)
    const editor = await Editor.create(root, { extensions: [...basicExtensions, Shared] })
    const ui = createUI(editor, { locale: 'tr', panels: panelKit, autosave: { key: 'post-1' } })
    mounted.push({ editor, ui })

    type(editor, 'yeni')
    vi.advanceTimersByTime(5000)

    expect(ui.autosave).toBeNull()
    expect(root.querySelector('.ve-draft')).toBeNull()
    expect(localStorage.getItem(KEY)).toContain('eski')
  })
})

describe('autosave status in the toolbar', () => {
  const statusOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector<HTMLElement>('.ve-pill .ve-save')
  const labelOf = (root: HTMLElement): string | null | undefined =>
    statusOf(root)?.querySelector('.ve-save-label')?.textContent

  it('says Not saved while typing and Saved after the pause without announcing each save', async () => {
    const { editor, root } = await mount('<p>a</p>', { key: 'post-1', wait: 500 })
    const before = labelOf(root)
    type(editor, 'b')
    const typing = labelOf(root)
    await vi.advanceTimersByTimeAsync(500)

    expect(statusOf(root)?.querySelector('[aria-live="polite"]')?.textContent).toBe('')
    expect(before).toBe('')
    expect(typing).toBe('Kaydedilmedi')
    expect(labelOf(root)).toBe('Kaydedildi')
    expect(statusOf(root)?.dataset.state).toBe('saved')
  })

  it('shows Saving while a server save runs and Not saved after it fails', async () => {
    let fail: (error: Error) => void = () => {}
    const save = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject
        }),
    )
    const { editor, root } = await mount('<p>a</p>', {
      key: 'post-1',
      save,
      wait: 500,
      onError: () => {},
    })
    type(editor, 'b')
    await vi.advanceTimersByTimeAsync(500)
    const saving = labelOf(root)
    fail(new Error('offline'))
    await vi.runAllTimersAsync()

    expect(saving).toBe('Kaydediliyor…')
    expect(labelOf(root)).toBe('Kaydedilmedi')
    expect(statusOf(root)?.dataset.state).toBe('error')
    expect(statusOf(root)?.querySelector('[aria-live="polite"]')?.textContent).toBe('Kaydedilmedi')
  })

  it('uses the English labels and adds no status without autosave', async () => {
    const plain = document.createElement('div')
    const english = document.createElement('div')
    document.body.append(plain, english)
    const first = await Editor.create(plain, { extensions: basicExtensions, content: '<p>a</p>' })
    const second = await Editor.create(english, {
      extensions: basicExtensions,
      content: '<p>a</p>',
    })
    mounted.push(
      { editor: first, ui: createUI(first, { locale: 'en', panels: panelKit }) },
      {
        editor: second,
        ui: createUI(second, { locale: 'en', panels: panelKit, autosave: { key: 'post-2' } }),
      },
    )
    type(second, 'b')
    const typing = labelOf(english)
    await vi.advanceTimersByTimeAsync(1000)

    expect(statusOf(plain)).toBeNull()
    expect(typing).toBe('Not saved')
    expect(labelOf(english)).toBe('Saved')
  })

  it('keeps the visible status the same width for every label', async () => {
    const { root } = await mount('<p>a</p>')
    const sizes = [...(statusOf(root)?.querySelectorAll('.ve-save-size') ?? [])]

    expect(sizes.map((size) => size.textContent)).toEqual([
      'Kaydedildi',
      'Kaydediliyor…',
      'Kaydedilmedi',
    ])
    expect(sizes.every((size) => size.getAttribute('aria-hidden') === 'true')).toBe(true)
  })
})
