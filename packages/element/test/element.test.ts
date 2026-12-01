import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineViveEditor, type ViveEditorElement } from '../src/index.js'

interface FakeInternals {
  readonly form: HTMLFormElement | null
  value: unknown
  invalid: boolean
  message: string
  setFormValue(value: unknown): void
  setValidity(flags: ValidityStateFlags, message?: string): void
  checkValidity(): boolean
}

const internals = new WeakMap<HTMLElement, FakeInternals>()

HTMLElement.prototype.attachInternals = function attachInternals(this: HTMLElement) {
  const host = this
  const fake: FakeInternals = {
    get form() {
      return host.closest('form')
    },
    value: null,
    invalid: false,
    message: '',
    setFormValue(value) {
      fake.value = value
    },
    setValidity(flags, message = '') {
      fake.invalid = Object.values(flags).some(Boolean)
      fake.message = message
    },
    checkValidity: () => !fake.invalid,
  }
  internals.set(host, fake)
  return fake as unknown as ElementInternals
}

defineViveEditor()

const formValue = (element: HTMLElement): unknown => internals.get(element)?.value

async function render(html: string): Promise<ViveEditorElement> {
  document.body.innerHTML = html
  const element = document.querySelector('vive-editor')
  if (!element) throw new Error('Missing vive-editor')
  await element.ready
  return element
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('<vive-editor>', () => {
  it('starts from the value attribute with the toolbar', async () => {
    const element = await render(
      '<vive-editor value="<p><b>Merhaba</b></p>" locale="tr"></vive-editor>',
    )

    expect(element.value).toBe('<p><strong>Merhaba</strong></p>')
    expect(formValue(element)).toBe('<p><strong>Merhaba</strong></p>')
    expect(element.querySelector('[role="toolbar"]')).not.toBeNull()
  })

  it('fires input and updates the form value when the text changes', async () => {
    const element = await render('<vive-editor name="body"></vive-editor>')
    const onInput = vi.fn()
    element.addEventListener('input', onInput)

    element.editor?.setContent('<p>yeni</p>')

    expect(onInput).toHaveBeenCalledTimes(1)
    expect(formValue(element)).toBe('<p>yeni</p>')
  })

  it('returns to the first value when the form resets it', async () => {
    const element = await render('<vive-editor value="<p>ilk</p>"></vive-editor>')
    element.value = '<p>sonraki</p>'

    element.formResetCallback()

    expect(element.value).toBe('<p>ilk</p>')
  })

  it('is invalid while required and empty, with a message in the page language', async () => {
    const element = await render('<vive-editor required locale="tr"></vive-editor>')

    const before = element.checkValidity()
    const message = internals.get(element)?.message
    element.value = '<p>dolu</p>'

    expect(before).toBe(false)
    expect(message).toBe('Bu alan boş bırakılamaz.')
    expect(element.checkValidity()).toBe(true)
  })

  it('stops editing when readonly or disabled by its form', async () => {
    const element = await render('<vive-editor></vive-editor>')

    element.setAttribute('readonly', '')
    const readonly = element.editor?.isEditable
    element.removeAttribute('readonly')
    element.formDisabledCallback(true)

    expect(readonly).toBe(false)
    expect(element.editor?.isEditable).toBe(false)
  })

  it('keeps its value when it is moved to another place in the page', async () => {
    const element = await render('<div id="a"><vive-editor></vive-editor></div><div id="b"></div>')
    element.value = '<p>taşındı</p>'

    document.querySelector('#b')?.append(element)
    await vi.waitFor(() => expect(element.editor).not.toBeNull())

    expect(element.querySelectorAll('.vive-editor')).toHaveLength(1)
    expect(element.value).toBe('<p>taşındı</p>')
  })

  it('sends JSON text with format json and an empty string for an empty document', async () => {
    document.body.innerHTML =
      '<form><vive-editor format="json" name="body" required></vive-editor></form>'
    const element = document.querySelector('vive-editor') as ViveEditorElement
    element.value = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
    })
    const editor = await element.ready

    editor.setContent('<p>b</p>')
    const expected = JSON.stringify(editor.getJSON())
    const sent = formValue(element)
    element.value = ''

    expect(sent).toBe(expected)
    expect(editor.isEmpty).toBe(true)
    expect(formValue(element)).toBe('')
    expect(element.checkValidity()).toBe(false)
  })

  it('keeps the document and fires a cancelable error for text it cannot read', async () => {
    const element = await render(
      `<vive-editor format="json" value='{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]}]}'></vive-editor>`,
    )
    const before = element.value
    const codes: unknown[] = []
    element.addEventListener('error', (event) => {
      event.preventDefault()
      codes.push(((event as ErrorEvent).error as { code?: string }).code)
    })

    for (const text of ['{"type":', '{"type":"doc","content":[{"type":"table"}]}'])
      element.value = text

    expect(codes).toEqual(['INVALID_CONTENT', 'INVALID_CONTENT'])
    expect(element.editor?.getText()).toBe('a')
    expect(formValue(element)).toBe(before)
  })

  it('reads stored HTML in JSON mode and sends JSON after the first edit', async () => {
    const element = await render('<vive-editor format="json" value="<p>eski</p>"></vive-editor>')
    const editor = await element.ready

    const shown = editor.getHTML()
    editor.setContent('<p>yeni</p>')

    expect(shown).toBe('<p>eski</p>')
    expect(JSON.parse(element.value)).toEqual(editor.getJSON())
  })

  it('rejects ready and fires error when the stored JSON cannot be opened', async () => {
    document.body.innerHTML = ''
    const host = document.createElement('div')
    const element = document.createElement('vive-editor')
    element.setAttribute('format', 'json')
    element.setAttribute('value', '{"type":"doc","schemaVersion":99,"content":[]}')
    const onError = vi.fn((event: Event) => event.preventDefault())
    element.addEventListener('error', onError)
    host.append(element)

    document.body.append(host)
    const error = await element.ready.catch((reason: unknown) => reason)

    expect(error).toMatchObject({ code: 'SCHEMA_TOO_NEW' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(element.editor).toBeNull()
  })

  it('keeps JSON content through a move in the page and returns to it on form reset', async () => {
    const element = await render(
      `<div id="a"><vive-editor format="json" value='{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"ilk"}]}]}'></vive-editor></div><div id="b"></div>`,
    )
    element.editor?.setContent('<p>değişti</p>')

    document.querySelector('#b')?.append(element)
    await vi.waitFor(() => expect(element.editor).not.toBeNull())
    const moved = element.editor?.getText()
    element.formResetCallback()

    expect(moved).toBe('değişti')
    expect(element.editor?.getText()).toBe('ilk')
  })

  it('reads text that is not a JSON object as HTML and null as empty in JSON mode', async () => {
    const element = await render('<vive-editor format="json" value="2024"></vive-editor>')
    const editor = await element.ready
    const first = editor.getText()

    element.value = 'null'

    expect(first).toBe('2024')
    expect(editor.isEmpty).toBe(true)
    expect(element.value).toBe('')
  })

  it('still sends broken stored JSON with the form so the server keeps it', async () => {
    document.body.innerHTML = '<form></form>'
    const element = document.createElement('vive-editor')
    element.setAttribute('name', 'body')
    element.setAttribute('format', 'json')
    const broken = '{"type":"doc","content":[{"type":"paragraph"'
    element.setAttribute('value', broken)
    element.addEventListener('error', (event) => event.preventDefault())

    document.querySelector('form')?.append(element)
    await element.ready.catch(() => undefined)

    expect(formValue(element)).toBe(broken)
  })

  it('opens and resolves ready when a value set before ready does not fit', async () => {
    document.body.innerHTML = ''
    const element = document.createElement('vive-editor')
    element.setAttribute('format', 'json')
    element.setAttribute(
      'value',
      '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"ilk"}]}]}',
    )
    const onError = vi.fn((event: Event) => event.preventDefault())
    element.addEventListener('error', onError)
    document.body.append(element)

    element.value = '{"type":"doc","content":[{"type":"nope"}]}'
    const editor = await element.ready

    expect(editor.getText()).toBe('ilk')
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
