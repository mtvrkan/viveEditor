import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import { type CommentAuthor, createThreadStore } from '@viveeditor/ext-comments/threads'
import { TrackChanges, type TrackChangesOptions } from '@viveeditor/ext-track-changes'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { commandAccess } from '../src/commands.js'
import { createUI, type EditorUI } from '../src/index.js'
import { MESSAGES } from '../src/messages.js'
import * as panelKit from '../src/panel-kit.js'
import type { UiPluginInstance } from '../src/plugins.js'
import { type CommentsPanelOptions, commentsPanel } from '../src/review/index.js'

const ADA: CommentAuthor = { id: 'u1', name: 'Ada' }
const BOB: CommentAuthor = { id: 'u2', name: 'Bob' }
const TIME = '2026-11-23T10:00:00.000Z'

const attrs = (id: string, author: CommentAuthor): string =>
  `data-vive-change="${id}" data-author="${author.id}" data-name="${author.name}" data-time="${TIME}"`

const SEEDED = [
  `<p>Bir <ins ${attrs('c1', ADA)}>xy</ins> iki `,
  `<del ${attrs('c2', BOB)}>bc</del> üç `,
  `<del ${attrs('c3', BOB)}>eski</del><ins ${attrs('c3', BOB)}>yeni</ins></p>`,
].join('')

interface TextView {
  state: { tr: { insertText(text: string, at: number): unknown } }
  dispatch(transaction: unknown): void
}

let mounted: Array<{ editor: Editor; ui?: EditorUI; instance?: UiPluginInstance }> = []

beforeAll(() => {
  const empty = (): DOMRect => new DOMRect()
  Range.prototype.getBoundingClientRect ??= empty
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Element.prototype.scrollIntoView ??= () => {}
})

afterEach(() => {
  for (const { editor, ui, instance } of mounted) {
    instance?.destroy?.()
    ui?.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
})

interface Setup {
  comments?: boolean
  track?: Partial<TrackChangesOptions> | false
  panel?: Partial<CommentsPanelOptions>
}

async function createEditor(
  content: string,
  setup: Setup,
): Promise<{ editor: Editor; root: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, {
    extensions: [
      ...basicExtensions,
      ...(setup.comments === false ? [] : [Comments]),
      ...(setup.track === false ? [] : [TrackChanges.configure({ ...setup.track })]),
    ],
    content,
  })
  return { editor, root }
}

async function mount(content: string, setup: Setup = {}) {
  const { editor, root } = await createEditor(content, setup)
  const ui = createUI(editor, {
    locale: 'tr',
    panels: panelKit,
    plugins: [
      commentsPanel({
        user: ADA,
        open: true,
        ...(setup.comments === false ? {} : { threads: createThreadStore() }),
        ...setup.panel,
      }),
    ],
  })
  mounted.push({ editor, ui })
  return { editor, ui, root }
}

async function mountPlugin(content: string, setup: Setup = {}) {
  const { editor, root } = await createEditor(content, setup)
  const announce = vi.fn()
  const tool = document.createElement('button')
  tool.dataset.tool = 'suggest'
  root.append(tool)
  const instance = commentsPanel({ user: ADA, open: true, ...setup.panel })({
    editor,
    commands: commandAccess(editor),
    messages: MESSAGES.tr,
    locale: 'tr',
    root,
    announce,
    report: (error) => {
      throw error
    },
    closeFloating: () => {},
  })
  mounted.push({ editor, instance })
  return { editor, root, instance, tool, announce }
}

const byKey = (root: HTMLElement, key: string): HTMLButtonElement =>
  root.querySelector<HTMLButtonElement>(`[data-key="${key}"]`) as HTMLButtonElement

const tab = (root: HTMLElement, name: 'comments' | 'suggestions'): HTMLButtonElement =>
  byKey(root, `tab-${name}`)

const changeCards = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('.ve-review-card[data-change]'),
]

describe('suggestions panel', () => {
  it('renders one card per change in document order with author, time and description', async () => {
    const { root } = await mount(SEEDED)
    tab(root, 'suggestions').click()

    const cards = changeCards(root)
    expect(cards.map((card) => card.dataset.change)).toEqual(['c1', 'c2', 'c3'])
    expect(cards.map((card) => card.querySelector('.ve-review-change')?.textContent)).toEqual([
      'Ekledi: «xy»',
      'Sildi: «bc»',
      'Değiştirdi: «eski» → «yeni»',
    ])
    expect(cards[0]?.querySelector('.ve-review-author')?.textContent).toBe('Ada (Siz)')
    expect(cards[1]?.querySelector('.ve-review-author')?.textContent).toBe('Bob')
    expect(cards[0]?.querySelector('time')?.getAttribute('datetime')).toBe(TIME)
    expect(byKey(root, 'accept-c1').getAttribute('aria-label')).toBe("Ada'nın önerisini kabul et")
    expect(byKey(root, 'reject-c2').getAttribute('aria-label')).toBe("Bob'un önerisini reddet")
  })

  it('describes accept and reject buttons with the change they act on', async () => {
    const { root } = await mount(SEEDED)
    tab(root, 'suggestions').click()

    const described = ['accept-c2', 'reject-c3'].map((key) =>
      document.getElementById(byKey(root, key).getAttribute('aria-describedby') ?? ''),
    )

    expect(described.map((element) => element?.textContent)).toEqual([
      'Sildi: «bc»',
      'Değiştirdi: «eski» → «yeni»',
    ])
  })

  it('shows replacement patterns and placeholders in the text literally', async () => {
    const odd = { id: 'u3', name: "$& Can$'" }
    const { root } = await mount(
      `<p><del ${attrs('c9', odd)}>$\`</del><ins ${attrs('c9', odd)}>{deleted}</ins></p>`,
    )

    tab(root, 'suggestions').click()

    expect(root.querySelector('.ve-review-change')?.textContent).toBe(
      'Değiştirdi: «$`» → «{deleted}»',
    )
    expect(byKey(root, 'accept-c9').getAttribute('aria-label')).toMatch(
      /^\$& Can\$'.* önerisini kabul et$/,
    )
  })

  it('shows paragraph breaks as ¶ and clips long text', async () => {
    const long = 'a'.repeat(80)
    const { editor, root } = await mount(`<p>Bir</p>`, {
      track: { user: ADA, suggesting: true },
    })
    editor.commands.setTextSelection(4)
    editor.commands.insertContent(`<p>x</p><p>${long}</p>`)
    tab(root, 'suggestions').click()

    const text = root.querySelector('.ve-review-change')?.textContent ?? ''
    expect(text).toContain('¶')
    expect(text).not.toContain('\n')
    expect(text.endsWith('…»')).toBe(true)
    expect(text.length).toBeLessThan(70)
  })

  it('accepts and rejects a single change and all changes', async () => {
    const { editor, ui, root } = await mount(SEEDED)
    tab(root, 'suggestions').click()

    byKey(root, 'accept-c1').click()
    expect(editor.getHTML()).toContain('Bir xy iki')
    expect(changeCards(root).map((card) => card.dataset.change)).toEqual(['c2', 'c3'])

    byKey(root, 'reject-c2').click()
    expect(editor.getHTML()).toContain('iki bc üç')

    byKey(root, 'bulk-accept').click()
    ui.refresh()
    expect(editor.getHTML()).toBe('<p>Bir xy iki bc üç yeni</p>')
    expect(changeCards(root)).toHaveLength(0)
    expect(root.querySelector('[role="tabpanel"]:not([hidden]) .ve-empty')?.textContent).toBe(
      'Bekleyen öneri yok. Öneri modunu açıp metni düzenleyebilirsiniz.',
    )
    expect(byKey(root, 'bulk-accept').closest('[hidden]')).not.toBeNull()
  })

  it('rejects every change at once', async () => {
    const { editor, root } = await mount(SEEDED)
    tab(root, 'suggestions').click()

    byKey(root, 'bulk-reject').click()

    expect(editor.getHTML()).toBe('<p>Bir &nbsp;iki bc üç eski</p>')
  })

  it('hides accept and reject when suggestions are locked or there is no user', async () => {
    const locked = await mount(SEEDED, { track: { locked: true } })
    tab(locked.root, 'suggestions').click()
    expect(changeCards(locked.root)).toHaveLength(3)
    expect(locked.root.querySelector('[data-key^="accept-"]')).toBeNull()
    expect(locked.root.querySelector('[data-key^="reject-"]')).toBeNull()
    expect(byKey(locked.root, 'bulk-accept').closest('[hidden]')).not.toBeNull()

    const viewer = await mount(SEEDED, { panel: { user: null } })
    tab(viewer.root, 'suggestions').click()
    expect(changeCards(viewer.root)).toHaveLength(3)
    expect(viewer.root.querySelector('[data-key^="accept-"]')).toBeNull()
  })

  it('updates live when the document changes', async () => {
    const { editor, ui, root } = await mount('<p>Bir</p>', { track: { user: ADA } })
    tab(root, 'suggestions').click()
    expect(changeCards(root)).toHaveLength(0)

    editor.commands.setSuggesting(true)
    const { view } = editor as unknown as { view: TextView }
    view.dispatch(view.state.tr.insertText('!', 4))
    ui.refresh()

    expect(
      changeCards(root).map((card) => card.querySelector('.ve-review-change')?.textContent),
    ).toEqual(['Ekledi: «!»'])
  })

  it('sets the panel user as the change author on mount', async () => {
    const { editor } = await mount('<p>Bir</p>', { track: { user: BOB } })

    expect(editor.query.changeAuthor()).toEqual(ADA)
  })

  it('highlights the card under the cursor and moves the cursor on card click', async () => {
    const { editor, ui, root } = await mount(SEEDED)
    tab(root, 'suggestions').click()
    const c2 = editor.query.changes().find((change) => change.id === 'c2')

    editor.focus()
    editor.commands.setTextSelection((c2?.from ?? 0) + 1)
    ui.refresh()
    expect(root.querySelector('.ve-review-card.is-active')?.getAttribute('data-change')).toBe('c2')

    const c3 = changeCards(root)[2]
    c3?.querySelector<HTMLElement>('.ve-review-meta')?.click()
    const target = editor.query.changes().find((change) => change.id === 'c3')
    expect(editor.getSelection().from).toBe(target?.from)
    expect(root.querySelector('.ve-review-card.is-active')?.getAttribute('data-change')).toBe('c3')
    expect(root.querySelector('.ve-review-card.is-active')?.getAttribute('aria-current')).toBe(
      'true',
    )
  })

  it('rebuilds only the card whose change text changed', async () => {
    const { editor, ui, root } = await mount(SEEDED)
    tab(root, 'suggestions').click()
    const [first, second, third] = changeCards(root)
    const { view } = editor as unknown as { view: TextView }

    view.dispatch(view.state.tr.insertText('z', 6))
    ui.refresh()

    const cards = changeCards(root)
    expect(cards[0]).not.toBe(first)
    expect(cards[0]?.querySelector('.ve-review-change')?.textContent).toBe('Ekledi: «xzy»')
    expect(cards[1]).toBe(second)
    expect(cards[2]).toBe(third)
  })

  it('keeps focus on a refreshed card button', async () => {
    const { editor, ui, root } = await mount(SEEDED)
    tab(root, 'suggestions').click()
    byKey(root, 'accept-c1').focus()
    const { view } = editor as unknown as { view: TextView }

    view.dispatch(view.state.tr.insertText('z', 6))
    ui.refresh()

    expect(document.activeElement).toBe(byKey(root, 'accept-c1'))
    expect(changeCards(root)[0]?.contains(document.activeElement)).toBe(true)
  })
})

describe('review tabs', () => {
  it('shows Comments and Suggestions tabs with tab semantics', async () => {
    const { root } = await mount(SEEDED)
    const list = root.querySelector('[role="tablist"]')
    const comments = tab(root, 'comments')
    const suggestions = tab(root, 'suggestions')

    expect(root.querySelector('.ve-review')?.getAttribute('aria-label')).toBe('İnceleme')
    expect(list?.querySelectorAll('[role="tab"]')).toHaveLength(2)
    expect(comments.getAttribute('aria-selected')).toBe('true')
    expect(suggestions.getAttribute('aria-selected')).toBe('false')
    expect(suggestions.tabIndex).toBe(-1)
    expect(suggestions.textContent).toBe('Öneriler 3')
    const controlled = root.querySelector(`#${suggestions.getAttribute('aria-controls')}`)
    expect(controlled?.getAttribute('role')).toBe('tabpanel')
    expect(controlled?.getAttribute('aria-labelledby')).toBe(suggestions.id)
    expect((controlled as HTMLElement).hidden).toBe(true)
  })

  it('moves between tabs with the arrow, Home and End keys', async () => {
    const { root } = await mount(SEEDED)
    const press = (key: string): void => {
      root
        .querySelector('[role="tablist"]')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
    tab(root, 'comments').focus()

    press('ArrowRight')
    expect(tab(root, 'suggestions').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab(root, 'suggestions'))
    expect(changeCards(root)).toHaveLength(3)

    press('ArrowRight')
    expect(document.activeElement).toBe(tab(root, 'comments'))
    press('End')
    expect(document.activeElement).toBe(tab(root, 'suggestions'))
    press('Home')
    expect(tab(root, 'comments').getAttribute('aria-selected')).toBe('true')
    press('ArrowLeft')
    expect(tab(root, 'suggestions').getAttribute('aria-selected')).toBe('true')
  })

  it('shows no tabs with comments only', async () => {
    const { root } = await mount('<p>Bir</p>', { track: false })

    expect(root.querySelector('[role="tablist"]')).toBeNull()
    expect(root.querySelector('.ve-review-title')?.textContent).toBe('Yorumlar')
    expect(root.querySelector('.ve-review')?.getAttribute('aria-label')).toBe('Yorumlar')
  })

  it('shows no tabs when suggestions are turned off', async () => {
    const { root } = await mount(SEEDED, { panel: { suggestions: false } })

    expect(root.querySelector('[role="tablist"]')).toBeNull()
    expect(changeCards(root)).toHaveLength(0)
  })

  it('shows no tabs and no comment controls with suggestions only', async () => {
    const { root } = await mount(SEEDED, { comments: false })

    expect(root.querySelector('[role="tablist"]')).toBeNull()
    expect(root.querySelector('.ve-review')?.getAttribute('aria-label')).toBe('Öneriler')
    expect(root.querySelector('.ve-review-title')?.textContent).toBe('Öneriler')
    expect(byKey(root, 'add').hidden).toBe(true)
    expect(root.querySelector('.ve-segment')).toBeNull()
    expect(root.querySelector('[data-tool="addComment"]')).toBeNull()
    expect(changeCards(root)).toHaveLength(3)
  })
})

describe('suggest tool', () => {
  it('switches suggestion mode and reflects it with aria-pressed', async () => {
    const { editor, instance, tool, announce } = await mountPlugin('<p>Bir</p>')
    instance.update?.(false)
    expect(tool.getAttribute('aria-pressed')).toBe('false')
    expect(tool.getAttribute('aria-disabled')).toBe('false')

    instance.tools?.suggest?.(tool)

    expect(editor.query.isSuggesting()).toBe(true)
    expect(tool.getAttribute('aria-pressed')).toBe('true')
    expect(announce).toHaveBeenLastCalledWith('Öneri modu açık')
    instance.tools?.suggest?.(tool)
    expect(editor.query.isSuggesting()).toBe(false)
    expect(tool.getAttribute('aria-pressed')).toBe('false')
  })

  it('is disabled but still pressed when suggestions are locked', async () => {
    const { editor, instance, tool } = await mountPlugin('<p>Bir</p>', {
      track: { user: ADA, suggesting: true, locked: true },
    })
    instance.update?.(false)

    expect(tool.getAttribute('aria-pressed')).toBe('true')
    expect(tool.getAttribute('aria-disabled')).toBe('true')
    instance.tools?.suggest?.(tool)
    expect(editor.query.isSuggesting()).toBe(true)
  })

  it('puts a suggestion mode button on the real toolbar', async () => {
    const { editor, root } = await mount('<p>Bir</p>', { track: { user: ADA } })
    const tool = root.querySelector<HTMLButtonElement>('[data-tool="suggest"]')

    tool?.click()

    expect(tool?.getAttribute('aria-label')).toBe('Öneri modu')
    expect(editor.query.isSuggesting()).toBe(true)
    expect(tool?.getAttribute('aria-pressed')).toBe('true')
    expect(root.querySelector('.ve-sr[role="status"]')?.textContent).toBe('Öneri modu açık')
  })

  it('leaves the suggestion mode button off the toolbar for a viewer', async () => {
    const { root } = await mount('<p>Bir</p>', { panel: { user: null } })

    expect(root.querySelector('[data-tool="suggest"]')).toBeNull()
  })

  it('is not claimed without a user or without the extension', async () => {
    const viewer = await mountPlugin('<p>Bir</p>', { panel: { user: null } })
    expect(viewer.instance.tools?.suggest).toBeUndefined()

    const plain = await mountPlugin('<p>Bir</p>', { track: false })
    expect(plain.instance.tools?.suggest).toBeUndefined()
  })

  it('announces when suggestion mode refuses a change', async () => {
    const { editor, instance, announce, root } = await mountPlugin('<p>Bir</p>', {
      track: { user: ADA, suggesting: true },
    })
    instance.update?.(false)
    announce.mockClear()

    editor.commands.setTextSelection(1, 4)
    editor.commands.toggleBold()
    instance.update?.(false)

    expect(editor.query.suggestionRefusals()).toBe(1)
    expect(announce).toHaveBeenCalledWith(
      'Öneri modunda yalnızca metin değişiklikleri izlenir; biçimlendirme ve yapı değişiklikleri kapalı.',
    )
    expect(root.querySelector('.ve-review .ve-hint')?.textContent).toContain('biçimlendirme')
    announce.mockClear()
    instance.update?.(false)
    expect(announce).not.toHaveBeenCalled()
  })
})

describe('suggestions list with many changes', () => {
  const MANY = 200
  const manyChanges = `<p>${Array.from(
    { length: MANY },
    (_, index) => `w <ins ${attrs(`n${index}`, ADA)}>x${index}</ins>`,
  ).join(' ')}</p>`

  const scrollTo = async (root: HTMLElement, top: number): Promise<void> => {
    const track = root.querySelector<HTMLElement>('.ve-review-track') as HTMLElement
    track.getBoundingClientRect = () => new DOMRect(0, -top, 300, 0)
    root.querySelector('.ve-review')?.dispatchEvent(new Event('scroll'))
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
  }

  it('renders only a window of cards as a list with set size and position', async () => {
    const { root } = await mount(manyChanges)

    tab(root, 'suggestions').click()

    const cards = changeCards(root)
    const track = root.querySelector('.ve-review-track')
    expect(track?.getAttribute('role')).toBe('list')
    expect(cards.length).toBeGreaterThan(0)
    expect(cards.length).toBeLessThan(40)
    expect(cards[0]?.getAttribute('role')).toBe('listitem')
    expect(cards[0]?.getAttribute('aria-setsize')).toBe(String(MANY))
    expect(cards[1]?.getAttribute('aria-posinset')).toBe('2')
    expect(track?.lastElementChild?.getAttribute('aria-hidden')).toBe('true')
  })

  it('mounts the cards under the scroll position and keeps the focused card focused', async () => {
    const { root } = await mount(manyChanges)
    tab(root, 'suggestions').click()
    const focused = byKey(root, 'accept-n2')
    focused.focus()

    await scrollTo(root, 128 * 100)

    const ids = changeCards(root).map((card) => card.dataset.change)
    expect(ids).toContain('n100')
    expect(ids).toEqual(expect.arrayContaining(['n1', 'n2', 'n3']))
    expect(ids).not.toContain('n50')
    expect(document.activeElement).toBe(focused)
  })

  it('keeps the window and set size right after accepting a card far down', async () => {
    const { editor, root } = await mount(manyChanges)
    tab(root, 'suggestions').click()
    await scrollTo(root, 128 * 150)

    byKey(root, 'accept-n150').click()

    expect(editor.getHTML()).not.toContain('data-vive-change="n150"')
    expect(changeCards(root).map((card) => card.dataset.change)).toContain('n151')
    expect(changeCards(root)[0]?.getAttribute('aria-setsize')).toBe(String(MANY - 1))
  })

  it('updates the count and the list once typing pauses in a large document', async () => {
    const { editor, root } = await mount(manyChanges, { track: { user: ADA, suggesting: true } })
    tab(root, 'suggestions').click()
    editor.commands.setTextSelection(1)

    editor.commands.insertText('Yeni ')

    expect(tab(root, 'suggestions').textContent).toBe(`Öneriler ${MANY}`)
    await vi.waitFor(() =>
      expect(tab(root, 'suggestions').textContent).toBe(`Öneriler ${MANY + 1}`),
    )
    expect(changeCards(root)[0]?.querySelector('.ve-review-change')?.textContent).toBe(
      'Ekledi: «Yeni »',
    )
  })
})
