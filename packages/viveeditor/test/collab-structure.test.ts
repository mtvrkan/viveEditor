import { Collaboration, createCollabProvider } from '@viveeditor/collab'
import { Editor } from '@viveeditor/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFakeServer, type FakeServer, Y } from '../../collab/test/fake-server.js'
import { classicExtensions } from '../src/index.js'

const WRITER = { id: 'u1', name: 'Ada', color: '#1d4ed8' }

let editors: Editor[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

const element = (name: string, children: (Y.XmlElement | Y.XmlText)[] = []): Y.XmlElement => {
  const node = new Y.XmlElement(name)
  node.insert(0, children)
  return node
}

const paragraph = (text: string): Y.XmlElement => element('paragraph', [new Y.XmlText(text)])

async function shared(): Promise<{ server: FakeServer; editor: Editor }> {
  const server = createFakeServer(() => ({
    access: 'write',
    user: WRITER,
    seed: true,
    epoch: 'e1',
  }))
  const provider = createCollabProvider({
    url: 'wss://collab.example.test/socket',
    document: 'doc-1',
    token: 'writer',
    WebSocket: server.Socket,
  })
  const host = document.createElement('div')
  document.body.append(host)
  const editor = await Editor.create(host, {
    extensions: [...classicExtensions, Collaboration.configure({ provider })],
  })
  editors.push(editor)
  editor.on('destroy', () => provider.destroy())
  await vi.waitFor(() => expect(provider.synced).toBe(true))
  return { server, editor }
}

describe('structures the schema forbids arriving from another person', () => {
  it.each([
    ['an empty bullet list', () => element('bulletList')],
    [
      'a list item without a leading paragraph',
      () =>
        element('bulletList', [
          element('listItem', [element('bulletList', [element('listItem', [paragraph('x')])])]),
        ]),
    ],
    ['an empty table', () => element('table')],
    [
      'a table cell without content',
      () => element('table', [element('tableRow', [element('tableCell')])]),
    ],
    ['an empty quote', () => element('blockquote')],
  ])('keeps the editor working after %s', async (_name, build) => {
    const { server, editor } = await shared()
    const fragment = server.doc.getXmlFragment('default')
    const errors = vi.spyOn(console, 'error')

    fragment.insert(fragment.length, [build(), paragraph('after')])
    await vi.waitFor(() => expect(editor.getText()).toContain('after'))
    editor.commands.insertContent('typed')

    await vi.waitFor(() => expect(fragment.toString()).toContain('typed'))
    expect(editor.getText()).toContain('typed')
    expect(editor.getText()).toContain('after')
    expect(errors).not.toHaveBeenCalled()
  })
})
