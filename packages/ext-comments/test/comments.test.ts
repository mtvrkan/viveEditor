import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import type { EditorView } from 'prosemirror-view'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Comments } from '../src/index.js'

let editors: Editor[] = []

async function mount(content: string): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, {
    extensions: [...basicExtensions, Comments],
    content,
  })
  editors.push(editor)
  return editor
}

function paste(editor: Editor, html: string): void {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/html' ? html : ''),
      files: [],
      types: ['text/html'],
    },
  })
  editor.dom.dispatchEvent(event)
}

beforeAll(() => {
  if (!('ClipboardEvent' in globalThis)) vi.stubGlobal('ClipboardEvent', class extends Event {})
})

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

describe('comment marks', () => {
  it('keep valid anchors from HTML and drop invalid ids but keep their text', async () => {
    const editor = await mount(
      '<p><span data-vive-comment="c1">bir</span> <span data-vive-comment="bad id">iki</span> <span data-vive-comment="">üç</span></p>',
    )

    expect(editor.getHTML()).toBe('<p><span data-vive-comment="c1">bir</span> iki üç</p>')
  })

  it('drop a comment anchor whose id is not valid and keep its text', async () => {
    const element = document.createElement('div')
    document.body.append(element)
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'comment', attrs: { id: '"><img src=x onerror=alert(1)>' } }],
            },
          ],
        },
      ],
    }

    const editor = await Editor.create(element, {
      extensions: [...basicExtensions, Comments],
      content,
    })

    expect(editor.getHTML()).toBe('<p>x</p>')
    editor.destroy()
  })

  it('let comments overlap and keep each id separate', async () => {
    const editor = await mount('<p>abcdef</p>')
    editor.commands.setTextSelection(1, 5)
    expect(editor.commands.addComment('a')).toBe(true)
    editor.commands.setTextSelection(3, 7)
    expect(editor.commands.addComment('b')).toBe(true)

    expect(editor.query.comments()).toEqual([
      { id: 'a', from: 1, to: 5, text: 'abcd' },
      { id: 'b', from: 3, to: 7, text: 'cdef' },
    ])
    editor.commands.setTextSelection(4)
    expect(editor.query.commentsAt()).toEqual(['a', 'b'])
  })

  it('refuse an empty selection or an invalid id', async () => {
    const editor = await mount('<p>abc</p>')
    editor.commands.setTextSelection(2)
    expect(editor.commands.addComment('a')).toBe(false)
    editor.commands.setTextSelection(1, 3)
    expect(editor.commands.addComment('a b')).toBe(false)
    expect(editor.commands.addComment('x'.repeat(65))).toBe(false)
    expect(editor.getHTML()).toBe('<p>abc</p>')
  })

  it('do not grow when typing right after the anchor', async () => {
    const editor = await mount('<p>ab</p>')
    editor.commands.setTextSelection(1, 3)
    editor.commands.addComment('a')
    editor.commands.setTextSelection(3)

    const view = (editor as unknown as { view: EditorView }).view
    view.dispatch(view.state.tr.insertText('c'))

    expect(editor.getHTML()).toBe('<p><span data-vive-comment="a">ab</span>c</p>')
  })

  it('remove every piece of one comment and leave the others', async () => {
    const editor = await mount(
      '<p><span data-vive-comment="a">bir</span> <span data-vive-comment="b">iki</span> <span data-vive-comment="a">üç</span></p>',
    )

    expect(editor.commands.removeComment('a')).toBe(true)

    expect(editor.getHTML()).toBe('<p>bir <span data-vive-comment="b">iki</span> üç</p>')
    expect(editor.commands.removeComment('a')).toBe(false)
  })

  it('report one anchor per comment spanning all of its pieces', async () => {
    const editor = await mount(
      '<p><span data-vive-comment="a">bir</span> iki</p><p><span data-vive-comment="a">üç</span></p>',
    )

    expect(editor.query.comments()).toEqual([{ id: 'a', from: 1, to: 12, text: 'birüç' }])
  })

  it('highlight the active comment without adding an undo step', async () => {
    const editor = await mount('<p><span data-vive-comment="a">bir</span> iki</p>')

    expect(editor.commands.setActiveComment('a')).toBe(true)

    expect(editor.query.activeComment()).toBe('a')
    expect(editor.dom.querySelector('.vive-comment-active')?.textContent).toBe('bir')
    expect(editor.can.undo()).toBe(false)
    expect(editor.commands.setActiveComment('a')).toBe(false)
    editor.commands.setActiveComment(null)
    expect(editor.dom.querySelector('.vive-comment-active')).toBeNull()
  })

  it('strip comment anchors from pasted content', async () => {
    const editor = await mount('<p>x</p>')
    editor.commands.setTextSelection(2)

    paste(editor, '<p><span data-vive-comment="forged">yapıştır</span></p>')

    expect(editor.getHTML()).toBe('<p>xyapıştır</p>')
  })

  it('undo adding a comment in one step', async () => {
    const editor = await mount('<p>abc</p>')
    editor.commands.setTextSelection(1, 4)
    editor.commands.addComment('a')

    editor.commands.undo()

    expect(editor.getHTML()).toBe('<p>abc</p>')
  })
})
