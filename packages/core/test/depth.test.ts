import fc from 'fast-check'
import { wrapIn } from 'prosemirror-commands'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { type Command, TextSelection, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defineExtension,
  Editor,
  type EditorOptions,
  getNodeType,
  type JSONContent,
  limitDepth,
  MAX_EDIT_DEPTH,
  REMOTE_META,
  ViveEditorError,
} from '../src/index.js'
import { TestMarks } from './fixtures.js'

declare module '../src/extension.js' {
  interface CommandRegistry {
    wrapQuote: () => Command
    limitedQuote: () => Command
  }
}

const REMOTE_ORIGIN = 'depthTestRemote'

const Blocks = defineExtension({
  name: 'depth-blocks',
  defaultOptions: {},
  nodes: () => ({
    blockquote: {
      group: 'block',
      content: 'block+',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    bulletList: {
      group: 'block',
      content: 'listItem+',
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
    },
    listItem: {
      content: 'paragraph block*',
      defining: true,
      parseDOM: [{ tag: 'li' }],
      toDOM: () => ['li', 0],
    },
    table: {
      group: 'block',
      content: 'tableRow+',
      isolating: true,
      parseDOM: [{ tag: 'table' }],
      toDOM: () => ['table', ['tbody', 0]],
    },
    tableRow: {
      content: 'tableCell+',
      parseDOM: [{ tag: 'tr' }],
      toDOM: () => ['tr', 0],
    },
    tableCell: {
      content: 'block+',
      isolating: true,
      parseDOM: [{ tag: 'td' }],
      toDOM: () => ['td', 0],
    },
  }),
  commands: ({ schema }) => ({
    wrapQuote: () => wrapIn(getNodeType(schema, 'blockquote')),
    limitedQuote: () => limitDepth(wrapIn(getNodeType(schema, 'blockquote'))),
  }),
  isRemoteTransaction: (transaction) => transaction.getMeta(REMOTE_ORIGIN) === true,
})

let editors: Editor[] = []

async function mount(options: EditorOptions = {}): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, { extensions: [Blocks, TestMarks], ...options })
  editors.push(editor)
  return editor
}

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

const viewOf = (editor: Editor): EditorView => (editor as unknown as { view: EditorView }).view

const docOf = (editor: Editor): ProseMirrorNode => viewOf(editor).state.doc

function dispatch(editor: Editor, build: (transaction: Transaction) => Transaction): void {
  const view = viewOf(editor)
  view.dispatch(build(view.state.tr))
}

function deepest(node: ProseMirrorNode, depth = 0): number {
  if (node.isLeaf) return depth
  let found = depth + 1
  node.forEach((child) => {
    found = Math.max(found, deepest(child, depth + 1))
  })
  return found
}

const paragraph = (text = 'x'): JSONContent => ({
  type: 'paragraph',
  content: text ? [{ type: 'text', text }] : [],
})

function quotes(levels: number, text = 'x'): JSONContent {
  let node = paragraph(text)
  for (let level = 0; level < levels; level++) node = { type: 'blockquote', content: [node] }
  return node
}

function list(levels: number): JSONContent {
  const item = (level: number): JSONContent => ({
    type: 'listItem',
    content: [paragraph(`item${level}`), ...(level < levels ? [list(levels - level)] : [])],
  })
  if (levels <= 0) return paragraph()
  return { type: 'bulletList', content: [item(1)] }
}

const table = (inner: JSONContent): JSONContent => ({
  type: 'table',
  content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [inner] }] }],
})

const docWith = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

function htmlList(levels: number): string {
  let html = ''
  for (let level = levels; level >= 1; level--)
    html = `<ul><li><p>item${level}</p>${html}</li></ul>`
  return html
}

const items = (levels: number): string[] =>
  Array.from({ length: levels }, (_, index) => `item${index + 1}`)

function paste(editor: Editor, html: string): void {
  viewOf(editor).pasteHTML(html, new Event('paste', { cancelable: true }) as ClipboardEvent)
}

const lines = (editor: Editor): string[] => editor.getText().split('\n').filter(Boolean)

function selectDeepestText(editor: Editor): void {
  const doc = docOf(editor)
  let target = 1
  let level = -1
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const depth = doc.resolve(pos + 1).depth
    if (depth > level) {
      level = depth
      target = pos + 1 + Math.min(1, node.content.size)
    }
    return false
  })
  dispatch(editor, (transaction) =>
    transaction.setSelection(TextSelection.create(transaction.doc, target)),
  )
}

function tooDeepErrors(editor: Editor): unknown[] {
  const errors: unknown[] = []
  editor.on('error', ({ error }) => errors.push(error))
  return errors
}

const isTooDeep = (error: unknown): boolean =>
  error instanceof ViveEditorError && error.code === 'TOO_DEEP'

describe('editing depth limit', () => {
  it.each([
    ['blockquotes', quotes(30), quotes(31)],
    ['lists', list(15), list(16)],
    ['a table', table(quotes(27)), table(quotes(28))],
  ])('accepts %s reaching the limit and refuses one level more', async (_name, fits, over) => {
    const editor = await mount({ content: '<p>a</p>' })
    const insert = (node: JSONContent): void =>
      dispatch(editor, (transaction) =>
        transaction.insert(transaction.doc.content.size, editor.schema.nodeFromJSON(node)),
      )

    insert(fits)
    const accepted = deepest(docOf(editor))
    insert(over)

    expect([accepted, deepest(docOf(editor))]).toEqual([MAX_EDIT_DEPTH, MAX_EDIT_DEPTH])
  })

  it('refuses a local wrap past the limit and reports TOO_DEEP', async () => {
    const editor = await mount({ content: docWith(quotes(30)) })
    const errors = tooDeepErrors(editor)
    selectDeepestText(editor)
    const before = editor.getJSON()

    editor.commands.wrapQuote()

    expect([editor.getJSON(), errors.length, isTooDeep(errors[0])]).toEqual([before, 1, true])
  })

  it('lets a wrap that reaches the limit through', async () => {
    const editor = await mount({ content: docWith(quotes(29)) })
    selectDeepestText(editor)

    const wrapped = editor.commands.wrapQuote()

    expect([wrapped, deepest(docOf(editor))]).toEqual([true, MAX_EDIT_DEPTH])
  })

  it('answers false from a limited command at the limit without reporting an error', async () => {
    const editor = await mount({ content: docWith(quotes(30)) })
    const errors = tooDeepErrors(editor)
    selectDeepestText(editor)

    const result = [editor.can.limitedQuote(), editor.commands.limitedQuote(), errors.length]

    expect(result).toEqual([false, false, 0])
  })

  it('answers true from a limited command below the limit', async () => {
    const editor = await mount({ content: docWith(quotes(29)) })
    selectDeepestText(editor)

    const result = [editor.can.limitedQuote(), editor.commands.limitedQuote()]

    expect([...result, deepest(docOf(editor))]).toEqual([true, true, MAX_EDIT_DEPTH])
  })

  it.each([
    ['the remote meta', REMOTE_META],
    ["an extension's remote check", REMOTE_ORIGIN],
  ])('applies a deepening change marked with %s unchanged', async (_name, meta) => {
    const editor = await mount({ content: '<p>a</p>' })
    const errors = tooDeepErrors(editor)

    dispatch(editor, (transaction) =>
      transaction
        .insert(transaction.doc.content.size, editor.schema.nodeFromJSON(quotes(40)))
        .setMeta(meta, true),
    )

    expect([deepest(docOf(editor)), errors.length]).toEqual([42, 0])
  })

  it('loads a 40-deep document, keeps typing in it and refuses to make it deeper', async () => {
    const editor = await mount()
    const errors = tooDeepErrors(editor)
    editor.setContent(docWith(quotes(38, 'deep')))
    const loaded = deepest(docOf(editor))
    selectDeepestText(editor)

    const typed = editor.commands.insertText('er')
    editor.commands.wrapQuote()

    expect([loaded, typed, editor.getText(), deepest(docOf(editor))]).toEqual([
      40,
      true,
      'dereep',
      40,
    ])
    expect(errors.map(isTooDeep)).toEqual([true])
  })

  it('loads a 40-deep document from the content option', async () => {
    const editor = await mount({ content: docWith(quotes(38)) })

    expect(deepest(docOf(editor))).toBe(40)
  })

  it('fits a 40-level list on replaceContent and keeps every item in order', async () => {
    const editor = await mount({ content: '<p>a</p>' })

    const replaced = editor.commands.replaceContent(htmlList(40))
    const doc = docOf(editor)

    expect([replaced, deepest(doc) <= MAX_EDIT_DEPTH, lines(editor)]).toEqual([
      true,
      true,
      items(40),
    ])
    expect(() => doc.check()).not.toThrow()
  })

  it('fits a 40-level list on insertContent and keeps every item in order', async () => {
    const editor = await mount({ content: '<p></p>' })

    const inserted = editor.commands.insertContent(htmlList(40))
    const doc = docOf(editor)

    expect([inserted, deepest(doc) <= MAX_EDIT_DEPTH, lines(editor)]).toEqual([
      true,
      true,
      items(40),
    ])
    expect(() => doc.check()).not.toThrow()
  })

  it('fits content inserted inside a deep table cell', async () => {
    const editor = await mount({ content: docWith(table(quotes(20, 'cell'))) })
    selectDeepestText(editor)

    const inserted = editor.commands.insertContent(htmlList(15))
    const doc = docOf(editor)

    expect([inserted, deepest(doc) <= MAX_EDIT_DEPTH]).toEqual([true, true])
    expect(lines(editor).filter((line) => line.startsWith('item'))).toEqual(items(15))
    expect(() => doc.check()).not.toThrow()
  })

  it('fits a deep list pasted at the top level', async () => {
    const editor = await mount({ content: '<p></p>' })

    paste(editor, htmlList(40))
    const doc = docOf(editor)

    expect([deepest(doc) <= MAX_EDIT_DEPTH, lines(editor)]).toEqual([true, items(40)])
    expect(() => doc.check()).not.toThrow()
  })

  it('fits a list pasted inside a deep list item', async () => {
    const editor = await mount({ content: docWith(list(14)) })
    selectDeepestText(editor)

    paste(editor, htmlList(6).replaceAll('item', 'pasted'))
    const doc = docOf(editor)

    expect(deepest(doc) <= MAX_EDIT_DEPTH).toBe(true)
    expect(editor.getText().match(/pasted\d/g)).toEqual(
      items(6).map((item) => `pasted${item.slice(4)}`),
    )
    expect(() => doc.check()).not.toThrow()
  })

  it('fits a 500-level nested input in under 200 ms', async () => {
    const editor = await mount({ content: '<p></p>' })
    const html = `${'<blockquote>'.repeat(500)}<p>bottom</p>${'</blockquote>'.repeat(500)}`

    const started = performance.now()
    const inserted = editor.commands.insertContent(html)
    const elapsed = performance.now() - started

    expect([inserted, deepest(docOf(editor)) <= MAX_EDIT_DEPTH, editor.getText()]).toEqual([
      true,
      true,
      'bottom',
    ])
    expect(elapsed).toBeLessThan(200)
  })

  it('never lets local commands push a document past the limit', async () => {
    const step = fc.oneof(
      fc.constant({ kind: 'wrap' as const, levels: 0 }),
      fc.record({ kind: fc.constant('list' as const), levels: fc.integer({ min: 1, max: 20 }) }),
      fc.record({ kind: fc.constant('quotes' as const), levels: fc.integer({ min: 1, max: 40 }) }),
      fc.record({ kind: fc.constant('paste' as const), levels: fc.integer({ min: 1, max: 20 }) }),
    )
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 30 }),
        fc.array(step, { minLength: 1, maxLength: 6 }),
        async (start, steps) => {
          const editor = await mount({ content: docWith(quotes(start)) })
          for (const { kind, levels } of steps) {
            selectDeepestText(editor)
            if (kind === 'wrap') editor.commands.wrapQuote()
            else if (kind === 'list') editor.commands.insertContent(htmlList(levels))
            else if (kind === 'quotes') {
              editor.commands.insertContent(
                `${'<blockquote>'.repeat(levels)}<p>q</p>${'</blockquote>'.repeat(levels)}`,
              )
            } else paste(editor, htmlList(levels))
          }
          const reached = deepest(docOf(editor))
          editor.destroy()
          return reached <= MAX_EDIT_DEPTH
        },
      ),
      { numRuns: 60, seed: 20_261_129 },
    )
  })
})
