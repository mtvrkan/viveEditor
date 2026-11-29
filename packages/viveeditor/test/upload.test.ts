import { afterEach, describe, expect, it, vi } from 'vitest'
import { type TextareaEditor, upgradeTextarea } from '../src/index.js'
import { uploadFor } from '../src/upload-url.js'

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2,
  0, 0, 0, 3, 8, 6, 0, 0, 0,
])

function answer(body: unknown, init: ResponseInit = {}, type: ResponseType = 'basic'): Response {
  const response = new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  Object.defineProperty(response, 'type', { value: type })
  return response
}

function serve(response: Response) {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    init.signal?.throwIfAborted()
    return response
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function textarea(attributes: string): HTMLTextAreaElement {
  document.body.innerHTML = `<textarea data-editor ${attributes}></textarea>`
  return document.querySelector('textarea') as HTMLTextAreaElement
}

function quiet() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

const file = () => new File([PNG], 'photo.png', { type: 'image/png' })
const context = (signal = new AbortController().signal) => ({ signal, onProgress: () => {} })

let handles: TextareaEditor[] = []

afterEach(() => {
  for (const handle of handles) handle.destroy()
  handles = []
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('drop-in image uploads', () => {
  it('posts the file with the CSRF token and same-origin fetch settings', async () => {
    const fetch = serve(answer({ src: 'https://cdn.example/a.png', width: 2, height: 3 }))
    const setup = uploadFor(textarea('data-upload-url="/upload" data-upload-token="t0k3n"'))

    const result = await setup?.upload(file(), context())

    expect(result).toEqual({ src: 'https://cdn.example/a.png', width: 2, height: 3 })
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toBe(`${location.origin}/upload`)
    expect(init).toMatchObject({
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-CSRF-TOKEN': 't0k3n' },
    })
    expect((init?.body as FormData | undefined)?.get('file')).toBeInstanceOf(File)
  })

  it('gives the editor the uploader so a dropped image is sent', async () => {
    const fetch = serve(answer({ src: 'https://cdn.example/a.png' }))
    const element = textarea('data-upload-url="/upload" data-upload-token="t"')
    const handle = await upgradeTextarea(element)
    handles.push(handle)

    handle.editor.commands.uploadImages([file()])
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(handle.editor.getHTML()).toContain('https://cdn.example/a.png'))
  })

  it('refuses an upload address on another origin', () => {
    const error = quiet()

    const setup = uploadFor(textarea('data-upload-url="https://evil.example/upload"'))

    expect(setup).toBeUndefined()
    expect(error).toHaveBeenCalledOnce()
  })

  it.each([
    ['a protocol-relative address', '//evil.example/upload'],
    ['a javascript address', 'javascript:alert(1)'],
    ['an address that cannot be parsed', 'http://['],
  ])('refuses %s', (_name, url) => {
    const error = quiet()

    const setup = uploadFor(textarea(`data-upload-url="${url}"`))

    expect(setup).toBeUndefined()
    expect(error).toHaveBeenCalledOnce()
  })

  it('compares a relative address with the page origin, not a base element', () => {
    const error = quiet()
    const base = document.createElement('base')
    base.href = 'https://evil.example/'
    document.head.append(base)

    try {
      expect(uploadFor(textarea('data-upload-url="/upload"'))).toBeUndefined()
      expect(error).toHaveBeenCalledOnce()
    } finally {
      base.remove()
    }
  })

  it('still mounts the editor when the upload address cannot be parsed', async () => {
    quiet()
    const handle = await upgradeTextarea(textarea('data-upload-url="http://["'))
    handles.push(handle)

    expect(handle.editor.getHTML()).toBeDefined()
  })

  it('refuses a token that cannot be a header value', () => {
    quiet()

    expect(uploadFor(textarea('data-upload-url="/upload" data-upload-token="a b"'))).toBeUndefined()
  })

  it('leaves uploads off without an address', () => {
    expect(uploadFor(textarea(''))).toBeUndefined()
  })

  it('narrows the accepted types to known image types', () => {
    const setup = uploadFor(
      textarea('data-upload-url="/upload" data-upload-types="image/png, image/svg+xml,IMAGE/WEBP"'),
    )

    expect(setup?.mimeTypes).toEqual(['image/png', 'image/webp'])
  })

  it('refuses a type list without any supported type', () => {
    quiet()

    expect(
      uploadFor(textarea('data-upload-url="/upload" data-upload-types="image/svg+xml"')),
    ).toBeUndefined()
  })

  it('stops when the upload is aborted', async () => {
    serve(answer({ src: 'https://cdn.example/a.png' }))
    const setup = uploadFor(textarea('data-upload-url="/upload"'))
    const controller = new AbortController()
    controller.abort()

    await expect(setup?.upload(file(), context(controller.signal))).rejects.toThrow()
  })

  it.each([
    ['an opaque answer', answer({ src: 'https://cdn.example/a.png' }, {}, 'opaqueredirect')],
    ['a failed answer', answer({ message: 'no' }, { status: 422 })],
    [
      'an answer that is not JSON',
      answer('{"src":"https://cdn.example/a.png"}', { headers: { 'Content-Type': 'text/html' } }),
    ],
    ['an answer without src', answer({ url: 'https://cdn.example/a.png' })],
    ['an answer with a src that is not text', answer({ src: ['https://cdn.example/a.png'] })],
    ['an answer with a broken size', answer({ src: 'https://cdn.example/a.png', width: -1 })],
    ['an answer that is not an object', answer('"https://cdn.example/a.png"')],
  ])('refuses %s', async (_name, response) => {
    serve(response)
    const setup = uploadFor(textarea('data-upload-url="/upload"'))

    await expect(setup?.upload(file(), context())).rejects.toThrow(TypeError)
  })
})
