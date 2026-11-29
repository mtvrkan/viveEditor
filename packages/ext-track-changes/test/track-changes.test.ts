import { Editor, type Extension } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { CodeBlock } from '@viveeditor/ext-code-block'
import { Comments } from '@viveeditor/ext-comments'
import { listExtensions } from '@viveeditor/ext-list'
import type { EditorView } from 'prosemirror-view'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TrackChanges, type TrackChangesOptions } from '../src/index.js'

const ADA = { id: 'u1', name: 'Ada' }
const BORA = { id: 'u2', name: 'Bora' }
const TIME = '2026-11-20T10:00:00.000Z'

let editors: Editor[] = []

async function mount(
  content: string,
  options: Partial<TrackChangesOptions> = {},
  extra: readonly Extension[] = [],
): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, {
    extensions: [
      ...basicExtensions,
      ...listExtensions,
      ...extra,
      TrackChanges.configure({ user: ADA, suggesting: true, ...options }),
    ],
    content,
  })
  editors.push(editor)
  return editor
}

const viewOf = (editor: Editor): EditorView => (editor as unknown as { view: EditorView }).view

function press(editor: Editor, key: string): void {
  const view = viewOf(editor)
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  view.someProp('handleKeyDown', (handler) => handler(view, event))
}

function backspace(editor: Editor): void {
  const view = viewOf(editor)
  const { empty, $head, head } = view.state.selection
  if (!empty || $head.parentOffset === 0) press(editor, 'Backspace')
  else view.dispatch(view.state.tr.delete(head - 1, head))
}

function forwardDelete(editor: Editor): void {
  const view = viewOf(editor)
  const { empty, $head, head } = view.state.selection
  if (!empty || $head.parentOffset === $head.parent.content.size) press(editor, 'Delete')
  else view.dispatch(view.state.tr.delete(head, head + 1))
}

function type(editor: Editor, text: string): void {
  const view = viewOf(editor)
  for (const char of text) {
    const { from, to } = view.state.selection
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, char, () => view.state.tr.insertText(char, from, to)),
    )
    if (!handled) view.dispatch(view.state.tr.insertText(char, from, to))
  }
}

function paste(editor: Editor, html: string): void {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (kind: string) => (kind === 'text/html' ? html : ''),
      files: [],
      types: ['text/html'],
    },
  })
  editor.dom.dispatchEvent(event)
}

const ins = (id: string, text: string, user = ADA, time = TIME): string =>
  `<ins data-vive-change="${id}" data-author="${user.id}" data-name="${user.name}" data-time="${time}">${text}</ins>`
const del = (id: string, text: string, user = ADA, time = TIME): string =>
  `<del data-vive-change="${id}" data-author="${user.id}" data-name="${user.name}" data-time="${time}">${text}</del>`

const stable = (html: string): string =>
  html
    .replace(/data-vive-change="[A-Za-z0-9_-]+"/g, 'data-vive-change="ID"')
    .replace(/data-time="[^"]+"/g, 'data-time="T"')

beforeAll(() => {
  if (!('ClipboardEvent' in globalThis)) vi.stubGlobal('ClipboardEvent', class extends Event {})
})

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('typing while suggesting', () => {
  it('marks typed text as one insertion by the current user', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(2)

    type(editor, 'xy')

    expect(stable(editor.getHTML())).toBe(
      '<p>a<ins data-vive-change="ID" data-author="u1" data-name="Ada" data-time="T">xy</ins>b</p>',
    )
    expect(editor.query.changes()).toMatchObject([
      { kind: 'insert', author: 'u1', name: 'Ada', inserted: 'xy', deleted: '', from: 2, to: 4 },
    ])
  })

  it('keeps editing untracked while suggesting is off', async () => {
    const editor = await mount('<p>ab</p>', { suggesting: false })
    editor.commands.setTextSelection(2)

    type(editor, 'x')

    expect(editor.getHTML()).toBe('<p>axb</p>')
  })

  it('types plain text inside another person’s suggestion while suggesting is off', async () => {
    const editor = await mount(`<p>a${ins('b1', 'xyz', BORA)}b</p>`, { suggesting: false })
    editor.commands.setTextSelection(4)

    type(editor, 'Q')

    expect(editor.getText()).toBe('axyQzb')
    expect(editor.query.changes().map((change) => change.inserted)).toEqual(['xyz'])
    expect(editor.getHTML()).toContain('xy</ins>Q<ins')
  })

  it('keeps your own suggestion around what you type inside it while suggesting is off', async () => {
    const editor = await mount(`<p>a${ins('a1', 'xyz')}b</p>`, { suggesting: false })
    editor.commands.setTextSelection(4)

    type(editor, 'Q')

    expect(editor.query.changes().map((change) => change.inserted)).toEqual(['xyQz'])
  })

  it('types Markdown shortcut characters plainly instead of losing them', async () => {
    const editor = await mount('<p></p>')
    editor.commands.setTextSelection(1)

    type(editor, '# a')

    expect(editor.getText()).toBe('# a')
    expect(editor.getHTML().startsWith('<p>')).toBe(true)
  })

  it('does not track content loaded with setContent', async () => {
    const editor = await mount('<p>ab</p>')

    editor.setContent('<p>new</p>')

    expect(editor.query.changes()).toEqual([])
  })
})

function rewrite(editor: Editor, from: number, to: number, text: string): void {
  const view = viewOf(editor)
  const marks = view.state.doc.resolve(from + 1).marks()
  view.dispatch(view.state.tr.replaceWith(from, to, view.state.schema.text(text, marks)))
}

describe('text the browser rewrites from the page', () => {
  it('keeps one suggestion when the last typed letter comes back with the next one', async () => {
    const editor = await mount(`<p>a${ins('c1', 'Ek b')}</p>`)

    rewrite(editor, 5, 6, 'bö')

    expect(editor.getText()).toBe('aEk bö')
    expect(editor.query.changes().map((change) => [change.id, change.inserted])).toEqual([
      ['c1', 'Ek bö'],
    ])
  })

  it('adds only the new letter inside another person’s suggestion', async () => {
    const editor = await mount(`<p>${ins('b1', 'Ek bölüm', BORA)}</p>`)

    rewrite(editor, 2, 3, 'kY')

    expect(editor.getText()).toBe('EkY bölüm')
    expect(editor.query.changes().map((change) => [change.author, change.inserted])).toEqual([
      ['u2', 'Ek bölüm'],
      ['u1', 'Y'],
    ])
  })

  it('still records a real replacement the browser sends as one rewrite', async () => {
    const editor = await mount('<p>abcd</p>')

    rewrite(editor, 2, 4, 'bX')

    expect(editor.getText()).toBe('abcXd')
    expect(editor.query.changes()).toMatchObject([{ kind: 'replace', deleted: 'c', inserted: 'X' }])
  })
})

describe('deleting while suggesting', () => {
  it('keeps backspaced text as a deletion and moves the cursor before it', async () => {
    const editor = await mount('<p>abc</p>')
    editor.commands.setTextSelection(4)

    backspace(editor)
    backspace(editor)

    expect(editor.getText()).toBe('abc')
    expect(editor.query.changes()).toMatchObject([
      { kind: 'delete', deleted: 'bc', from: 2, to: 4 },
    ])
    expect(viewOf(editor).state.selection.head).toBe(2)
  })

  it('moves the cursor after text removed with the Delete key', async () => {
    const editor = await mount('<p>abc</p>')
    editor.commands.setTextSelection(1)

    forwardDelete(editor)

    expect(editor.query.changes()).toMatchObject([{ kind: 'delete', deleted: 'a' }])
    expect(viewOf(editor).state.selection.head).toBe(2)
  })

  it('really removes text the same person suggested', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(2)
    type(editor, 'xy')

    backspace(editor)

    expect(editor.getText()).toBe('axb')
    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', inserted: 'x' }])
  })

  it('marks a deletion over another person’s insertion instead of removing it', async () => {
    const editor = await mount(`<p>a${ins('b1', 'xy', BORA)}b</p>`)
    editor.commands.setTextSelection(4)

    backspace(editor)

    expect(editor.getText()).toBe('axyb')
    expect(editor.query.changes().map((change) => change.kind)).toEqual(['insert', 'delete'])
  })

  it('records typing over a selection as one replacement', async () => {
    const editor = await mount('<p>abcd</p>')
    editor.commands.setTextSelection(2, 4)

    type(editor, 'X')

    expect(editor.getText()).toBe('abcXd')
    const [change] = editor.query.changes()
    expect(change).toMatchObject({ kind: 'replace', deleted: 'bc', inserted: 'X' })
    expect(viewOf(editor).state.selection.head).toBe(5)
  })
})

describe('paragraph breaks', () => {
  it('records Enter as an inserted break that reject joins back', async () => {
    const editor = await mount('<p>abcd</p>')
    editor.commands.setTextSelection(3)
    press(editor, 'Enter')
    expect(stable(editor.getHTML())).toBe(
      '<p>ab</p><p data-vive-break="insert" data-vive-change="ID" data-author="u1" data-name="Ada" data-time="T">cd</p>',
    )
    const [change] = editor.query.changes()

    editor.commands.rejectChange(change?.id as string)

    expect(editor.getHTML()).toBe('<p>abcd</p>')
  })

  it('clears someone else’s block change on the empty block made by a split at its start', async () => {
    const bora = `data-vive-break="insert" data-vive-change="c1" data-author="${BORA.id}" data-name="${BORA.name}" data-time="${TIME}"`
    const own =
      'data-vive-break="insert" data-vive-change="ID" data-author="u1" data-name="Ada" data-time="T"'
    const plain = await mount(`<p>ab</p><p ${bora}>cd</p>`, { suggesting: false })
    const suggesting = await mount(`<p>ab</p><p ${bora}>cd</p>`)
    const emptied = await mount(`<p>ab</p><p ${bora}>cd</p>`, { suggesting: false })
    for (const editor of [plain, suggesting]) {
      editor.commands.setTextSelection(5)
      press(editor, 'Enter')
    }
    viewOf(emptied).dispatch(viewOf(emptied).state.tr.delete(5, 7))

    expect(stable(plain.getHTML())).toBe(`<p>ab</p><p></p><p ${stable(bora)}>cd</p>`)
    expect(stable(suggesting.getHTML())).toBe(`<p>ab</p><p ${own}></p><p ${stable(bora)}>cd</p>`)
    expect(stable(emptied.getHTML())).toBe(`<p>ab</p><p ${stable(bora)}></p>`)
  })

  it('keeps someone else’s block change on an empty block when a new block lands after it', async () => {
    const bora = `data-vive-break="insert" data-vive-change="c1" data-author="${BORA.id}" data-name="${BORA.name}" data-time="${TIME}"`
    const own =
      'data-vive-break="insert" data-vive-change="ID" data-author="u1" data-name="Ada" data-time="T"'
    const editor = await mount(`<p>ab</p><p ${bora}></p>`)
    const view = viewOf(editor)
    const { schema } = view.state

    view.dispatch(view.state.tr.insert(6, schema.node('paragraph', null, schema.text('xy'))))

    expect(stable(editor.getHTML())).toBe(
      `<p>ab</p><p ${stable(bora)}></p><p ${own}><ins ${own.slice(25)}>xy</ins></p>`,
    )
  })

  it('accepting an inserted break keeps both paragraphs', async () => {
    const editor = await mount('<p>abcd</p>')
    editor.commands.setTextSelection(3)
    press(editor, 'Enter')

    editor.commands.acceptAllChanges()

    expect(editor.getHTML()).toBe('<p>ab</p><p>cd</p>')
  })

  it('records Backspace at a paragraph start as a deleted break', async () => {
    const editor = await mount('<h2>ab</h2><p>cd</p>')
    editor.commands.setTextSelection(5)

    backspace(editor)

    expect(stable(editor.getHTML())).toBe(
      '<h2>ab</h2><p data-vive-break="delete" data-vive-change="ID" data-author="u1" data-name="Ada" data-time="T">cd</p>',
    )
    expect(viewOf(editor).state.selection.head).toBe(3)
    editor.commands.acceptAllChanges()
    expect(editor.getHTML()).toBe('<h2>abcd</h2>')
  })

  it('rejecting a deleted break keeps both paragraphs', async () => {
    const editor = await mount('<p>ab</p><p>cd</p>')
    editor.commands.setTextSelection(5)
    backspace(editor)

    editor.commands.rejectAllChanges()

    expect(editor.getHTML()).toBe('<p>ab</p><p>cd</p>')
  })

  it('really joins a break the same person just inserted', async () => {
    const editor = await mount('<p>abcd</p>')
    editor.commands.setTextSelection(3)
    press(editor, 'Enter')

    backspace(editor)

    expect(editor.getHTML()).toBe('<p>abcd</p>')
    expect(editor.query.changes()).toEqual([])
  })

  it('tracks a split list item and restores the single item on reject', async () => {
    const editor = await mount('<ul><li><p>abcd</p></li></ul>')
    editor.commands.setTextSelection(5)
    press(editor, 'Enter')
    expect(viewOf(editor).state.doc.firstChild?.childCount).toBe(2)

    editor.commands.rejectAllChanges()

    expect(editor.getHTML()).toBe('<ul><li><p>abcd</p></li></ul>')
  })

  it('removes pasted paragraphs again on reject', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(2)

    paste(editor, '<p>x</p><p>y</p>')
    const pasted = editor.getText()
    editor.commands.rejectAllChanges()

    expect(pasted).toContain('x')
    expect(editor.getHTML()).toBe('<p>ab</p>')
  })

  it('deletes a range across paragraphs as text plus a deleted break', async () => {
    const editor = await mount('<p>ab</p><p>cd</p>')
    editor.commands.setTextSelection(2, 6)

    backspace(editor)
    const kinds = editor.query.changes().map((change) => [change.kind, change.deleted])
    editor.commands.acceptAllChanges()

    expect(kinds).toEqual([['delete', 'b\nc']])
    expect(editor.getHTML()).toBe('<p>ad</p>')
  })
})

describe('refused edits', () => {
  it('refuses formatting while suggesting and counts the refusal', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(1, 3)

    editor.commands.toggleBold()

    expect(editor.getHTML()).toBe('<p>ab</p>')
    expect(editor.query.suggestionRefusals()).toBe(1)
  })

  it('refuses typing in a code block, which cannot hold suggestions', async () => {
    const editor = await mount('<pre><code>ab</code></pre>', {}, [CodeBlock])
    editor.commands.setTextSelection(2)

    type(editor, 'x')

    expect(editor.getText()).toBe('ab')
  })

  it('still lets people add comments while suggesting', async () => {
    const editor = await mount('<p>ab</p>', {}, [Comments])
    editor.commands.setTextSelection(1, 3)

    const added = editor.commands.addComment('c1')

    expect(added).toBe(true)
    expect(editor.getHTML()).toBe('<p><span data-vive-comment="c1">ab</span></p>')
  })
})

describe('accept and reject', () => {
  it('accepts one change and leaves the others pending', async () => {
    const editor = await mount(`<p>${ins('a1', 'new')} ${del('d1', 'old')}</p>`)

    editor.commands.acceptChange('a1')

    expect(editor.getHTML()).toBe(`<p>new ${del('d1', 'old')}</p>`)
  })

  it('rejects every change at once and undoes it as one step', async () => {
    const editor = await mount(`<p>${ins('a1', 'new')} ${del('d1', 'old')}</p>`)
    const before = editor.getHTML()

    editor.commands.rejectAllChanges()
    const rejected = editor.getHTML()
    editor.commands.undo()

    expect(rejected).toBe('<p>&nbsp;old</p>')
    expect(editor.getHTML()).toBe(before)
  })

  it('returns false for an unknown or invalid id', async () => {
    const editor = await mount('<p>ab</p>')

    const result = [editor.commands.acceptChange('missing'), editor.commands.rejectChange('bad id')]

    expect(result).toEqual([false, false])
  })
})

describe('inserted documents', () => {
  it('tracks content inserted by a command as the current author', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(3)

    editor.commands.insertContent(`<p>x${ins('w1', 'y', BORA)}</p>`)

    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', name: 'Ada' }])
    expect(viewOf(editor).state.doc.textContent).toBe('abxy')
  })

  it('tracks an inserted list and removes it again on reject', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(3)

    editor.commands.insertContent('<ul><li><p>x</p></li></ul>')
    const suggested = editor.getHTML()
    editor.commands.rejectAllChanges()

    expect(suggested).toContain('<ul>')
    expect(editor.getHTML()).toBe('<p>ab</p>')
  })

  it('accepts an inserted list', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(3)

    editor.commands.insertContent('<ul><li><p>x</p></li></ul>')
    editor.commands.acceptAllChanges()

    expect(editor.getHTML()).toBe('<p>ab</p><ul><li><p>x</p></li></ul>')
    expect(editor.query.changes()).toEqual([])
  })
})

describe('modes and authors', () => {
  it('cannot start suggesting without a user', async () => {
    const editor = await mount('<p>ab</p>', { user: null, suggesting: false })

    const started = editor.commands.setSuggesting(true)

    expect([started, editor.query.isSuggesting()]).toEqual([false, false])
  })

  it('keeps a locked editor in suggesting mode and refuses accept and reject', async () => {
    const editor = await mount(`<p>${ins('a1', 'x')}</p>`, { locked: true })

    const result = [
      editor.commands.setSuggesting(false),
      editor.commands.acceptAllChanges(),
      editor.commands.rejectChange('a1'),
      editor.commands.setChangeAuthor(null),
    ]

    expect(result).toEqual([false, false, false, false])
    expect(editor.query.isSuggesting()).toBe(true)
  })

  it('starts a locked editor in suggesting mode even when suggesting is off', async () => {
    const editor = await mount('<p>ab</p>', { locked: true, suggesting: false })
    editor.commands.setTextSelection(3)

    type(editor, 'x')

    expect(editor.query.isSuggesting()).toBe(true)
    expect(editor.query.changes().map((change) => change.kind)).toEqual(['insert'])
  })

  it('refuses text edits in a locked editor without a user', async () => {
    const editor = await mount('<p>ab</p>', { locked: true, user: null })
    editor.commands.setTextSelection(3)

    type(editor, 'x')
    editor.commands.setChangeAuthor(BORA)
    type(editor, 'y')

    expect(editor.query.suggestionRefusals()).toBe(1)
    expect(viewOf(editor).state.doc.textContent).toBe('aby')
    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', name: 'Bora', inserted: 'y' }])
  })

  it('switches the author for later suggestions', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setChangeAuthor(BORA)
    editor.commands.setTextSelection(3)

    type(editor, 'x')

    expect(editor.query.changes()[0]).toMatchObject({ author: 'u2', name: 'Bora' })
  })

  it('refuses an author with an invalid name', async () => {
    const editor = await mount('<p>ab</p>')

    const result = editor.commands.setChangeAuthor({ id: 'u3', name: 'a‮b' })

    expect(result).toBe(false)
  })

  it('lists the changes under the cursor', async () => {
    const editor = await mount(`<p>${ins('a1', 'xy')}z</p>`)
    editor.commands.setTextSelection(2)

    const ids = editor.query.changesAt()

    expect(ids).toEqual(['a1'])
  })
})

describe('HTML and JSON', () => {
  it('parses suggestions from HTML and keeps plain del as strike', async () => {
    const editor = await mount(`<p>${ins('a1', 'x')}<del>y</del></p>`, { suggesting: false })

    const html = editor.getHTML()

    expect(html).toBe(`<p>${ins('a1', 'x')}<s>y</s></p>`)
  })

  it('drops insertions with invalid attributes and ignores invalid break markup', async () => {
    const bad =
      '<ins data-vive-change="a1" data-author="u1" data-name="Ada" data-time="2026-02-30T10:00:00Z">x</ins>'
    const editor = await mount(
      `<p>${bad}<p data-vive-break="insert" data-vive-change="a 2">y</p></p>`,
      {
        suggesting: false,
      },
    )

    const changes = editor.query.changes()

    expect(changes).toEqual([])
    expect(editor.getText()).not.toContain('x')
    expect(editor.getText()).toContain('y')
  })

  it('drops an insertion with an invalid change from JSON together with its text', async () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [
                { type: 'insertion', attrs: { id: 'a1', author: 'u1', name: 'Ada', time: 'now' } },
              ],
            },
          ],
        },
      ],
    }

    const editor = await mount(content as unknown as string)

    expect(editor.getHTML()).toBe('<p></p>')
    expect(editor.query.changes()).toEqual([])
  })

  it('strips pending suggestions from pasted HTML', async () => {
    const editor = await mount('<p>ab</p>', { suggesting: false })
    editor.commands.setTextSelection(2)

    paste(editor, `<p>${ins('zz', 'x')}${del('yy', 'y')}</p>`)

    expect(editor.getHTML()).toBe('<p>axyb</p>')
  })
})

describe('composition', () => {
  it('marks text typed with an input method after the composition ends', async () => {
    vi.useFakeTimers()
    const editor = await mount('<p>ab</p>')
    const view = viewOf(editor)
    view.dispatch(view.state.tr.insertText('漢', 2).setMeta('composition', 1))
    view.dispatch(view.state.tr.insertText('字', 3).setMeta('composition', 1))
    const during = editor.query.changes().length

    view.dom.dispatchEvent(new Event('compositionend'))
    vi.advanceTimersByTime(100)

    expect(during).toBe(0)
    expect(editor.getText()).toBe('a漢字b')
    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', inserted: '漢字' }])
  })

  it('marks composed text at once with commitSuggestions before the composition ends', async () => {
    const editor = await mount('<p>ab</p>')
    const view = viewOf(editor)
    view.dispatch(view.state.tr.insertText('漢', 2).setMeta('composition', 1))

    const committed = editor.commands.commitSuggestions()

    expect(committed).toBe(true)
    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', inserted: '漢' }])
    expect(editor.commands.commitSuggestions()).toBe(false)
  })

  it('adds composed text to the typist’s own suggestion it follows', async () => {
    vi.useFakeTimers()
    const editor = await mount('<p>ab</p>')
    const view = viewOf(editor)
    view.dispatch(view.state.tr.insertText('x', 2))
    view.dispatch(view.state.tr.insertText('ö', 3).setMeta('composition', 1))

    view.dom.dispatchEvent(new Event('compositionend'))
    vi.advanceTimersByTime(100)
    view.dispatch(view.state.tr.insertText('y', 4))

    expect(editor.getText()).toBe('axöyb')
    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', inserted: 'xöy' }])
  })

  it('keeps composed text apart from someone else’s suggestion next to it', async () => {
    vi.useFakeTimers()
    const editor = await mount(`<p>a${ins('zz', 'x', BORA)}b</p>`)
    const view = viewOf(editor)
    view.dispatch(view.state.tr.insertText('ö', 3).setMeta('composition', 1))

    view.dom.dispatchEvent(new Event('compositionend'))
    vi.advanceTimersByTime(100)

    expect(editor.query.changes().map((change) => [change.author, change.inserted])).toEqual([
      ['u2', 'x'],
      ['u1', 'ö'],
    ])
  })

  it('marks composed text when the editor loses focus', async () => {
    const editor = await mount('<p>ab</p>')
    const view = viewOf(editor)
    view.dispatch(view.state.tr.insertText('字', 2).setMeta('composition', 1))

    view.dom.dispatchEvent(new FocusEvent('blur'))

    expect(editor.query.changes()).toMatchObject([{ kind: 'insert', inserted: '字' }])
  })
})
