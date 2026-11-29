import { defineExtension, Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import { createThreadStore } from '@viveeditor/ext-comments/threads'
import { CleanDocument, FontFamily } from '@viveeditor/ext-format'
import { listExtensions } from '@viveeditor/ext-list'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createUI,
  type EditorUI,
  type MarkdownModule,
  safeFileName,
  type UiOptions,
} from '../src/index.js'
import * as panelKit from '../src/panel-kit.js'
import { commentsPanel } from '../src/review/index.js'

let mounted: Array<{ editor: Editor; ui: EditorUI }> = []

async function mount(
  options: UiOptions,
  content = '',
  extensions = [...basicExtensions, ...listExtensions],
): Promise<{ editor: Editor; ui: EditorUI; root: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, { extensions, content })
  const ui = createUI(editor, { locale: 'tr', panels: panelKit, ...options })
  mounted.push({ editor, ui })
  return { editor, ui, root }
}

function menuItems(root: HTMLElement): HTMLButtonElement[] {
  const menu = root.querySelector('[role="menu"][aria-label="Dosya"]')
  return [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
}

function item(root: HTMLElement, label: string): HTMLButtonElement {
  const button = menuItems(root).find((candidate) => candidate.textContent?.includes(label))
  if (!button) throw new Error(`Missing item ${label}`)
  return button
}

async function choose(root: HTMLElement, file: File): Promise<void> {
  item(root, 'Dosya aç').click()
  const input = root.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('Missing file input')
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  await vi.waitFor(() => {
    if (root.querySelector('[role="status"]')?.textContent === 'Dosya açılıyor…') {
      throw new Error('still opening')
    }
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const notice = (root: HTMLElement): HTMLElement | null =>
  root.querySelector<HTMLElement>('.ve-notice:not([hidden])')

const markdown: MarkdownModule = {
  markdownToHtml: (source) => `<p><strong>${source.replace(/\*/g, '')}</strong></p>`,
  toMarkdown: () => '**md**',
}

afterEach(() => {
  for (const { editor, ui } of mounted) {
    ui.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('safeFileName', () => {
  it('removes path, bidi and reserved characters and adds the extension once', () => {
    expect(safeFileName('rapor\u202Excod.exe', 'docx', 'belge')).toBe('raporxcod.exe.docx')
    expect(safeFileName('../a<b>:c', 'md', 'belge')).toBe('-a-b--c.md')
    expect(safeFileName('Rapor.DOCX', 'docx', 'belge')).toBe('Rapor.docx')
  })

  it('falls back for empty or reserved names and caps the length', () => {
    expect(safeFileName(' . ', 'html', 'belge')).toBe('belge.html')
    expect(safeFileName('CON', 'html', 'belge')).toBe('belge.html')
    expect(safeFileName('a'.repeat(300), 'md', 'belge')).toHaveLength(103)
  })
})

describe('file menu', () => {
  it('offers open, HTML and print without converters, and every format with them', async () => {
    const plain = await mount({})
    const labels = menuItems(plain.root).map((button) => button.textContent)

    const rich = await mount({ files: { markdown: async () => markdown, docx: vi.fn() } })

    expect(labels).toEqual(['Dosya aç…', 'HTML olarak kaydet (.html)', 'Yazdır veya PDF'])
    expect(menuItems(rich.root)).toHaveLength(5)
  })

  it('tidies the document and reports what it removed', async () => {
    const { editor, root } = await mount({}, '<p>&nbsp; a &nbsp;b</p><p></p><p></p><p>c<br></p>', [
      ...basicExtensions,
      CleanDocument,
    ])

    item(root, 'Belgeyi toparla').click()
    const report = notice(root)?.textContent
    item(root, 'Belgeyi toparla').click()

    expect(editor.getHTML()).toBe('<p>a b</p><p></p><p>c</p>')
    expect(report).toBe(
      'Belge toparlandı. Fazla boşluk: 3 · Paragraf sonundaki satır sonu: 1 · Boş paragraf: 1',
    )
    expect(notice(root)?.textContent).toBe('Belge zaten derli toplu.')
    expect(notice(root)?.querySelector('[data-tone="ok"]')).not.toBeNull()
  })

  it('has no tidy item without the clean-up extension', async () => {
    const { root } = await mount({})

    expect(menuItems(root).some((button) => button.textContent?.includes('toparla'))).toBe(false)
  })

  it('is left out when files is false', async () => {
    const { root } = await mount({ files: false })

    expect(root.querySelector('[data-tool="file"]')).toBeNull()
  })

  it('replaces an empty document with an opened Markdown file', async () => {
    const { editor, root } = await mount({ files: { markdown: async () => markdown } })

    await choose(root, new File(['**kalın**'], 'not.md'))

    expect(editor.getHTML()).toBe('<p><strong>kalın</strong></p>')
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Dosya açıldı.')
  })

  it('inserts a text file into a filled document at the cursor', async () => {
    const { editor, root } = await mount({}, '<p>var</p>')

    await choose(root, new File(['bir\n\niki'], 'not.txt'))

    expect(editor.getHTML()).toBe('<p>bir</p><p>iki</p><p>var</p>')
  })

  it('shows a visible message for an unsupported file and keeps the document', async () => {
    const { editor, root } = await mount({}, '<p>var</p>')

    await choose(root, new File(['x'], 'tablo.xlsx'))

    expect(notice(root)?.textContent).toContain('Bu dosya türü açılamıyor')
    expect(editor.getHTML()).toBe('<p>var</p>')
  })

  it('reports a converter that fails to load', async () => {
    const { root } = await mount({
      files: { docx: () => Promise.reject(new Error('offline')) },
    })

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(notice(root)?.textContent).toContain('Dönüştürücü yüklenemedi')
  })

  it('passes the editor font family list to the Word reader', async () => {
    const families = ['Inter, sans-serif', 'Georgia, serif']
    const importDocx = vi.fn().mockResolvedValue({ html: '<p>w</p>', warnings: [] })
    const { root } = await mount(
      { files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) } },
      '',
      [...basicExtensions, FontFamily.configure({ fontFamilies: families })],
    )

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]?.fontFamilies).toEqual(families)
  })

  it('leaves the Word reader on its own font list without the font family extension', async () => {
    const importDocx = vi.fn().mockResolvedValue({ html: '<p>w</p>', warnings: [] })
    const { root } = await mount({
      files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) },
    })

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]).not.toHaveProperty('fontFamilies')
  })

  it('maps converter errors to plain messages', async () => {
    const error = Object.assign(new Error('locked'), { code: 'ENCRYPTED' })
    const docx = { importDocx: vi.fn().mockRejectedValue(error), exportDocx: vi.fn() }
    const { root } = await mount({ files: { docx: async () => docx } })

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(notice(root)?.textContent).toContain('Parola korumalı')
  })

  it('downloads the HTML under a safe name and frees the address later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const create = vi.fn(() => 'blob:test')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { root } = await mount({ files: { fileName: 'Rapor/Ekim' } }, '<p>a</p>')

    item(root, 'HTML olarak kaydet').click()
    const anchor = click.mock.contexts[0] as HTMLAnchorElement
    vi.runAllTimers()
    vi.useRealTimers()

    expect(anchor.download).toBe('Rapor-Ekim.html')
    expect(create).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledWith('blob:test')
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Dosya kaydedildi.')
  })
})

describe('File menu in a shared document', () => {
  const Shared = defineExtension({
    name: 'sharedDocument',
    defaultOptions: {},
    queries: () => ({ collabStatus: () => 'connected' }) as never,
  })
  const extensions = [...basicExtensions, ...listExtensions, Shared]

  it('asks first and then inserts the file at the cursor for everyone', async () => {
    const { editor, root } = await mount({}, '<p>var</p>', extensions)
    await choose(root, new File(['bir\n\niki'], 'not.txt'))
    const question = notice(root)?.textContent

    notice(root)?.querySelector<HTMLButtonElement>('.ve-primary')?.click()

    await vi.waitFor(() => expect(editor.getHTML()).toBe('<p>bir</p><p>iki</p><p>var</p>'))
    expect(question).toContain('Bu belge paylaşılıyor')
    expect(notice(root)).toBeNull()
  })

  it('names the question as an alert dialog and goes back to an alert afterwards', async () => {
    const { root } = await mount({}, '<p>var</p>', extensions)
    await choose(root, new File(['bir'], 'not.txt'))
    const asked = root.querySelector<HTMLElement>('.ve-notice')
    const role = asked?.getAttribute('role')
    const name = document.getElementById(asked?.getAttribute('aria-labelledby') ?? '')?.textContent

    asked?.querySelector<HTMLButtonElement>('.ve-quiet')?.click()

    expect(role).toBe('alertdialog')
    expect(name).toContain('Bu belge paylaşılıyor')
    expect(asked?.getAttribute('role')).toBe('alert')
    expect(asked?.hasAttribute('aria-labelledby')).toBe(false)
  })

  it('keeps the document when the question is cancelled or dismissed with Escape', async () => {
    const { editor, root } = await mount({}, '<p>var</p>', extensions)
    await choose(root, new File(['bir'], 'not.txt'))
    notice(root)?.querySelector<HTMLButtonElement>('.ve-quiet')?.click()
    await choose(root, new File(['iki'], 'not.txt'))

    notice(root)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(editor.getHTML()).toBe('<p>var</p>')
    expect(notice(root)).toBeNull()
  })
})

describe('Word tracked changes in the File menu', () => {
  const Suggestions = defineExtension({
    name: 'suggestions',
    defaultOptions: {},
    marks: () => ({
      insertion: { parseDOM: [{ tag: 'ins[data-vive-change]' }], toDOM: () => ['ins', 0] },
    }),
  })

  it('keeps Word tracked changes when the editor has suggestion marks', async () => {
    const importDocx = vi.fn().mockResolvedValue({ html: '<p>w</p>', warnings: [] })
    const { root } = await mount(
      { files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) } },
      '',
      [...basicExtensions, Suggestions],
    )

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]?.trackedChanges).toBe('keep')
  })

  it('leaves Word tracked changes accepted without suggestion marks', async () => {
    const importDocx = vi.fn().mockResolvedValue({ html: '<p>w</p>', warnings: [] })
    const { root } = await mount({
      files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) },
    })

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]).not.toHaveProperty('trackedChanges')
  })
})

describe('Word comments in the File menu', () => {
  const TIME = '2026-11-23T10:00:00.000Z'
  const wordThread = {
    id: 'word-abc123-1',
    resolved: true,
    comments: [
      { id: 'word-abc123-1', author: { id: 'word:Ada', name: 'Ada' }, body: 'Bak', created: TIME },
    ],
  }
  const saved = {
    id: 'c1',
    resolved: false,
    comments: [{ id: 'm1', author: { id: 'u1', name: 'Ada' }, body: 'Eski', created: TIME }],
  }
  const extensions = [...basicExtensions, Comments]

  it('asks the Word reader to skip comments when no plugin keeps threads', async () => {
    const importDocx = vi.fn().mockResolvedValue({ html: '<p>w</p>', warnings: [] })
    const { root } = await mount(
      { files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) } },
      '',
      extensions,
    )

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]?.comments).toBe(false)
  })

  it('adds the threads of an opened Word file to the comments panel', async () => {
    const store = createThreadStore([saved])
    const importDocx = vi.fn().mockResolvedValue({
      html: '<p><span data-vive-comment="word-abc123-1">w</span></p>',
      warnings: [],
      threads: [wordThread],
    })
    const { root, editor } = await mount(
      {
        files: { docx: async () => ({ importDocx, exportDocx: vi.fn() }) },
        plugins: [commentsPanel({ threads: store, user: { id: 'u1', name: 'Ada' } })],
      },
      '',
      extensions,
    )

    await choose(root, new File(['x'], 'rapor.docx'))

    expect(importDocx.mock.calls[0]?.[1]).not.toHaveProperty('comments')
    expect(store.threads.map((thread) => thread.id)).toEqual(['c1', 'word-abc123-1'])
    expect(editor.query.comments().map((anchor) => anchor.id)).toEqual(['word-abc123-1'])
  })

  it('sends the panel threads to the Word writer', async () => {
    const create = vi.fn(() => 'blob:test')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const exportDocx = vi.fn().mockResolvedValue(new Blob(['x']))
    const { root } = await mount(
      {
        files: { docx: async () => ({ importDocx: vi.fn(), exportDocx }) },
        plugins: [commentsPanel({ threads: createThreadStore([saved]), user: null })],
      },
      '<p><span data-vive-comment="c1">a</span></p>',
      extensions,
    )

    item(root, 'Word olarak kaydet').click()
    await vi.waitFor(() => expect(exportDocx).toHaveBeenCalled())

    expect(exportDocx.mock.calls[0]?.[1]?.threads).toEqual([saved])
    vi.restoreAllMocks()
  })
})
