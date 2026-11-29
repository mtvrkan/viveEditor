import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import {
  type CommentAuthor,
  createThreadStore,
  type Thread,
  type ThreadAction,
  type ThreadRejectListener,
  type ThreadStore,
} from '@viveeditor/ext-comments/threads'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createUI, type EditorUI } from '../src/index.js'
import * as panelKit from '../src/panel-kit.js'
import { type CommentsPanelOptions, commentsPanel } from '../src/review/index.js'

const ADA: CommentAuthor = { id: 'u1', name: 'Ada' }
const BOB: CommentAuthor = { id: 'u2', name: 'Bob' }
const TIME = '2026-11-23T10:00:00.000Z'

let mounted: Array<{ editor: Editor; ui: EditorUI }> = []

beforeAll(() => {
  const empty = (): DOMRect => new DOMRect()
  Range.prototype.getBoundingClientRect ??= empty
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Element.prototype.scrollIntoView ??= () => {}
})

afterEach(() => {
  for (const { editor, ui } of mounted) {
    ui.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
})

const thread = (id: string, author = ADA, extra: Partial<Thread> = {}): Thread => ({
  id,
  resolved: false,
  comments: [{ id: `${id}-1`, author, body: `${id} gövde`, created: TIME }],
  ...extra,
})

async function mount(
  content: string,
  options: Partial<CommentsPanelOptions> = {},
  withPlugin = true,
): Promise<{ editor: Editor; ui: EditorUI; store: ThreadStore; root: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, {
    extensions: [...basicExtensions, Comments],
    content,
  })
  const store = options.threads ?? createThreadStore()
  const ui = createUI(editor, {
    locale: 'tr',
    panels: panelKit,
    plugins: withPlugin ? [commentsPanel({ user: ADA, ...options, threads: store })] : [],
  })
  mounted.push({ editor, ui })
  return { editor, ui, store, root }
}

const panel = (root: HTMLElement): HTMLElement =>
  root.querySelector<HTMLElement>('.ve-review') as HTMLElement

const byKey = <T extends HTMLElement = HTMLButtonElement>(root: HTMLElement, key: string): T =>
  root.querySelector<T>(`[data-key="${key}"]`) as T

function openPanel(root: HTMLElement): void {
  root.querySelector<HTMLButtonElement>('[data-tool="comments"]')?.click()
}

function addFromSelection(
  editor: Editor,
  root: HTMLElement,
  from: number,
  to: number,
  body: string,
): void {
  editor.commands.setTextSelection(from, to)
  root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()
  const input = byKey<HTMLTextAreaElement>(root, 'draft')
  input.value = body
  input.dispatchEvent(new Event('input'))
  byKey(root, 'draft-save').click()
}

const cardTexts = (root: HTMLElement): string[] =>
  [...root.querySelectorAll<HTMLElement>('.ve-review-card')].map(
    (card) => card.querySelector('.ve-review-body')?.textContent ?? '',
  )

describe('comments panel', () => {
  it('adds a comment from the selection only when it is saved', async () => {
    const { editor, root, store } = await mount('<p>Merhaba dünya</p>')
    editor.commands.setTextSelection(1, 8)
    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()

    expect(panel(root).hidden).toBe(false)
    expect(editor.getHTML()).toBe('<p>Merhaba dünya</p>')
    expect(byKey(root, 'draft-save').disabled).toBe(true)

    const input = byKey<HTMLTextAreaElement>(root, 'draft')
    input.value = 'Bunu kontrol et\nikinci satır'
    input.dispatchEvent(new Event('input'))
    byKey(root, 'draft-save').click()

    const [saved] = store.threads
    expect(saved?.comments[0]).toMatchObject({ author: ADA, body: 'Bunu kontrol et\nikinci satır' })
    expect(editor.getHTML()).toBe(
      `<p><span data-vive-comment="${saved?.id}">Merhaba</span> dünya</p>`,
    )
    expect(root.querySelector('.ve-review-body')?.textContent).toBe('Bunu kontrol et\nikinci satır')
    expect(root.querySelector('.ve-review-quote')?.textContent).toBe('Merhaba')
  })

  it('drops the draft on cancel without touching the document', async () => {
    const { editor, root, store } = await mount('<p>Merhaba</p>')
    editor.commands.setTextSelection(1, 4)
    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()

    byKey(root, 'draft-cancel').click()

    expect(store.threads).toEqual([])
    expect(editor.getHTML()).toBe('<p>Merhaba</p>')
    expect(byKey(root, 'draft')).toBeNull()
  })

  it('asks for a selection before adding a comment', async () => {
    const { editor, root } = await mount('<p>Merhaba</p>')
    editor.commands.setTextSelection(2)

    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()

    expect(byKey(root, 'draft')).toBeNull()
    expect(root.querySelector('.ve-sr[role="status"]')?.textContent).toBe(
      'Önce yorum yapılacak metni seçin.',
    )
  })

  it('removes the anchor again when the store refuses the thread', async () => {
    const store = createThreadStore()
    const refusing: ThreadStore = {
      get threads() {
        return store.threads
      },
      get: store.get,
      load: store.load,
      apply: () => false,
      subscribe: store.subscribe,
      toJSON: store.toJSON,
    }
    const { editor, root } = await mount('<p>Merhaba</p>', { threads: refusing })

    addFromSelection(editor, root, 1, 4, 'Not')

    expect(editor.getHTML()).toBe('<p>Merhaba</p>')
    expect(root.querySelector('.ve-review .ve-hint')?.textContent).toBe('Yorum kaydedilemedi.')
  })

  it('replies to a thread', async () => {
    const store = createThreadStore([thread('t1', BOB)])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })

    byKey(root, 'reply-t1').click()
    const input = byKey<HTMLTextAreaElement>(root, 'reply-t1')
    input.value = 'Katılıyorum'
    input.dispatchEvent(new Event('input'))
    byKey(root, 'reply-send-t1').click()

    expect(store.get('t1')?.comments.map((comment) => [comment.author.id, comment.body])).toEqual([
      ['u2', 't1 gövde'],
      ['u1', 'Katılıyorum'],
    ])
    expect(cardTexts(root)).toEqual(['t1 gövde'])
    expect(root.querySelectorAll('.ve-review-comment')).toHaveLength(2)
  })

  it('lets authors edit and delete only their own comments', async () => {
    const store = createThreadStore([
      {
        id: 't1',
        resolved: false,
        comments: [
          { id: 'c1', author: BOB, body: 'Bob yazdı', created: TIME },
          { id: 'c2', author: ADA, body: 'Ada yazdı', created: TIME },
        ],
      },
    ])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })

    expect(byKey(root, 'more-c1')).toBeNull()
    byKey(root, 'more-c2').click()
    byKey(root, 'edit-c2').click()
    const input = byKey<HTMLTextAreaElement>(root, 'editor-c2')
    input.value = 'Ada düzeltti'
    input.dispatchEvent(new Event('input'))
    byKey(root, 'edit-save-c2').click()

    expect(store.get('t1')?.comments[1]).toMatchObject({ body: 'Ada düzeltti' })
    expect(store.get('t1')?.comments[1]?.edited).toBeDefined()
    byKey(root, 'more-c2').click()
    byKey(root, 'remove-c2').click()
    expect(store.get('t1')?.comments.map((comment) => comment.id)).toEqual(['c1'])
  })

  it('deletes the whole thread and its anchor after confirming', async () => {
    const store = createThreadStore([thread('t1')])
    const { editor, root } = await mount('<p><span data-vive-comment="t1">bir</span> iki</p>', {
      threads: store,
      open: true,
    })

    byKey(root, 'more-t1-1').click()
    byKey(root, 'remove-t1-1').click()
    expect(store.threads).toHaveLength(1)
    byKey(root, 'confirm-t1').click()

    expect(store.threads).toEqual([])
    expect(editor.getHTML()).toBe('<p>bir iki</p>')
  })

  it('moves resolved threads to the resolved filter and back', async () => {
    const store = createThreadStore([thread('t1'), thread('t2')])
    const { root } = await mount(
      '<p><span data-vive-comment="t1">bir</span> <span data-vive-comment="t2">iki</span></p>',
      { threads: store, open: true },
    )

    byKey(root, 'resolve-t1').click()

    expect(cardTexts(root)).toEqual(['t2 gövde'])
    byKey(root, 'filter-resolved').click()
    expect(cardTexts(root)).toEqual(['t1 gövde'])
    expect(byKey(root, 'resolve-t1').textContent).toBe('Yeniden aç')
    byKey(root, 'resolve-t1').click()
    expect(store.get('t1')?.resolved).toBe(false)
  })

  it('lists threads whose anchor is gone as detached, after the anchored ones', async () => {
    const store = createThreadStore([thread('gone'), thread('t1')])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })

    expect(cardTexts(root)).toEqual(['t1 gövde', 'gone gövde'])
    expect(root.querySelector('.ve-review-detached')?.textContent).toBe(
      'Metinden ayrılmış yorumlar',
    )
    expect(root.querySelectorAll('.ve-review-quote')).toHaveLength(1)
  })

  it('shows comments read-only without a user', async () => {
    const store = createThreadStore([thread('t1')])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      user: null,
      open: true,
    })

    expect(cardTexts(root)).toEqual(['t1 gövde'])
    expect(byKey(root, 'reply-t1')).toBeNull()
    expect(byKey(root, 'resolve-t1')).toBeNull()
    expect(byKey(root, 'more-t1-1')).toBeNull()
    expect(byKey(root, 'add').hidden).toBe(true)
    expect(root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.hidden).toBe(true)
  })

  it('keeps the comments button in a read-only editor so readers can open the panel', async () => {
    const store = createThreadStore([thread('t1')])
    const { editor, ui, root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
    })
    const comments = root.querySelector<HTMLButtonElement>('[data-tool="comments"]')

    editor.setEditable(false)
    ui.refresh()
    openPanel(root)

    expect(root.querySelector<HTMLElement>('.ve-dock')?.hidden).toBe(false)
    expect(comments?.closest('[hidden]')).toBeNull()
    const bold = root.querySelector('[data-tool="bold"]')
    expect(bold).not.toBeNull()
    expect(bold?.closest('[hidden]')).not.toBeNull()
    expect(panel(root).hidden).toBe(false)
    expect(cardTexts(root)).toEqual(['t1 gövde'])
    expect(byKey(root, 'reply-t1')).toBeNull()
  })

  it('marks comments imported from Word with a Word badge only', async () => {
    const word: CommentAuthor = { id: 'word:Ada Yılmaz', name: 'Ada Yılmaz' }
    const store = createThreadStore([thread('t1', word), thread('t2', BOB)])

    const { root } = await mount(
      '<p><span data-vive-comment="t1">bir</span> <span data-vive-comment="t2">iki</span></p>',
      { threads: store, open: true },
    )

    const badges = [...root.querySelectorAll<HTMLElement>('.ve-review-source')]
    expect(badges).toHaveLength(1)
    expect(badges[0]?.closest('.ve-review-card')?.textContent).toContain('t1 gövde')
    expect(badges[0]?.title).toBe('Word dosyasından')
    expect(badges[0]?.querySelector('.ve-sr')?.textContent).toBe('Word dosyasından')
  })

  it('re-renders when the store changes from outside', async () => {
    const store = createThreadStore()
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })
    expect(root.querySelector('.ve-empty')).not.toBeNull()

    store.load([thread('t1', BOB)])

    expect(cardTexts(root)).toEqual(['t1 gövde'])
    expect(root.querySelector('[data-tool="comments"]')?.getAttribute('data-count')).toBe('1')
  })

  it('activates the card of the comment under the cursor', async () => {
    const store = createThreadStore([thread('t1'), thread('t2')])
    const { editor, ui, root } = await mount(
      '<p><span data-vive-comment="t1">bir</span> <span data-vive-comment="t2">iki</span></p>',
      { threads: store, open: true },
    )

    editor.focus()
    editor.commands.setTextSelection(7)
    ui.refresh()

    expect(editor.query.activeComment()).toBe('t2')
    expect(root.querySelector('.ve-review-card.is-active')?.getAttribute('data-thread')).toBe('t2')
    root.querySelector<HTMLElement>('[data-thread="t1"] .ve-review-body')?.click()
    expect(editor.query.activeComment()).toBe('t1')
  })

  it('keeps the target text above the phone sheet and gives the space back when it closes', async () => {
    const { editor, root } = await mount('<p>bir</p>')
    const margin = vi.spyOn(editor, 'setScrollMargin')
    const height = window.visualViewport?.height ?? window.innerHeight

    openPanel(root)
    const opened = margin.mock.calls.at(-1)?.[0]
    const space = root.style.getPropertyValue('--ve-sheet-space')
    panel(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(panel(root).dataset.mode).toBe('sheet')
    expect(opened).toEqual({ bottom: Math.ceil(height) + 16 })
    expect(space).toBe(`${Math.ceil(height) + 16}px`)
    expect(margin.mock.calls.at(-1)?.[0]).toBe(5)
    expect(root.style.getPropertyValue('--ve-sheet-space')).toBe('')
  })

  it('toggles from the toolbar and closes with Escape', async () => {
    const { root } = await mount('<p>bir</p>')
    const tool = root.querySelector<HTMLButtonElement>('[data-tool="comments"]')
    expect(tool?.getAttribute('aria-pressed')).toBe('false')

    openPanel(root)

    expect(panel(root).hidden).toBe(false)
    expect(tool?.getAttribute('aria-pressed')).toBe('true')
    panel(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(panel(root).hidden).toBe(true)
    expect(tool?.getAttribute('aria-pressed')).toBe('false')
  })

  it('adds the comments tool only when a plugin claims it', async () => {
    const { root } = await mount('<p>bir</p>', {}, false)

    expect(root.querySelector('[data-tool="comments"]')).toBeNull()
  })

  it('opens the composer with the keyboard shortcut', async () => {
    const { editor, root } = await mount('<p>Merhaba</p>')
    editor.commands.setTextSelection(1, 4)

    editor.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'µ',
        code: 'KeyM',
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )

    expect(byKey(root, 'draft')).not.toBeNull()
  })

  it('keeps focus in the panel after a reply is sent or cancelled', async () => {
    const store = createThreadStore([thread('t1', BOB)])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })
    byKey(root, 'reply-t1').click()
    const input = byKey<HTMLTextAreaElement>(root, 'reply-t1')
    input.value = 'Katılıyorum'
    input.dispatchEvent(new Event('input'))
    byKey(root, 'reply-send-t1').focus()

    byKey(root, 'reply-send-t1').click()

    expect(document.activeElement).toBe(byKey(root, 'reply-t1'))
    expect(document.activeElement?.tagName).toBe('BUTTON')
    byKey(root, 'reply-t1').click()
    byKey(root, 'reply-cancel-t1').focus()
    byKey(root, 'reply-cancel-t1').click()
    expect(document.activeElement).toBe(byKey(root, 'reply-t1'))
  })

  it('moves focus to the next card after resolving a thread', async () => {
    const store = createThreadStore([thread('t1'), thread('t2')])
    const { root } = await mount(
      '<p><span data-vive-comment="t1">bir</span> <span data-vive-comment="t2">iki</span></p>',
      { threads: store, open: true },
    )
    byKey(root, 'resolve-t1').focus()

    byKey(root, 'resolve-t1').click()

    expect(store.get('t1')?.resolved).toBe(true)
    expect(document.activeElement).toBe(byKey(root, 'quote-t2'))
  })

  it('falls back to the panel when the last card goes away', async () => {
    const store = createThreadStore([thread('t1')])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })
    byKey(root, 'resolve-t1').focus()

    byKey(root, 'resolve-t1').click()

    expect(document.activeElement).toBe(panel(root))
  })

  it('returns focus to the control that opened a reply or a menu on Escape', async () => {
    const store = createThreadStore([thread('t1')])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })
    const pressEscape = (): void => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    }
    byKey(root, 'reply-t1').click()
    byKey(root, 'reply-t1').focus()

    pressEscape()

    expect(document.activeElement).toBe(byKey(root, 'reply-t1'))
    expect(document.activeElement?.tagName).toBe('BUTTON')
    byKey(root, 'more-t1-1').click()
    byKey(root, 'edit-t1-1').focus()
    pressEscape()
    expect(document.activeElement).toBe(byKey(root, 'more-t1-1'))
    expect(panel(root).hidden).toBe(false)
  })

  it('names the delete confirmation by its question', async () => {
    const store = createThreadStore([thread('t1')])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
      open: true,
    })
    byKey(root, 'more-t1-1').click()

    byKey(root, 'remove-t1-1').click()

    const group = root.querySelector<HTMLElement>('.ve-review-confirm') as HTMLElement
    const question = document.getElementById(group.getAttribute('aria-labelledby') ?? '')
    expect(question?.textContent).toBe('Bu yorum dizisi silinsin mi?')
    expect(byKey(root, 'confirm-t1').getAttribute('aria-describedby')).toBe(question?.id)
    expect(document.activeElement).toBe(byKey(root, 'confirm-t1'))
  })

  it('labels every comment field with visible text', async () => {
    const store = createThreadStore([thread('t1')])
    const { editor, root } = await mount('<p><span data-vive-comment="t1">bir</span> iki</p>', {
      threads: store,
      open: true,
    })
    byKey(root, 'reply-t1').click()
    editor.commands.setTextSelection(5, 8)
    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()

    const fields = [...root.querySelectorAll<HTMLTextAreaElement>('.ve-review textarea')]

    expect(fields).toHaveLength(2)
    expect(fields.map((field) => field.labels?.[0]?.textContent)).toEqual([
      'Yorumunuzu yazın',
      'Yanıt yazın',
    ])
    expect(fields.every((field) => !field.hasAttribute('aria-label'))).toBe(true)
  })

  it('marks the draft invalid when its text changed before saving', async () => {
    const { editor, root } = await mount('<p>Merhaba</p>')
    editor.commands.setTextSelection(1, 4)
    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()
    const input = byKey<HTMLTextAreaElement>(root, 'draft')
    input.value = 'Not'
    input.dispatchEvent(new Event('input'))
    editor.commands.setTextSelection(2)
    editor.commands.insertContent('x')

    byKey(root, 'draft-save').click()

    const hint = root.querySelector<HTMLElement>('.ve-review .ve-hint')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe(hint?.id)
    expect(root.querySelector('.ve-sr[role="status"]')?.textContent).toBe(hint?.textContent)
  })

  it('reads the open comment count in the toolbar button name', async () => {
    const store = createThreadStore([thread('t1'), thread('t2', ADA, { resolved: true })])
    const { root } = await mount('<p><span data-vive-comment="t1">bir</span></p>', {
      threads: store,
    })

    const tool = root.querySelector<HTMLButtonElement>('[data-tool="comments"]')

    expect(tool?.getAttribute('aria-label')).toBe('Yorumlar, 1 açık yorum')
    store.apply({ type: 'resolve', threadId: 't1', resolved: true })
    expect(tool?.getAttribute('aria-label')).toBe('Yorumlar')
  })

  it('announces the same message twice in a row', async () => {
    const { editor, root } = await mount('<p>Merhaba</p>')
    editor.commands.setTextSelection(2)
    const status = root.querySelector<HTMLElement>('.ve-sr[role="status"]')
    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()
    const first = status?.textContent

    root.querySelector<HTMLButtonElement>('[data-tool="addComment"]')?.click()

    expect(status?.textContent).not.toBe(first)
    expect(status?.textContent?.trim()).toBe(first)
  })

  it('rebuilds only the card whose quoted text changed', async () => {
    const { editor, ui, root } = await mount(
      '<p><span data-vive-comment="t1">bir</span> ve <span data-vive-comment="t2">iki</span></p>',
      { threads: createThreadStore([thread('t1'), thread('t2')]) },
    )
    openPanel(root)
    const [first, second] = root.querySelectorAll<HTMLElement>('.ve-review-card')
    const { view } = editor as unknown as {
      view: {
        state: { tr: { insertText(text: string, at: number): unknown } }
        dispatch(tr: unknown): void
      }
    }

    view.dispatch(view.state.tr.insertText('x', 2))
    ui.refresh()

    const cards = [...root.querySelectorAll<HTMLElement>('.ve-review-card')]
    expect(cards[0]).not.toBe(first)
    expect(cards[0]?.querySelector('.ve-review-quote')?.textContent).toBe('bxir')
    expect(cards[0]?.getAttribute('aria-label')).toBe('Yorumlar: bxir')
    expect(cards[1]).toBe(second)
  })
})

describe('comments panel with a shared store', () => {
  function refusing(): { store: ThreadStore; refuse(action: ThreadAction, reason: string): void } {
    const store = createThreadStore()
    const listeners = new Set<ThreadRejectListener>()
    return {
      store: {
        ...store,
        get threads() {
          return store.threads
        },
        onReject(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      },
      refuse(action, reason) {
        for (const listener of listeners) listener(action, reason)
      },
    }
  }

  it('removes the mark of a refused new comment and says why', async () => {
    const shared = refusing()
    const { editor, root } = await mount('<p>Merhaba dünya</p>', { threads: shared.store })
    addFromSelection(editor, root, 1, 8, 'Not')
    const [created] = shared.store.threads
    if (!created) throw new Error('not created')
    shared.store.load([])

    shared.refuse({ type: 'create', thread: created }, 'forbidden')

    expect(editor.getHTML()).toBe('<p>Merhaba dünya</p>')
    expect(root.querySelector('.ve-review .ve-hint')?.textContent).toBe('Yorum kaydedilemedi.')
  })

  it('announces a busy refusal while the panel is closed', async () => {
    const shared = refusing()
    const { root } = await mount('<p>Merhaba</p>', { threads: shared.store })
    const status = root.querySelector<HTMLElement>('.ve-sr[role="status"]')

    shared.refuse({ type: 'resolve', threadId: 't1', resolved: true }, 'busy')

    expect(status?.textContent).toBe(
      'Çok sayıda yorum gönderiliyor. Biraz bekleyip yeniden deneyin.',
    )
  })
})
