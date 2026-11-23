import { defineExtension, Editor, getMarkType, isAnnotationMark } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { formatExtensions } from '../src/index.js'

const Note = defineExtension({
  name: 'note',
  defaultOptions: {},
  marks: () => ({
    note: {
      attrs: { id: {} },
      group: 'annotation',
      excludes: '',
      inclusive: false,
      parseDOM: [
        { tag: 'span[data-note]', getAttrs: (node) => ({ id: node.getAttribute('data-note') }) },
      ],
      toDOM: (mark) => ['span', { 'data-note': String(mark.attrs.id) }, 0],
    },
  }),
})

let editors: Editor[] = []

async function mount(content: string): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, {
    extensions: [...basicExtensions, ...formatExtensions, Note],
    content,
  })
  editors.push(editor)
  return editor
}

async function paint(editor: Editor, from: number, to: number): Promise<void> {
  const fire = (type: string): void => {
    editor.dom.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  }
  fire('mousedown')
  editor.commands.setTextSelection(from, to)
  fire('mouseup')
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeAll(() => {
  document.elementFromPoint ??= () => null
})

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

describe('annotation marks', () => {
  it('survive clearing the formatting of the selection', async () => {
    const editor = await mount('<p><strong><span data-note="a1">not</span></strong> düz</p>')
    editor.commands.selectAll()

    editor.commands.clearFormatting()

    expect(editor.getHTML()).toBe('<p><span data-note="a1">not</span> düz</p>')
  })

  it('are neither copied nor removed by the format painter', async () => {
    const editor = await mount(
      '<p><em><span data-note="a1">kaynak</span></em> <span data-note="b2">hedef</span></p>',
    )
    editor.commands.setTextSelection(1, 7)
    editor.commands.copyFormat()

    await paint(editor, 8, 13)

    expect(editor.getHTML()).toBe(
      '<p><em><span data-note="a1">kaynak</span></em> <em><span data-note="b2">hedef</span></em></p>',
    )
  })

  it('are recognised by their mark group', async () => {
    const editor = await mount('<p>x</p>')

    expect(isAnnotationMark(getMarkType(editor.schema, 'note'))).toBe(true)
    expect(isAnnotationMark(getMarkType(editor.schema, 'bold'))).toBe(false)
  })
})
