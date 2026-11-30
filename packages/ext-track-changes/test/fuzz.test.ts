import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import fc from 'fast-check'
import type { EditorView } from 'prosemirror-view'
import { afterEach, describe, expect, it } from 'vitest'
import { TrackChanges } from '../src/index.js'

const START =
  '<h2>Title</h2><p>alpha beta</p><ul><li><p>one</p></li><li><p>two</p></li></ul><p>gamma</p>'

type Operation =
  | { kind: 'type'; at: number; text: string }
  | { kind: 'delete'; at: number; size: number }
  | { kind: 'enter'; at: number }
  | { kind: 'join'; at: number }
  | { kind: 'author'; second: boolean }
  | { kind: 'insert'; at: number; list: boolean }

const operation: fc.Arbitrary<Operation> = fc.oneof(
  fc.record({
    kind: fc.constant('type' as const),
    at: fc.nat(),
    text: fc.string({
      unit: fc.constantFrom('a', 'b', ' ', 'ç', '漢'),
      minLength: 1,
      maxLength: 3,
    }),
  }),
  fc.record({
    kind: fc.constant('delete' as const),
    at: fc.nat(),
    size: fc.integer({ min: 1, max: 12 }),
  }),
  fc.record({ kind: fc.constant('enter' as const), at: fc.nat() }),
  fc.record({ kind: fc.constant('join' as const), at: fc.nat() }),
  fc.record({ kind: fc.constant('author' as const), second: fc.boolean() }),
  fc.record({ kind: fc.constant('insert' as const), at: fc.nat(), list: fc.boolean() }),
)

let editors: Editor[] = []

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

async function mount(): Promise<{ editor: Editor; view: EditorView }> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, {
    extensions: [
      ...basicExtensions,
      ...listExtensions,
      TrackChanges.configure({ user: { id: 'u1', name: 'Ada' }, suggesting: true }),
    ],
    content: START,
  })
  editors.push(editor)
  return { editor, view: (editor as unknown as { view: EditorView }).view }
}

function textPositions(view: EditorView): number[] {
  const positions: number[] = []
  view.state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      for (let offset = 0; offset <= node.content.size; offset++) positions.push(pos + 1 + offset)
      return false
    }
    return true
  })
  return positions
}

function run(editor: Editor, view: EditorView, op: Operation): void {
  if (op.kind === 'author') {
    editor.commands.setChangeAuthor(
      op.second ? { id: 'u2', name: 'Bora' } : { id: 'u1', name: 'Ada' },
    )
    return
  }
  const positions = textPositions(view)
  const at = positions[op.at % positions.length] as number
  if (op.kind === 'insert') {
    editor.commands.setTextSelection(at)
    editor.commands.insertContent(op.list ? '<ul><li><p>new</p></li></ul>' : '<p>new</p>')
  } else if (op.kind === 'type') {
    editor.commands.setTextSelection(at)
    view.dispatch(view.state.tr.insertText(op.text, at))
  } else if (op.kind === 'delete') {
    const end = positions[
      Math.min(positions.length - 1, (op.at % positions.length) + op.size)
    ] as number
    if (end > at) view.dispatch(view.state.tr.delete(at, end))
  } else {
    editor.commands.setTextSelection(at)
    const key = op.kind === 'enter' ? 'Enter' : 'Backspace'
    const $at = view.state.selection.$head
    if (op.kind === 'join' && $at.parentOffset !== 0) return
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    view.someProp('handleKeyDown', (handler) => handler(view, event))
  }
}

const FOUND: Operation[][] = [
  [
    { kind: 'insert', at: 264138526, list: true },
    { kind: 'enter', at: 167703104 },
    { kind: 'insert', at: 0, list: false },
    { kind: 'enter', at: 36729824 },
    { kind: 'type', at: 512146280, text: 'a' },
    { kind: 'insert', at: 1418381165, list: false },
  ],
  [
    { kind: 'insert', at: 264138526, list: true },
    { kind: 'enter', at: 165510469 },
    { kind: 'insert', at: 1298924466, list: true },
    { kind: 'enter', at: 36724094 },
    { kind: 'type', at: 364363713, text: 'a' },
    { kind: 'insert', at: 1415610890, list: false },
  ],
]

describe('suggestion invariants', () => {
  for (const [index, ops] of FOUND.entries())
    it(`reject all restores the document after found case ${index + 1}`, async () => {
      const { editor, view } = await mount()
      const original = view.state.doc
      for (const op of ops) run(editor, view, op)

      editor.commands.rejectAllChanges()

      expect(view.state.doc.eq(original)).toBe(true)
    })

  it('reject all always restores the original document', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(operation, { minLength: 1, maxLength: 12 }), async (ops) => {
        const { editor, view } = await mount()
        const original = view.state.doc
        for (const op of ops) run(editor, view, op)

        editor.commands.rejectAllChanges()

        expect(view.state.doc.eq(original)).toBe(true)
        editor.destroy()
        editors = editors.filter((item) => item !== editor)
      }),
      { numRuns: 300 },
    )
  }, 60_000)

  it('accept all leaves no pending change and a valid document', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(operation, { minLength: 1, maxLength: 12 }), async (ops) => {
        const { editor, view } = await mount()
        for (const op of ops) run(editor, view, op)

        editor.commands.acceptAllChanges()

        expect(editor.query.changes()).toEqual([])
        view.state.doc.check()
        editor.destroy()
        editors = editors.filter((item) => item !== editor)
      }),
      { numRuns: 300 },
    )
  }, 60_000)
})
