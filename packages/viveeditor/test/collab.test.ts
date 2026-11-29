import {
  Collaboration,
  type CollabProviderOptions,
  createCollabProvider,
  followCollabUser,
} from '@viveeditor/collab'
import { createSharedThreads } from '@viveeditor/collab/threads'
import { createThreadStore } from '@viveeditor/ext-comments/threads'
import { collabPresence } from '@viveeditor/ui/collab'
import { commentsPanel } from '@viveeditor/ui/review'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CollabKit } from '../src/addons.js'
import { setDropInDefaults } from '../src/defaults.js'
import { type TextareaEditor, upgradeTextarea } from '../src/index.js'

class IdleSocket {
  static opened: IdleSocket[] = []
  binaryType = 'blob'
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  sent: unknown[] = []

  constructor(readonly url: string) {
    IdleSocket.opened.push(this)
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.onopen?.()
    })
  }

  send(data: unknown): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = 3
  }
}

const created: CollabProviderOptions[] = []

const kit: CollabKit = {
  collaboration: (provider) => Collaboration.configure({ provider }),
  collabPresence,
  createCollabProvider: (options) => {
    created.push(options)
    return createCollabProvider({
      ...options,
      WebSocket: IdleSocket as unknown as typeof globalThis.WebSocket,
    })
  },
  createSharedThreads,
  followCollabUser,
}

const SERVER = 'ws://localhost:1234/collab'
const SHARED = 'data-editor data-collab-document="report-1" data-collab-token-url="/collab-token"'

function answer(body: unknown, init: ResponseInit = {}, type: ResponseType = 'basic'): Response {
  const response = new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    ...init,
  })
  Object.defineProperty(response, 'type', { value: type })
  return response
}

function serve(...answers: Response[]) {
  const fetch = vi.fn(async () => answers.shift() ?? answer({ url: SERVER, token: 'next' }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

let handles: TextareaEditor[] = []

afterEach(() => {
  for (const handle of handles) handle.destroy()
  handles = []
  created.length = 0
  IdleSocket.opened = []
  setDropInDefaults({})
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

async function upgrade(html: string): Promise<TextareaEditor> {
  document.body.innerHTML = html
  const textarea = document.querySelector('textarea') as HTMLTextAreaElement
  const handle = await upgradeTextarea(textarea)
  handles.push(handle)
  return handle
}

async function quietly<T>(run: () => Promise<T>): Promise<{ result: T; errors: number }> {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const result = await run()
  const errors = error.mock.calls.length
  error.mockRestore()
  return { result, errors }
}

describe('drop-in collaboration', () => {
  it('connects to the server the token address names and shows who is here', async () => {
    const fetch = serve(answer({ url: SERVER, token: 'first.t0k3n' }))
    setDropInDefaults({ collab: async () => kit })

    const handle = await upgrade(`<textarea ${SHARED}><p>a</p></textarea>`)

    expect(created[0]?.url).toBe(SERVER)
    expect(created[0]?.document).toBe('report-1')
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/collab-token`, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ document: 'report-1' }),
    })
    expect(handle.editor.query.collabStatus()).not.toBeNull()
    expect(document.querySelector('.ve-presence')).not.toBeNull()
    expect(handle.ui?.autosave ?? null).toBeNull()
  })

  it('uses the first token once and asks again for a renewal on the same server', async () => {
    serve(answer({ url: SERVER, token: 'first' }), answer({ url: SERVER, token: 'second' }))
    setDropInDefaults({ collab: async () => kit })
    await upgrade(`<textarea ${SHARED}></textarea>`)
    const getToken = created[0]?.getToken

    await expect(getToken?.()).resolves.toBe('first')
    await expect(getToken?.()).resolves.toBe('second')
  })

  it('refuses a renewal that moves to another server', async () => {
    serve(
      answer({ url: SERVER, token: 'first' }),
      answer({ url: 'wss://evil.example/collab', token: 'x' }),
    )
    setDropInDefaults({ collab: async () => kit })
    await upgrade(`<textarea ${SHARED}></textarea>`)
    const getToken = created[0]?.getToken
    await getToken?.()

    await expect(getToken?.()).rejects.toThrow('changed the server address')
  })

  it.each([
    ['a cross-origin answer', answer({ url: SERVER, token: 't' }, {}, 'cors')],
    ['an HTML login page', answer('<html></html>', { headers: { 'Content-Type': 'text/html' } })],
    ['a token with spaces', answer({ url: SERVER, token: 'a b' })],
    ['an http server address', answer({ url: 'https://collab.example/x', token: 't' })],
    ['a server address with credentials', answer({ url: 'wss://u:p@collab.example', token: 't' })],
    ['a denied request', answer({}, { status: 403 })],
  ])('stays read-only on %s', async (_name, response) => {
    serve(response)
    setDropInDefaults({ collab: async () => kit })

    const { result, errors } = await quietly(() =>
      upgrade(`<textarea ${SHARED}><p>a</p></textarea>`),
    )

    expect(result.editor.isEditable).toBe(false)
    expect(created).toEqual([])
    expect(errors).toBe(1)
  })

  it('marks 401 and 403 renewals as a denial so the provider stops asking', async () => {
    serve(answer({ url: SERVER, token: 'first' }), answer({}, { status: 401 }))
    setDropInDefaults({ collab: async () => kit })
    await upgrade(`<textarea ${SHARED}></textarea>`)
    const getToken = created[0]?.getToken
    await getToken?.()

    await expect(getToken?.()).rejects.toMatchObject({ denied: true })
  })

  it('stays read-only for a cross-origin token address, missing attributes or no add-on', async () => {
    const fetch = serve()
    setDropInDefaults({ collab: async () => kit })

    const { result: crossOrigin } = await quietly(() =>
      upgrade(
        '<textarea data-editor data-collab-document="d" data-collab-token-url="https://evil.example/t"></textarea>',
      ),
    )
    const { result: missing } = await quietly(() =>
      upgrade('<textarea data-editor data-collab-document="d"></textarea>'),
    )
    setDropInDefaults({ collab: () => Promise.reject(new Error('offline')) })
    const { result: unavailable } = await quietly(() => upgrade(`<textarea ${SHARED}></textarea>`))

    expect([crossOrigin, missing, unavailable].map((item) => item.editor.isEditable)).toEqual([
      false,
      false,
      false,
    ])
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('ignores data-collab-url so a page attribute cannot pick the server', async () => {
    serve(answer({ url: SERVER, token: 't' }))
    setDropInDefaults({ collab: async () => kit })

    await upgrade(
      `<textarea ${SHARED} data-collab-url="wss://evil.example/collab" data-collab-token="stolen"></textarea>`,
    )

    expect(created[0]?.url).toBe(SERVER)
    expect(created[0]?.token).toBeUndefined()
  })

  it('shares comments through the server and leaves the threads field alone', async () => {
    serve(answer({ url: SERVER, token: 't' }))
    setDropInDefaults({
      collab: async () => kit,
      review: async () => ({ commentsPanel, createThreadStore }),
    })
    document.body.innerHTML = ''

    await upgrade(
      `<form><textarea ${SHARED} data-threads="threads"><p>a</p></textarea><input type="hidden" id="threads" value="kept"></form>`,
    )

    expect(document.querySelector('[data-tool="comments"]')).not.toBeNull()
    expect(document.querySelector<HTMLInputElement>('#threads')?.value).toBe('kept')
  })

  it('does not replace the shared text on form reset and closes the connection on destroy', async () => {
    serve(answer({ url: SERVER, token: 't' }))
    setDropInDefaults({ collab: async () => kit })
    const handle = await upgrade(`<form><textarea ${SHARED}><p>a</p></textarea></form>`)
    const setContent = vi.spyOn(handle.editor, 'setContent')

    document.querySelector('form')?.reset()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(setContent).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(IdleSocket.opened[0]?.readyState).toBe(1))

    handle.destroy()
    handles = []

    expect(IdleSocket.opened[0]?.readyState).toBe(3)
  })

  it('leaves textareas without data-collab attributes alone', async () => {
    const load = vi.fn(async () => kit)
    setDropInDefaults({ collab: load })

    const handle = await upgrade('<textarea data-editor><p>a</p></textarea>')

    expect(load).not.toHaveBeenCalled()
    expect(handle.editor.isEditable).toBe(true)
    expect('collabStatus' in handle.editor.query).toBe(false)
  })
})
