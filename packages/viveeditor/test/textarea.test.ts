import { createThreadStore } from '@viveeditor/ext-comments/threads'
import { Image } from '@viveeditor/ext-image'
import { commentsPanel } from '@viveeditor/ui/review'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setDropInDefaults } from '../src/defaults.js'
import {
  classicPreset,
  type TextareaEditor,
  type TextareaEditorOptions,
  upgradeAll,
  upgradeTextarea,
} from '../src/index.js'

let handles: TextareaEditor[] = []

function render(html: string): void {
  document.body.innerHTML = html
}

function field(selector = 'textarea'): HTMLTextAreaElement {
  const element = document.querySelector<HTMLTextAreaElement>(selector)
  if (!element) throw new Error(`Missing ${selector}`)
  return element
}

async function upgrade(
  textarea = field(),
  options: TextareaEditorOptions = {},
): Promise<TextareaEditor> {
  const handle = await upgradeTextarea(textarea, options)
  handles.push(handle)
  return handle
}

function submit(form: HTMLFormElement): SubmitEvent {
  const event = new SubmitEvent('submit', { bubbles: true, cancelable: true })
  form.dispatchEvent(event)
  return event
}

afterEach(() => {
  for (const handle of handles) handle.destroy()
  handles = []
  document.body.innerHTML = ''
})

describe('upgradeTextarea', () => {
  it('loads the textarea value and hides the textarea', async () => {
    render('<form><textarea name="body"><p>Merhaba <b>dünya</b></p></textarea></form>')

    const { editor, textarea } = await upgrade()

    expect(editor.getHTML()).toBe('<p>Merhaba <strong>dünya</strong></p>')
    expect(textarea.hidden).toBe(true)
    expect(document.querySelector('.vive-editor .vive-content')).not.toBeNull()
  })

  it('writes editor changes back to the textarea and fires input', async () => {
    render('<form><textarea name="body"></textarea></form>')
    const onInput = vi.fn()
    field().addEventListener('input', onInput)
    const { editor, textarea } = await upgrade()

    editor.setContent('<p>yeni içerik</p>')

    expect(textarea.value).toBe('<p>yeni içerik</p>')
    expect(onInput).toHaveBeenCalledTimes(1)
  })

  it('sanitizes hostile initial HTML coming from the server', async () => {
    render('<textarea><p onclick="x()">a<script>alert(1)</script></p></textarea>')

    const { editor } = await upgrade()

    expect(editor.getHTML()).toBe('<p>a</p>')
  })

  it('returns the same editor when upgraded twice concurrently', async () => {
    render('<textarea></textarea>')

    const [first, second] = await Promise.all([upgradeTextarea(field()), upgradeTextarea(field())])
    if (first) handles.push(first)

    expect(first).toBe(second)
    expect(document.querySelectorAll('.vive-editor')).toHaveLength(1)
  })

  it('takes its accessible name from the associated label', async () => {
    render('<label for="b">Makale metni</label><textarea id="b"></textarea>')

    await upgrade()

    const surface = document.querySelector('.vive-content')
    expect(surface?.getAttribute('aria-label')).toBe('Makale metni')
  })

  it('stays read-only for a disabled textarea', async () => {
    render('<textarea disabled><p>kilitli</p></textarea>')

    const { editor } = await upgrade()

    expect(editor.isEditable).toBe(false)
  })
})

describe('form integration', () => {
  it('blocks submit of an empty required field and marks it invalid', async () => {
    render('<form><textarea name="body" required></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    const onInvalid = vi.fn()
    field().addEventListener('vive:invalid', onInvalid)
    await upgrade()

    const event = submit(form)

    expect(event.defaultPrevented).toBe(true)
    expect(onInvalid).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.vive-content')?.getAttribute('aria-invalid')).toBe('true')
  })

  it('lets a filled required field submit and clears the invalid mark', async () => {
    render('<form><textarea name="body" required></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    const { editor } = await upgrade()
    submit(form)
    editor.setContent('<p>dolu</p>')

    const event = submit(form)

    expect(event.defaultPrevented).toBe(false)
    expect(document.querySelector('.vive-content')?.hasAttribute('aria-invalid')).toBe(false)
    expect(new FormData(form).get('body')).toBe('<p>dolu</p>')
  })

  it('restores the original content on form reset', async () => {
    render('<form><textarea name="body"><p>ilk</p></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    const { editor } = await upgrade()
    editor.setContent('<p>değişti</p>')

    form.reset()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(editor.getHTML()).toBe('<p>ilk</p>')
  })

  it('restores the textarea exactly on destroy', async () => {
    render('<form><textarea name="body" required><p>a</p></textarea></form>')
    const handle = await upgradeTextarea(field())

    handle.editor.setContent('<p>son</p>')
    handle.destroy()

    const textarea = field()
    expect(textarea.hidden).toBe(false)
    expect(textarea.required).toBe(true)
    expect(textarea.value).toBe('<p>son</p>')
    expect(document.querySelector('.vive-editor')).toBeNull()
  })
})

describe('source view in a form', () => {
  it('sends the HTML typed in the source view when a script submits the form', async () => {
    render('<form><textarea name="body"><p>eski</p></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    const { ui } = await upgrade(field(), { ui: { locale: 'en' } })
    ui?.toolbar.querySelector<HTMLButtonElement>('[data-tool="source"]')?.click()
    const source = document.querySelector<HTMLTextAreaElement>('.ve-source') as HTMLTextAreaElement
    source.value = '<p>yeni</p>'

    submit(form)

    expect(new FormData(form).get('body')).toBe('<p>yeni</p>')
  })

  it('leaves the editor alone when another form submits', async () => {
    render('<form id="a"><textarea name="body"><p>eski</p></textarea></form><form id="b"></form>')
    const { ui, editor } = await upgrade(field(), { ui: { locale: 'en' } })
    ui?.toolbar.querySelector<HTMLButtonElement>('[data-tool="source"]')?.click()
    const source = document.querySelector<HTMLTextAreaElement>('.ve-source') as HTMLTextAreaElement
    source.value = '<p>yeni</p>'

    submit(document.querySelector('#b') as HTMLFormElement)

    expect(editor.getHTML()).toBe('<p>eski</p>')
  })
})

describe('autosave from data-autosave', () => {
  it('keeps a draft under the attribute key and clears it once the form is sent', async () => {
    localStorage.clear()
    render('<form><textarea name="body" data-autosave="post-9"><p>a</p></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    const { editor, ui } = await upgrade()
    editor.commands.setTextSelection(1)
    editor.commands.insertText('b')
    await ui?.autosave?.flush()
    const stored = localStorage.getItem('viveeditor:draft:post-9')

    submit(form)

    expect(stored).toContain('"version":1')
    expect(localStorage.getItem('viveeditor:draft:post-9')).toBeNull()
  })

  it('keeps the draft when the submit is stopped', async () => {
    localStorage.clear()
    render('<form><textarea name="body" data-autosave="post-9"><p>a</p></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    form.addEventListener('submit', (event) => event.preventDefault())
    const { editor, ui } = await upgrade()
    editor.commands.setTextSelection(1)
    editor.commands.insertText('b')
    await ui?.autosave?.flush()

    submit(form)

    expect(localStorage.getItem('viveeditor:draft:post-9')).not.toBeNull()
  })

  it('does not autosave without the attribute', async () => {
    render('<form><textarea name="body"><p>a</p></textarea></form>')

    const { ui } = await upgrade()

    expect(ui?.autosave).toBeNull()
  })
})

describe('pending image uploads', () => {
  const settle = async (): Promise<void> => {
    for (let index = 0; index < 5; index++) await new Promise((resolve) => setTimeout(resolve, 0))
  }

  const pngFile = (): File => {
    const bytes = new Uint8Array(33)
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(bytes.buffer).setUint32(16, 4)
    new DataView(bytes.buffer).setUint32(20, 3)
    return new File([bytes], 'photo.png', { type: 'image/png' })
  }

  async function uploading() {
    render(
      '<form><textarea name="body"><p>Metin</p></textarea><button name="action" value="save">Kaydet</button></form>',
    )
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('button') as HTMLButtonElement
    const uploads: Array<{ resolve: (src: string) => void; reject: (error: Error) => void }> = []
    const upload = vi.fn(
      () =>
        new Promise<string>((resolve, reject) => {
          uploads.push({ resolve, reject })
        }),
    )
    const extensions = [
      ...classicPreset('en').filter((extension) => extension.name !== 'image'),
      Image.configure({ upload }),
    ]
    const handle = await upgrade(field(), { extensions })
    const requestSubmit = vi.spyOn(form, 'requestSubmit').mockImplementation(() => undefined)
    handle.editor.commands.uploadImages([pngFile()])
    await settle()
    return { form, button, uploads, handle, requestSubmit }
  }

  function submitWith(form: HTMLFormElement, submitter: HTMLElement): SubmitEvent {
    const event = new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter })
    form.dispatchEvent(event)
    return event
  }

  it('holds the submit until the upload finishes, then sends it with the same button', async () => {
    const { form, button, uploads, requestSubmit } = await uploading()

    const event = submitWith(form, button)
    const notice = document.querySelector<HTMLElement>('.vive-notice')
    expect(event.defaultPrevented).toBe(true)
    expect(notice?.hidden).toBe(false)
    expect(notice?.getAttribute('role')).toBe('status')
    expect(requestSubmit).not.toHaveBeenCalled()
    uploads[0]?.resolve('https://cdn.example.com/u/1.png')
    await settle()

    expect(requestSubmit).toHaveBeenCalledTimes(1)
    expect(requestSubmit).toHaveBeenCalledWith(button)
    expect(notice?.hidden).toBe(true)
    expect(field().value).toContain('https://cdn.example.com/u/1.png')
  })

  it('does not send the form and announces it when the upload fails', async () => {
    const { form, button, uploads, requestSubmit } = await uploading()
    const onInvalid = vi.fn()
    field().addEventListener('vive:invalid', onInvalid)
    submitWith(form, button)

    uploads[0]?.reject(new Error('offline'))
    await settle()

    const notice = document.querySelector<HTMLElement>('.vive-notice')
    expect(requestSubmit).not.toHaveBeenCalled()
    expect(notice?.hidden).toBe(false)
    expect(notice?.classList.contains('vive-error')).toBe(true)
    expect(onInvalid.mock.calls[0]?.[0].detail).toEqual({ reason: 'upload' })
  })

  it('swallows repeated submits while waiting and sends only once', async () => {
    const { form, button, uploads, requestSubmit } = await uploading()
    submitWith(form, button)

    const again = submitWith(form, button)
    uploads[0]?.resolve('https://cdn.example.com/u/1.png')
    await settle()

    expect(again.defaultPrevented).toBe(true)
    expect(requestSubmit).toHaveBeenCalledTimes(1)
  })

  it('stops waiting when the editor is destroyed', async () => {
    const { form, button, uploads, handle, requestSubmit } = await uploading()
    submitWith(form, button)

    handle.destroy()
    uploads[0]?.resolve('https://cdn.example.com/u/1.png')
    await settle()

    expect(requestSubmit).not.toHaveBeenCalled()
    expect(document.querySelector('.vive-notice')).toBeNull()
  })
})

describe('required message', () => {
  it('shows a visible message tied to the editor when a required field is empty', async () => {
    render('<form><textarea name="body" required></textarea></form>')
    const form = document.querySelector('form') as HTMLFormElement
    await upgrade()

    submit(form)

    const message = document.querySelector<HTMLElement>('.vive-error')
    const surface = document.querySelector('.vive-content')
    expect(message?.hidden).toBe(false)
    expect(message?.textContent).toBe('This field is required.')
    expect(surface?.getAttribute('aria-describedby')).toBe(message?.id)
  })

  it('uses the message from data-required-message and hides it once filled', async () => {
    render(
      '<form><textarea name="body" required data-required-message="Makale boş olamaz."></textarea></form>',
    )
    const form = document.querySelector('form') as HTMLFormElement
    const { editor } = await upgrade()
    submit(form)

    editor.setContent('<p>dolu</p>')

    const message = document.querySelector<HTMLElement>('.vive-error')
    expect(message?.textContent).toBe('Makale boş olamaz.')
    expect(message?.hidden).toBe(true)
    expect(document.querySelector('.vive-content')?.hasAttribute('aria-describedby')).toBe(false)
  })

  it('adds no message element to optional fields', async () => {
    render('<form><textarea name="body"></textarea></form>')

    await upgrade()

    expect(document.querySelector('.vive-error')).toBeNull()
  })
})

describe('interface', () => {
  it('mounts the floating toolbar by default', async () => {
    render('<textarea></textarea>')

    const { ui } = await upgrade()

    expect(ui?.toolbar.getAttribute('role')).toBe('toolbar')
    expect(document.querySelector('.vive-editor.ve-root .ve-dock')).not.toBeNull()
  })

  it('leaves the bare editor when ui is false', async () => {
    render('<textarea></textarea>')

    const { ui } = await upgrade(field(), { ui: false })

    expect(ui).toBeNull()
    expect(document.querySelector('.ve-dock')).toBeNull()
  })

  it('offers the rich content tools and the HTML source view', async () => {
    render('<textarea></textarea>')

    const { ui } = await upgrade(field(), { ui: { locale: 'en' } })

    for (const id of ['table', 'image', 'embed', 'taskList', 'search', 'source']) {
      expect(ui?.toolbar.querySelector(`[data-tool="${id}"]`), id).not.toBeNull()
    }
  })

  it('keeps tables, checklists, code and players from the server HTML', async () => {
    const html = [
      '<table><tbody><tr><th><p>A</p></th></tr></tbody></table>',
      '<pre><code class="language-js">x</code></pre>',
      '<div data-embed="youtube" data-id="dQw4w9WgXcQ"></div>',
    ].join('')
    render(`<textarea>${html}</textarea>`)

    const { editor } = await upgrade()

    expect(editor.getHTML()).toContain('<th')
    expect(editor.getHTML()).toContain('language-js')
    expect(editor.getHTML()).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ')
  })

  it('labels checkboxes in Turkish when the interface is Turkish', async () => {
    render(
      '<textarea><ul data-type="taskList"><li data-checked="false"><p>iş</p></li></ul></textarea>',
    )

    await upgrade(field(), { ui: { locale: 'tr' } })

    expect(
      document.querySelector('.vive-content input[type="checkbox"]')?.getAttribute('aria-label'),
    ).toBe('Tamamlandı')
  })
})

describe('upgradeAll', () => {
  it('upgrades only textareas marked with data-editor', async () => {
    render(
      '<textarea data-editor></textarea><textarea data-editor="classic"></textarea><textarea></textarea>',
    )

    const result = await upgradeAll()
    handles.push(...result)

    expect(result).toHaveLength(2)
    expect(document.querySelectorAll('.vive-editor')).toHaveLength(2)
  })
})

describe('drop-in defaults', () => {
  const markdown = async () => ({ markdownToHtml: () => '', toMarkdown: () => '' })
  const fileItems = (): string[] =>
    [...document.querySelectorAll('[role="menu"][aria-label="Dosya"] button')].map(
      (button) => button.textContent ?? '',
    )

  afterEach(() => setDropInDefaults({}))

  it('gives every upgraded textarea the default file loaders', async () => {
    setDropInDefaults({ files: { markdown } })
    render('<textarea></textarea>')

    await upgrade(field(), { ui: { locale: 'tr' } })

    expect(fileItems()).toContain('Markdown olarak kaydet (.md)')
  })

  it('leaves the File menu out for data-files="false"', async () => {
    setDropInDefaults({ files: { markdown } })
    render('<textarea data-files="false"></textarea>')

    await upgrade(field(), { ui: { locale: 'tr' } })

    expect(document.querySelector('[data-tool="file"]')).toBeNull()
  })
})

describe('comment threads', () => {
  const TIME = '2026-11-23T10:00:00.000Z'
  const saved = JSON.stringify([
    {
      id: 'c1',
      resolved: false,
      comments: [{ id: 'm1', author: { id: 'u1', name: 'Ada' }, body: 'Bak', created: TIME }],
    },
  ])

  afterEach(() => setDropInDefaults({}))

  function form(threads: string, attributes = 'data-user-id="u1" data-user-name="Ada"'): void {
    render(
      `<form><textarea data-threads="threads" ${attributes}><p><span data-vive-comment="c1">not</span> metin</p></textarea><input type="hidden" id="threads" name="threads"></form>`,
    )
    const input = document.querySelector<HTMLInputElement>('#threads') as HTMLInputElement
    input.value = threads
  }

  it('loads the threads field, shows the comments tool and writes changes back', async () => {
    setDropInDefaults({ review: async () => ({ commentsPanel, createThreadStore }) })
    form(saved)
    const input = document.querySelector<HTMLInputElement>('#threads') as HTMLInputElement
    const onInput = vi.fn()
    input.addEventListener('input', onInput)

    const handle = await upgrade()
    handle.editor.commands.removeComment('c1')
    document
      .querySelector<HTMLButtonElement>('[data-tool="comments"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(document.querySelector('[data-tool="comments"]')).not.toBeNull()
    expect(JSON.parse(input.value)).toEqual(JSON.parse(saved))
    expect(field().value).toBe('<p>not metin</p>')
  })

  it('reads a broken field as no threads and restores the saved threads on reset', async () => {
    const stores: ReturnType<typeof createThreadStore>[] = []
    setDropInDefaults({
      review: async () => ({
        commentsPanel,
        createThreadStore: (initial) => {
          const store = createThreadStore(initial)
          stores.push(store)
          return store
        },
      }),
    })
    form('{broken')
    const input = document.querySelector<HTMLInputElement>('#threads') as HTMLInputElement

    await upgrade()
    expect(input.value).toBe('[]')
    stores[0]?.load(JSON.parse(saved))
    expect(JSON.parse(input.value)).toHaveLength(1)
    document.querySelector('form')?.reset()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(input.value).toBe('[]')
  })

  it('keeps the editor working when the comments add-on cannot load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setDropInDefaults({ review: () => Promise.reject(new Error('offline')) })
    form(saved)

    const handle = await upgrade()

    expect(handle.ui).not.toBeNull()
    expect(document.querySelector('[data-tool="comments"]')).toBeNull()
    expect(field().value).toBe('<p><span data-vive-comment="c1">not</span> metin</p>')
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('suggestion mode', () => {
  it('starts suggesting for the named user with data-suggest', async () => {
    render('<textarea data-suggest data-user-id="u1" data-user-name="Ada"><p>metin</p></textarea>')

    const handle = await upgrade()

    expect(handle.editor.query.isSuggesting()).toBe(true)
    expect(handle.editor.query.changeAuthor()).toEqual({ id: 'u1', name: 'Ada' })
    expect(handle.editor.query.suggestionsLocked()).toBe(false)
  })

  it('locks suggestion mode with data-suggest="locked"', async () => {
    render(
      '<textarea data-suggest="locked" data-user-id="u1" data-user-name="Ada"><p>metin</p></textarea>',
    )

    const handle = await upgrade()

    expect(handle.editor.query.isSuggesting()).toBe(true)
    expect(handle.editor.query.suggestionsLocked()).toBe(true)
    expect(handle.editor.commands.setSuggesting(false)).toBe(false)
  })

  it('stays off without a user or with data-suggest="off"', async () => {
    render(
      '<textarea data-suggest></textarea><textarea id="off" data-suggest="off" data-user-id="u1" data-user-name="Ada"></textarea>',
    )

    const anonymous = await upgrade(field('textarea'))
    const off = await upgrade(field('#off'))

    expect(anonymous.editor.query.isSuggesting()).toBe(false)
    expect(off.editor.query.isSuggesting()).toBe(false)
  })

  it('locks suggestion mode for any value other than on and off', async () => {
    render(
      '<textarea id="upper" data-suggest="Locked" data-user-id="u1" data-user-name="Ada"></textarea><textarea id="typo" data-suggest="lock" data-user-id="u1" data-user-name="Ada"></textarea><textarea id="on" data-suggest=" ON " data-user-id="u1" data-user-name="Ada"></textarea>',
    )

    const upper = await upgrade(field('#upper'))
    const typo = await upgrade(field('#typo'))
    const on = await upgrade(field('#on'))

    expect(upper.editor.query.suggestionsLocked()).toBe(true)
    expect(typo.editor.query.suggestionsLocked()).toBe(true)
    expect(on.editor.query.suggestionsLocked()).toBe(false)
    expect(on.editor.query.isSuggesting()).toBe(true)
  })

  it('marks text still being composed before the form submits', async () => {
    render(
      '<form><textarea name="body" data-suggest data-user-id="u1" data-user-name="Ada"><p>ab</p></textarea></form>',
    )
    const form = document.querySelector('form') as HTMLFormElement
    const { editor } = await upgrade()
    const { view } = editor as unknown as {
      view: {
        state: {
          tr: {
            insertText(text: string, at: number): { setMeta(key: string, value: number): unknown }
          }
        }
        dispatch(transaction: unknown): void
      }
    }
    view.dispatch(view.state.tr.insertText('x', 2).setMeta('composition', 1))

    submit(form)

    expect(String(new FormData(form).get('body'))).toMatch(
      /^<p>a<ins data-vive-change="[^"]+"[^>]*>x<\/ins>b<\/p>$/,
    )
  })
})
