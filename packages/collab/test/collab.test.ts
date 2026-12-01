import { createSchema, Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { TrackChanges } from '@viveeditor/ext-track-changes'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { EditorView } from 'prosemirror-view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as Y from 'yjs'
import {
  buildCursor,
  Collaboration,
  type CollabProvider,
  createCollabProvider,
  cursorColor,
  cursorName,
  cursorTextColor,
  FRAGMENT,
  followCollabUser,
} from '../src/index.js'
import { MESSAGE } from '../src/protocol.js'
import { createFakeServer, type FakeServer } from './fake-server.js'

const URL = 'wss://collab.example.test/socket'
const WRITER = { id: 'u1', name: 'Ada', color: '#1d4ed8' }
const OTHER = { id: 'u2', name: 'Lin', color: '#b91c1c' }

let editors: Editor[] = []
let providers: CollabProvider[] = []

function provider(server: FakeServer, token: string): CollabProvider {
  const created = createCollabProvider({
    url: URL,
    document: 'doc-1',
    token,
    WebSocket: server.Socket,
    minRetry: 5,
    maxRetry: 10,
  })
  providers.push(created)
  return created
}

async function mount(collab: CollabProvider, content?: string): Promise<Editor> {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = await Editor.create(element, {
    extensions: [...basicExtensions, Collaboration.configure({ provider: collab })],
    ...(content === undefined ? {} : { content }),
  })
  editors.push(editor)
  return editor
}

function keepLocalText(collab: CollabProvider, text: string): void {
  const paragraph = new Y.XmlElement('paragraph')
  paragraph.insert(0, [new Y.XmlText(text)])
  collab.doc.getXmlFragment(FRAGMENT).insert(0, [paragraph])
}

const viewOf = (editor: Editor): EditorView => (editor as unknown as { view: EditorView }).view

function grants(server: () => FakeServer, seed = false): FakeServer['grant'] {
  return (token) => {
    if (token === 'writer') return { access: 'write', user: WRITER, seed, epoch: 'e1' }
    if (token === 'other') return { access: 'write', user: OTHER, seed: false, epoch: 'e1' }
    if (token === 'reader') return { access: 'read', user: OTHER, seed: false, epoch: 'e1' }
    void server
    return 4403
  }
}

afterEach(() => {
  for (const editor of editors) editor.destroy()
  for (const created of providers) created.destroy()
  editors = []
  providers = []
  document.body.innerHTML = ''
})

describe('remote cursors', () => {
  it('shows the name as text without hidden or direction characters', () => {
    const caret = buildCursor({ name: '<b>Ada</b>‮\u0007', color: '#1d4ed8' })

    expect(caret.querySelector('b')).toBeNull()
    expect(caret.textContent).toBe('<b>Ada</b>')
    expect(caret.getAttribute('aria-hidden')).toBe('true')
  })

  it('cuts long names and falls back to a neutral color for anything but #rrggbb', () => {
    expect(cursorName('a'.repeat(300))).toHaveLength(100)
    expect(cursorName(42)).toBe('')
    expect(cursorColor('red; background: url(x)')).toBe('#6b7280')
    expect(cursorColor('#1D4ED8')).toBe('#1D4ED8')
  })

  it('picks the label text color with the higher contrast', () => {
    expect(cursorTextColor('#1d4ed8')).toBe('#ffffff')
    expect(cursorTextColor('#fde047')).toBe('#000000')
  })
})

describe('createCollabProvider', () => {
  it('follows moderator rights the server lowers or raises', async () => {
    const server = createFakeServer(grants(() => server))
    const collab = provider(server, 'writer')
    const events: unknown[] = []
    collab.on('access', (event) => events.push(event))
    collab.attach(createSchema(basicExtensions))
    await vi.waitFor(() => expect(collab.status).toBe('connected'))
    expect(collab.moderator).toBe(false)

    server.send(server.sockets[0] as never, MESSAGE.access, (encoder) => {
      encoding.writeVarString(encoder, 'write')
      encoding.writeVarUint(encoder, 1)
    })

    await vi.waitFor(() => expect(collab.moderator).toBe(true))
    expect(events).toContainEqual({ access: 'write', moderator: true })
    expect(collab.access).toBe('write')
  })

  it('refuses unencrypted addresses outside localhost, bad document names and no token', () => {
    const options = { url: URL, document: 'doc-1', token: 't' }

    expect(() => createCollabProvider({ ...options, url: 'ws://collab.example.test' })).toThrow(
      /wss:/,
    )
    expect(() => createCollabProvider({ ...options, document: '../x' })).toThrow(/document name/)
    expect(() => createCollabProvider({ url: URL, document: 'doc-1' })).toThrow(/token/)
    expect(() =>
      createCollabProvider({ ...options, url: 'ws://localhost:1234' }).destroy(),
    ).not.toThrow()
  })

  it('sends the token, document and schema fingerprint first and connects', async () => {
    const server = createFakeServer(grants(() => server))
    const collab = provider(server, 'writer')

    await mount(collab)

    await vi.waitFor(() => expect(collab.status).toBe('connected'))
    expect(server.auths).toEqual([
      {
        protocol: 1,
        token: 'writer',
        document: 'doc-1',
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ])
    expect(collab.user).toEqual(WRITER)
    expect(collab.access).toBe('write')
  })

  it('reports a change the server refuses apart from a lost access and stops sending', async () => {
    const server = createFakeServer(grants(() => server))
    const writer = provider(server, 'writer')
    await mount(writer)
    await vi.waitFor(() => expect(writer.status).toBe('connected'))
    const codes: Array<number | null> = []
    writer.on('status', ({ code }) => codes.push(code))

    server.sockets.find((socket) => socket.access === 'write')?.close(4422)

    await vi.waitFor(() => expect(writer.status).toBe('refused'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(codes).toEqual([4422])
    expect(server.auths.filter((auth) => auth.token === 'writer')).toHaveLength(1)
  })

  it('keeps the local document and stops when the server refuses the catch-up after connecting', async () => {
    const server = createFakeServer(grants(() => server))
    const writer = provider(server, 'writer')
    keepLocalText(writer, 'kept on this device')
    await mount(writer)
    await vi.waitFor(() =>
      expect(server.doc.getXmlFragment(FRAGMENT).toString()).toContain('kept on this device'),
    )
    expect(writer.localDocument).toBeNull()

    server.sockets.find((socket) => socket.access === 'write')?.close(4422)

    await vi.waitFor(() => expect(writer.status).toBe('diverged'))
    expect(writer.localDocument).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'kept on this device' }] }],
    })
    writer.reconnect()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(writer.status).toBe('diverged')
    expect(server.auths).toHaveLength(1)
  })

  it('sends no edit before the server tells what it has, so a change made while reconnecting is not refused as a gap', async () => {
    const server = createFakeServer(grants(() => server))
    server.holdStateVector = true
    const writer = provider(server, 'writer')
    keepLocalText(writer, 'typed while offline')
    await mount(writer)
    await vi.waitFor(() => expect(writer.status).toBe('connected'))
    const socket = server.sockets.find((item) => item.access === 'write')
    const edits = (): number =>
      (socket?.sent ?? []).filter((message) => message[0] === MESSAGE.sync && message[1] === 2)
        .length

    keepLocalText(writer, 'typed while reconnecting')
    await new Promise((resolve) => setTimeout(resolve, 20))
    const sentEarly = edits()
    for (const release of server.held.splice(0)) release()

    expect(sentEarly).toBe(0)
    await vi.waitFor(() => {
      const stored = server.doc.getXmlFragment(FRAGMENT).toString()
      expect(stored).toContain('typed while offline')
      expect(stored).toContain('typed while reconnecting')
    })
    expect(writer.status).toBe('connected')
  })

  it('still reports a refused change when the catch-up went through and a later edit is refused', async () => {
    const server = createFakeServer(grants(() => server))
    const writer = provider(server, 'writer')
    keepLocalText(writer, 'kept on this device')
    const editor = await mount(writer)
    await vi.waitFor(() => expect(writer.synced).toBe(true))
    editor.commands.insertContent('<p>typed later</p>')
    await vi.waitFor(() =>
      expect(server.doc.getXmlFragment(FRAGMENT).toString()).toContain('typed later'),
    )

    server.sockets.find((socket) => socket.access === 'write')?.close(4422)

    await vi.waitFor(() => expect(writer.status).toBe('refused'))
    expect(writer.localDocument).toBeNull()
  })

  it('stops for good when the server refuses access and retries after a dropped line', async () => {
    const server = createFakeServer(grants(() => server))
    const refused = provider(server, 'stranger')
    const dropped = provider(server, 'writer')
    await mount(refused)
    await mount(dropped)
    await vi.waitFor(() => expect(dropped.status).toBe('connected'))

    server.sockets.find((socket) => socket.access === 'write')?.close(1006)

    await vi.waitFor(() => expect(refused.status).toBe('denied'))
    await vi.waitFor(() =>
      expect(server.auths.filter((auth) => auth.token === 'writer')).toHaveLength(2),
    )
    await vi.waitFor(() => expect(dropped.status).toBe('connected'))
    expect(server.auths.filter((auth) => auth.token === 'stranger')).toHaveLength(1)
  })
})

describe('changes too large for the server', () => {
  it('holds a change the server closed as too large instead of sending it again and again', async () => {
    const server = createFakeServer(grants(() => server))
    server.maxMessage = 2000
    const collab = provider(server, 'writer')
    const editor = await mount(collab)
    await vi.waitFor(() => expect(collab.status).toBe('connected'))

    editor.commands.insertContent(`<p>${'w'.repeat(8000)}</p>`)

    await vi.waitFor(() => expect(collab.status).toBe('too-large'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(server.sockets.length).toBeLessThanOrEqual(2)
    expect(collab.tooLarge).toMatchObject({ reason: 'update', limit: expect.any(Number) })
    expect(collab.tooLarge?.limit).toBeLessThan(collab.tooLarge?.size ?? 0)
    expect(collab.unsent).toBe(true)
    expect(editor.getText()).toContain('w'.repeat(8000))
  })

  it('keeps growing the wait when every sign-in is closed again at once', async () => {
    const server = createFakeServer(grants(() => server))
    const collab = createCollabProvider({
      url: URL,
      document: 'doc-1',
      token: 'writer',
      WebSocket: server.Socket,
      minRetry: 20,
      maxRetry: 5000,
    })
    providers.push(collab)
    collab.on('status', ({ status }) => {
      if (status === 'connected') server.sockets.at(-1)?.close(4429)
    })

    await mount(collab)
    await new Promise((resolve) => setTimeout(resolve, 600))

    expect(server.auths.length).toBeGreaterThanOrEqual(2)
    expect(server.auths.length).toBeLessThan(8)
  })

  it('waits with a change for a full document until it is tried again on request', async () => {
    const server = createFakeServer(grants(() => server))
    server.maxMessage = 2000
    server.refuseWith = { code: 4413, reason: 'document' }
    const collab = provider(server, 'writer')
    const editor = await mount(collab)
    await vi.waitFor(() => expect(collab.status).toBe('connected'))
    editor.commands.insertContent(`<p>${'t'.repeat(8000)}</p>`)
    await vi.waitFor(() => expect(collab.tooLarge?.reason).toBe('document'))
    await vi.waitFor(() => expect(collab.synced).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(server.sockets).toHaveLength(2)
    expect(collab.status).toBe('too-large')

    server.maxMessage = null
    collab.reconnect()

    await vi.waitFor(() => expect(collab.status).toBe('connected'))
    expect(collab.unsent).toBe(false)
    await vi.waitFor(() =>
      expect(server.doc.getXmlFragment(FRAGMENT).toString()).toContain('t'.repeat(8000)),
    )
  })
})

describe('Collaboration', () => {
  it('shares typing between two editors and marks the incoming change as remote', async () => {
    const server = createFakeServer(grants(() => server))
    const first = await mount(provider(server, 'writer'))
    const second = await mount(provider(server, 'other'))
    const remote: boolean[] = []
    second.on('change', (event) => remote.push(event.remote))
    await vi.waitFor(() => expect(providers.every((item) => item.synced)).toBe(true))

    first.commands.insertContent('Hello')

    await vi.waitFor(() => expect(second.getText()).toBe('Hello'))
    expect(remote).toContain(true)
    expect(remote).not.toContain(false)
  })

  it('announces the signed-in user to the other editors', async () => {
    const server = createFakeServer(grants(() => server))
    const first = provider(server, 'writer')
    const second = provider(server, 'other')
    await mount(first)
    await mount(second)

    await vi.waitFor(() => expect(providers.every((item) => item.synced)).toBe(true))

    first.awareness.setLocalStateField('typing', true)

    await vi.waitFor(() =>
      expect(second.awareness.getStates().get(first.doc.clientID)).toMatchObject({ user: WRITER }),
    )
  })

  it('never sends the presence of other people, such as a timed-out remote cursor', async () => {
    const server = createFakeServer(grants(() => server))
    const first = provider(server, 'writer')
    const second = provider(server, 'other')
    await mount(first)
    await mount(second)
    await vi.waitFor(() => expect(providers.every((item) => item.synced)).toBe(true))
    second.awareness.setLocalStateField('typing', true)
    await vi.waitFor(() => expect(first.awareness.getStates().has(second.doc.clientID)).toBe(true))
    const sent = (): number =>
      server.sockets.flatMap((item) => item.sent).filter((message) => message[0] === 1).length
    const before = sent()

    removeAwarenessStates(first.awareness, [second.doc.clientID], 'timeout')

    expect(sent()).toBe(before)
  })

  it('sends at most one cursor update per 100 ms and always the latest one', async () => {
    const server = createFakeServer(grants(() => server))
    const writer = provider(server, 'writer')
    await mount(writer)
    await vi.waitFor(() => expect(writer.synced).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 150))
    const socket = server.sockets.find((item) => item.access === 'write')
    const before = socket?.sent.length ?? 0
    const presence = (): Uint8Array[] =>
      (socket?.sent ?? []).slice(before).filter((message) => message[0] === MESSAGE.awareness)

    for (let step = 1; step <= 30; step++) writer.awareness.setLocalStateField('step', step)
    const burst = presence().length
    await new Promise((resolve) => setTimeout(resolve, 150))

    expect(burst).toBe(1)
    expect(presence()).toHaveLength(2)
    const watcher = new Awareness(new Y.Doc())
    for (const message of presence()) {
      const decoder = decoding.createDecoder(message)
      decoding.readVarUint(decoder)
      applyAwarenessUpdate(watcher, decoding.readVarUint8Array(decoder), 'test')
    }
    expect(watcher.getStates().get(writer.doc.clientID)?.step).toBe(30)
  })

  it('undoes only the changes made in this editor', async () => {
    const server = createFakeServer(grants(() => server))
    const first = await mount(provider(server, 'writer'))
    const second = await mount(provider(server, 'other'))
    await vi.waitFor(() => expect(providers.every((item) => item.synced)).toBe(true))
    first.commands.insertContent('One')
    await vi.waitFor(() => expect(second.getText()).toBe('One'))
    second.focus()
    viewOf(second).dispatch(
      viewOf(second).state.tr.insertText(' Two', viewOf(second).state.doc.content.size - 1),
    )
    await vi.waitFor(() => expect(first.getText()).toBe('One Two'))

    const undone = first.commands.undo()

    expect(undone).toBe(true)
    await vi.waitFor(() => expect(second.getText()).toBe(' Two'))
    expect(first.can.redo()).toBe(true)
  })

  it('keeps a reader from editing and never sends its changes', async () => {
    const server = createFakeServer(grants(() => server))
    const reader = provider(server, 'reader')
    const editor = await mount(reader)
    await vi.waitFor(() => expect(reader.access).toBe('read'))

    reader.doc.getXmlFragment(FRAGMENT).insert(0, [new Y.XmlElement('paragraph')])

    expect(editor.isEditable).toBe(false)
    expect(server.doc.getXmlFragment(FRAGMENT).length).toBe(0)
  })

  it('refuses commands that would change the document for a reader', async () => {
    const server = createFakeServer(grants(() => server))
    const reader = provider(server, 'reader')
    const editor = await mount(reader)
    await vi.waitFor(() => expect(reader.access).toBe('read'))

    editor.commands.insertContent('Sneaky')

    expect(editor.getText()).toBe('')
    expect(reader.doc.getXmlFragment(FRAGMENT).toString()).not.toContain('Sneaky')
  })

  it('writes the starting content once when the server hands out the seed', async () => {
    const server = createFakeServer(grants(() => server, true))
    const writer = provider(server, 'writer')
    await mount(writer, '<p>Start</p>')
    await vi.waitFor(() => expect(server.doc.getXmlFragment(FRAGMENT).length).toBe(1))

    const second = await mount(provider(server, 'other'), '<p>Ignored</p>')

    await vi.waitFor(() => expect(second.getText()).toBe('Start'))
    expect(writer.canSeed).toBe(false)
    expect(server.doc.getXmlFragment(FRAGMENT).length).toBe(1)
  })

  it('gives the seed back when its own starting content is empty', async () => {
    const server = createFakeServer(grants(() => server, true))
    const writer = provider(server, 'writer')
    await mount(writer)

    await vi.waitFor(() => expect(writer.synced).toBe(true))

    expect(writer.canSeed).toBe(false)
    expect(server.sockets[0]?.sent.some((message) => message[0] === 7)).toBe(true)
    expect(server.doc.getXmlFragment(FRAGMENT).length).toBe(0)
  })

  it('shows a remote link with a safe address', async () => {
    const server = createFakeServer(grants(() => server))
    const editor = await mount(provider(server, 'writer'))
    await vi.waitFor(() => expect(providers[0]?.synced).toBe(true))
    const paragraph = new Y.XmlElement('paragraph')
    const text = new Y.XmlText()
    paragraph.insert(0, [text])

    server.doc.transact(() => {
      server.doc.getXmlFragment(FRAGMENT).insert(0, [paragraph])
      text.insert(0, 'click', { link: { href: 'https://example.test/' } })
    })

    await vi.waitFor(() => expect(viewOf(editor).state.doc.textContent).toBe('click'))
    expect(editor.dom.querySelector('a')?.getAttribute('href')).toBe('https://example.test/')
  })

  it('keeps a remote link with a script address out of the page', async () => {
    const server = createFakeServer(grants(() => server))
    const editor = await mount(provider(server, 'writer'))
    await vi.waitFor(() => expect(providers[0]?.synced).toBe(true))
    const paragraph = new Y.XmlElement('paragraph')
    const text = new Y.XmlText()
    paragraph.insert(0, [text])

    server.doc.transact(() => {
      server.doc.getXmlFragment(FRAGMENT).insert(0, [paragraph])
      text.insert(0, 'click', { link: { href: 'javascript:alert(1)' } })
    })

    await vi.waitFor(() =>
      expect(server.doc.getXmlFragment(FRAGMENT).toString()).not.toContain('javascript'),
    )
    expect(viewOf(editor).state.doc.textContent).toBe('')
    expect(editor.dom.querySelector('a[href^="javascript"]')).toBeNull()
    expect(JSON.stringify(editor.getJSON())).not.toContain('javascript')
  })

  it('keeps an accepted suggestion of someone else when undoing', async () => {
    const server = createFakeServer(grants(() => server))
    const tracked = async (collab: CollabProvider, user: { id: string; name: string }) => {
      const element = document.createElement('div')
      document.body.append(element)
      const editor = await Editor.create(element, {
        extensions: [
          ...basicExtensions,
          TrackChanges.configure({ user }),
          Collaboration.configure({ provider: collab }),
        ],
      })
      editors.push(editor)
      return editor
    }
    const collab = provider(server, 'writer')
    const editor = await tracked(collab, WRITER)
    const other = await tracked(provider(server, 'other'), OTHER)
    await vi.waitFor(() => expect(providers.every((item) => item.synced)).toBe(true))
    other.commands.insertContent(
      '<p>pay <ins data-vive-change="c1" data-author="u2" data-name="Lin" data-time="2026-11-20T10:00:00.000Z">now</ins></p>',
    )
    await vi.waitFor(() => expect(editor.query.changes()).toHaveLength(1))

    expect(editor.commands.acceptChange('c1')).toBe(true)
    await vi.waitFor(() => expect(other.query.changes()).toEqual([]))
    editor.commands.undo()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(editor.query.changes()).toEqual([])
    expect(other.query.changes()).toEqual([])
    expect(editor.getText()).toBe('pay now')
    expect(collab.status).toBe('connected')
  })

  it('writes suggestions under the signed-in user and undoes them in locked suggestion mode', async () => {
    const server = createFakeServer(grants(() => server))
    const collab = provider(server, 'writer')
    const element = document.createElement('div')
    document.body.append(element)
    const editor = await Editor.create(element, {
      extensions: [
        ...basicExtensions,
        TrackChanges.configure({
          user: { id: 'host', name: 'Host' },
          suggesting: true,
          locked: true,
        }),
        Collaboration.configure({ provider: collab }),
      ],
    })
    editors.push(editor)
    const stop = followCollabUser(editor, collab)
    await vi.waitFor(() => expect(collab.synced).toBe(true))

    editor.commands.insertContent('Draft')

    const marks = JSON.stringify(editor.getJSON())
    expect(marks).toContain('"author":"u1"')
    expect(marks).not.toContain('"author":"host"')
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getText()).toBe('')
    stop()
  })
})

describe('token failures', () => {
  const tokenProvider = (getToken: () => Promise<string>): CollabProvider => {
    const server = createFakeServer(() => 4401)
    const created = createCollabProvider({
      url: URL,
      document: 'doc-1',
      getToken,
      WebSocket: server.Socket,
      minRetry: 1,
      maxRetry: 2,
    })
    providers.push(created)
    created.attach(createSchema(basicExtensions))
    return created
  }

  it('stops asking at once when the token address denies access', async () => {
    const getToken = vi.fn(() => Promise.reject(Object.assign(new Error('403'), { denied: true })))

    const collab = tokenProvider(getToken)

    await vi.waitFor(() => expect(collab.status).toBe('denied'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(getToken).toHaveBeenCalledOnce()
  })

  it('gives up after five failed token requests in a row', async () => {
    const getToken = vi.fn(() => Promise.reject(new Error('network')))

    const collab = tokenProvider(getToken)

    await vi.waitFor(() => expect(collab.status).toBe('denied'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(getToken).toHaveBeenCalledTimes(5)
  })
})
