import { InputRule } from 'prosemirror-inputrules'
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attributeValidator,
  cleanAttribute,
  createSchema,
  defineExtension,
  Editor,
  type EditorEventMap,
  isRemote,
  REMOTE_META,
  schemaFingerprint,
  ViveEditorError,
} from '../src/index.js'

let editors: Editor[] = []

async function mount(options: Parameters<typeof Editor.create>[1] = {}): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, options)
  editors.push(editor)
  return editor
}

const viewOf = (editor: Editor): EditorView => (editor as unknown as { view: EditorView }).view

function dispatch(editor: Editor, build: (transaction: Transaction) => Transaction): void {
  const view = viewOf(editor)
  view.dispatch(build(view.state.tr))
}

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

describe('replacesHistory', () => {
  it('delegates undo and redo to the replacing extension and drops the core history', async () => {
    const calls: string[] = []
    const Replacement = defineExtension({
      name: 'replacement',
      defaultOptions: {},
      replacesHistory: true,
      commands: () => ({
        undo: () => (_state, dispatch) => {
          if (dispatch) calls.push('undo')
          return true
        },
        redo: () => () => false,
      }),
    })
    const editor = await mount({ extensions: [Replacement], content: '<p>a</p>' })
    editor.commands.insertText('b')

    const result = [editor.can.undo(), editor.commands.undo(), editor.can.redo(), editor.getText()]

    expect([...result, calls]).toEqual([true, true, false, 'ba', ['undo']])
  })

  it('keeps the core history when no extension replaces it', async () => {
    const Plain = defineExtension({ name: 'plain', defaultOptions: {}, replacesHistory: false })
    const editor = await mount({ extensions: [Plain], content: '<p>a</p>' })
    editor.commands.insertText('b')

    const undone = editor.commands.undo()

    expect([undone, editor.getText()]).toEqual([true, 'a'])
  })

  it('answers false for undo and redo when the replacing extension registers neither', async () => {
    const Bare = defineExtension({ name: 'bare', defaultOptions: {}, replacesHistory: true })
    const editor = await mount({ extensions: [Bare], content: '<p>a</p>' })
    editor.commands.insertText('b')

    const result = [editor.can.undo(), editor.commands.undo(), editor.commands.redo()]

    expect([...result, editor.getText()]).toEqual([false, false, false, 'ba'])
  })
})

describe('isRemote', () => {
  it('reads the remote meta of a transaction', async () => {
    const { schema } = await mount()
    const state = EditorState.create({ schema })

    expect([isRemote(state.tr.setMeta(REMOTE_META, true)), isRemote(state.tr)]).toEqual([
      true,
      false,
    ])
  })

  it('reports remote and local changes in the change event', async () => {
    const editor = await mount({ content: '<p>a</p>' })
    const seen: boolean[] = []
    editor.on('change', ({ remote }) => seen.push(remote))

    dispatch(editor, (tr) => tr.insertText('x', 1).setMeta(REMOTE_META, true))
    editor.commands.insertText('y')
    editor.setContent('<p>z</p>')

    expect(seen).toEqual([true, false, false])
  })

  it('treats a meta value other than true as local', async () => {
    const { schema } = await mount()
    const state = EditorState.create({ schema })

    expect(isRemote(state.tr.setMeta(REMOTE_META, 'yes'))).toBe(false)
  })

  it('keeps listeners that ignore the payload working', async () => {
    const editor = await mount({ content: '<p>a</p>' })
    const listener = vi.fn<(payload: EditorEventMap['change']) => void>()
    editor.on('change', listener)

    editor.commands.insertText('b')

    expect(listener).toHaveBeenCalledWith({ editor, remote: false })
  })
})

describe('isRemoteTransaction', () => {
  const ORIGIN = 'testRemoteOrigin'
  const Remote = defineExtension({
    name: 'remoteOrigin',
    defaultOptions: {},
    isRemoteTransaction: (transaction) => transaction.getMeta(ORIGIN) === true,
  })

  it('lets an extension mark its own transactions as remote', async () => {
    const changes: boolean[] = []
    const editor = await mount({ extensions: [Remote], content: '<p>a</p>' })
    editor.on('change', ({ remote }) => changes.push(remote))

    dispatch(editor, (transaction) => transaction.insertText('b', 1).setMeta(ORIGIN, true))
    dispatch(editor, (transaction) => transaction.insertText('c', 1))

    expect(changes).toEqual([true, false])
    expect(isRemote(viewOf(editor).state.tr.setMeta(ORIGIN, true))).toBe(true)
  })

  it('skips transformers for transactions an extension marks as remote', async () => {
    const transform = vi.fn(() => null)
    const Transformer = defineExtension({
      name: 'transformer',
      defaultOptions: {},
      transformTransaction: transform,
    })
    const editor = await mount({ extensions: [Remote, Transformer], content: '<p>a</p>' })

    dispatch(editor, (transaction) => transaction.insertText('b', 1).setMeta(ORIGIN, true))

    expect(transform).not.toHaveBeenCalled()
  })
})

describe('createSchema', () => {
  const Note = defineExtension({
    name: 'note',
    defaultOptions: {},
    nodes: () => ({
      note: { group: 'block', content: 'text*', attrs: { tone: { default: 'info' } } },
    }),
  })

  it('builds the same schema an editor would use without a document', async () => {
    const editor = await mount({ extensions: [Note] })
    const schema = createSchema([Note])

    expect(Object.keys(schema.nodes)).toEqual(Object.keys(editor.schema.nodes))
    expect(Object.keys(schema.marks)).toEqual(Object.keys(editor.schema.marks))
  })

  it('gives equal schemas the same fingerprint and a changed schema another one', async () => {
    const first = await schemaFingerprint(createSchema([Note]))
    const second = await schemaFingerprint(createSchema([Note]))
    const changed = await schemaFingerprint(createSchema([Note.configure({})]))
    const other = await schemaFingerprint(createSchema([]))

    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(second).toBe(first)
    expect(changed).toBe(first)
    expect(other).not.toBe(first)
  })
})

describe('schema fingerprint and extension options', () => {
  const Limited = defineExtension<{ allowed: Record<string, readonly string[]>; label: string }>({
    name: 'limited',
    defaultOptions: { allowed: { kinds: ['a'], sizes: ['s'] }, label: 'Limited' },
    schemaOptions: (options) => ({ allowed: options.allowed }),
  })

  it('changes when an option that decides what the schema accepts changes', async () => {
    const first = await schemaFingerprint(createSchema([Limited]))

    const widened = await schemaFingerprint(
      createSchema([Limited.configure({ allowed: { kinds: ['a', 'b'], sizes: ['s'] } })]),
    )

    expect(widened).not.toBe(first)
  })

  it('stays the same for the same options in another key order', async () => {
    const first = await schemaFingerprint(createSchema([Limited]))

    const reordered = await schemaFingerprint(
      createSchema([Limited.configure({ allowed: { sizes: ['s'], kinds: ['a'] } })]),
    )

    expect(reordered).toBe(first)
  })

  const ruled = (spec: object) =>
    defineExtension({
      name: 'ruled',
      defaultOptions: {},
      nodes: () => ({ ruled: { group: 'block', content: 'text*', attrs: { size: spec } } }),
    })
  const isSize = (value: unknown): boolean => value === 's' || value === 'm'

  it('changes when an attribute keeps its name but takes another rule', async () => {
    const first = await schemaFingerprint(
      createSchema([ruled({ default: 's', validate: attributeValidator(isSize, 'size') })]),
    )

    const others = await Promise.all(
      [
        { default: 's', validate: attributeValidator(isSize, 'width') },
        { default: 's', validate: 'string' },
        { default: 's' },
        cleanAttribute((value) => (isSize(value) ? value : null), 'size', 's'),
      ].map((spec) => schemaFingerprint(createSchema([ruled(spec)]))),
    )

    expect(new Set([first, ...others]).size).toBe(5)
  })

  it('stays the same when two builds make the same rule', async () => {
    const make = () => ({ default: 's', validate: attributeValidator(isSize, 'size') })

    const [first, second] = await Promise.all([
      schemaFingerprint(createSchema([ruled(make())])),
      schemaFingerprint(createSchema([ruled(make())])),
    ])

    expect(second).toBe(first)
  })

  it('ignores options an extension does not declare for the schema', async () => {
    const first = await schemaFingerprint(createSchema([Limited]))

    const relabelled = await schemaFingerprint(
      createSchema([Limited.configure({ label: 'Other' })]),
    )

    expect(relabelled).toBe(first)
  })
})

describe('transformTransaction', () => {
  const upperCase = defineExtension({
    name: 'upperCase',
    defaultOptions: {},
    transformTransaction: (transaction, state) => {
      const text = transaction.doc.textContent
      if (text === text.toUpperCase()) return undefined
      return state.tr.insertText(text.toUpperCase(), 1, state.doc.content.size - 1)
    },
  })

  it('replaces a local transaction before it is applied', async () => {
    const editor = await mount({ extensions: [upperCase], content: '<p>A</p>' })

    editor.commands.insertText('b')

    expect(editor.getHTML()).toBe('<p>BA</p>')
  })

  it('runs in priority order and passes each result on', async () => {
    const order: string[] = []
    const record = (name: string, priority: number) =>
      defineExtension({
        name,
        priority,
        defaultOptions: {},
        transformTransaction: (transaction) => {
          order.push(name)
          return transaction.insertText(name, transaction.doc.content.size - 1)
        },
      })
    const editor = await mount({
      extensions: [record('low', 10), record('high', 200)],
      content: '<p>a</p>',
    })

    editor.commands.insertText('-')

    expect([order, editor.getText()]).toEqual([['high', 'low'], '-ahighlow'])
  })

  it('is skipped for remote and selection-only transactions', async () => {
    const seen = vi.fn()
    const Spy = defineExtension({
      name: 'spy',
      defaultOptions: {},
      transformTransaction: (transaction) => {
        seen(transaction.docChanged)
        return transaction
      },
    })
    const editor = await mount({ extensions: [Spy], content: '<p>abc</p>' })

    dispatch(editor, (tr) => tr.setSelection(TextSelection.create(tr.doc, 2)))
    dispatch(editor, (tr) => tr.insertText('x', 1).setMeta(REMOTE_META, true))

    expect([seen.mock.calls.length, editor.getText()]).toEqual([0, 'xabc'])
  })

  it('stops calling later transformers once the transaction no longer changes the document', async () => {
    const later = vi.fn()
    const Cancel = defineExtension({
      name: 'cancel',
      priority: 200,
      defaultOptions: {},
      transformTransaction: (_transaction, state) => state.tr,
    })
    const Later = defineExtension({
      name: 'later',
      defaultOptions: {},
      transformTransaction: later,
    })
    const editor = await mount({ extensions: [Cancel, Later], content: '<p>a</p>' })

    editor.commands.insertText('b')

    expect([later.mock.calls.length, editor.getText()]).toEqual([0, 'a'])
  })

  it('rejects a transaction built for another state and applies the original', async () => {
    const errors: unknown[] = []
    const Foreign = defineExtension({
      name: 'foreign',
      defaultOptions: {},
      transformTransaction: (_transaction, state) =>
        EditorState.create({ schema: state.schema }).tr.insertText('foreign', 1),
    })
    const editor = await mount({ extensions: [Foreign], content: '<p>a</p>' })
    editor.on('error', ({ error }) => errors.push(error))

    editor.commands.insertText('b')

    expect([
      editor.getText(),
      errors.length,
      errors[0] instanceof ViveEditorError && errors[0].code,
    ]).toEqual(['ba', 1, 'INVALID_TRANSACTION'])
  })

  it('reports a throwing transformer and keeps the edit', async () => {
    const errors: unknown[] = []
    const Broken = defineExtension({
      name: 'broken',
      defaultOptions: {},
      transformTransaction: () => {
        throw new Error('boom')
      },
    })
    const editor = await mount({ extensions: [Broken], content: '<p>a</p>' })
    editor.on('error', ({ error }) => errors.push(error))

    editor.commands.insertText('b')

    expect([editor.getText(), (errors[0] as Error).message]).toEqual(['ba', 'boom'])
  })
})

describe('pausesInputRules', () => {
  const typeText = (editor: Editor, text: string): boolean => {
    const view = viewOf(editor)
    const { from, to } = view.state.selection
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, text, () => view.state.tr.insertText(text, from, to)),
    )
    if (!handled) view.dispatch(view.state.tr.insertText(text, from, to))
    return handled === true
  }

  const withRule = (paused: () => boolean) =>
    defineExtension({
      name: 'rule',
      defaultOptions: {},
      inputRules: () => [new InputRule(/->$/, '→')],
      pausesInputRules: () => paused(),
    })

  it('runs input rules while no extension pauses them', async () => {
    const editor = await mount({ extensions: [withRule(() => false)], content: '<p>-</p>' })
    editor.commands.setTextSelection(2)

    typeText(editor, '>')

    expect(editor.getText()).toBe('→')
  })

  it('types the character plainly while an extension pauses input rules', async () => {
    let paused = true
    const editor = await mount({ extensions: [withRule(() => paused)], content: '<p>-</p>' })
    editor.commands.setTextSelection(2)

    const handled = typeText(editor, '>')
    paused = false

    expect([handled, editor.getText()]).toEqual([false, '->'])
  })

  it('reads the pause state on every keystroke', async () => {
    let paused = true
    const editor = await mount({ extensions: [withRule(() => paused)], content: '<p>-</p>' })
    editor.commands.setTextSelection(2)
    typeText(editor, '>')
    paused = false
    editor.commands.insertText(' -')

    typeText(editor, '>')

    expect(editor.getText()).toBe('-> →')
  })
})

describe('global attribute validation', () => {
  const Guarded = defineExtension({
    name: 'guarded',
    defaultOptions: {},
    attributes: () => [
      {
        types: ['paragraph'],
        attributes: {
          tone: {
            default: null,
            parse: (element) => element.getAttribute('data-tone'),
            render: (value) => (typeof value === 'string' ? { 'data-tone': value } : null),
            validate: (value) => {
              if (value !== null && value !== 'calm') throw new RangeError('Invalid tone.')
            },
          },
        },
      },
    ],
  })

  it('keeps a valid attribute value', async () => {
    const editor = await mount({ extensions: [Guarded], content: '<p data-tone="calm">a</p>' })

    const html = editor.getHTML()

    expect(html).toBe('<p data-tone="calm">a</p>')
  })

  it('resets an attribute value that fails validation to its default when loading JSON', async () => {
    const content = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { tone: 'loud' }, content: [{ type: 'text', text: 'a' }] },
      ],
    }

    const editor = await mount({ extensions: [Guarded], content })

    expect(editor.getHTML()).toBe('<p>a</p>')
  })

  it('refuses a transaction that sets an attribute value failing validation', async () => {
    const editor = await mount({ extensions: [Guarded], content: '<p>a</p>' })
    const view = (editor as unknown as { view: EditorView }).view

    const attempt = () => view.state.tr.setNodeAttribute(0, 'tone', 'loud')

    expect(attempt).toThrow(RangeError)
    expect(editor.getHTML()).toBe('<p>a</p>')
  })

  it('drops a mark whose required attribute fails validation when loading JSON', async () => {
    const Pinned = defineExtension({
      name: 'pinned',
      defaultOptions: {},
      marks: () => ({
        pin: {
          attrs: {
            id: {
              validate: (value: unknown) => {
                if (value !== 'ok') throw new RangeError('Invalid pin.')
              },
            },
          },
          toDOM: () => ['b', 0],
        },
      }),
    })
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'a', marks: [{ type: 'pin', attrs: { id: 'bad' } }] }],
        },
      ],
    }

    const editor = await mount({ extensions: [Pinned], content })

    expect(editor.getHTML()).toBe('<p>a</p>')
  })
})
