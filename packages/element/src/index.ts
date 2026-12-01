import {
  type Editor,
  type EditorMount,
  type JSONContent,
  type MountInput,
  type MountValue,
  mountEditor,
  resolveLocale,
  type ValueFormat,
  ViveEditorError,
} from 'viveeditor'

const REQUIRED_MESSAGES = {
  tr: 'Bu alan boş bırakılamaz.',
  en: 'This field is required.',
} as const

export class ViveEditorElement extends HTMLElement {
  static readonly formAssociated: boolean = true
  static readonly observedAttributes: readonly string[] = ['readonly', 'disabled', 'required']

  readonly #internals: ElementInternals
  #mount: EditorMount<ValueFormat> | null = null
  #format: ValueFormat | null = null
  #value: string | null = null
  #initial: string | null = null
  #formDisabled = false
  #focusValue = ''
  #ready: Promise<Editor>
  #resolveReady: (editor: Editor) => void = () => undefined
  #rejectReady: (error: unknown) => void = () => undefined

  constructor() {
    super()
    this.#internals = this.attachInternals()
    this.#ready = new Promise((resolve, reject) => {
      this.#resolveReady = resolve
      this.#rejectReady = reject
    })
    this.#ready.catch(() => undefined)
  }

  get value(): string {
    if (this.#mount) return this.#text(this.#mount.getValue())
    return this.#value ?? this.getAttribute('value') ?? ''
  }

  set value(text: string) {
    const next = String(text)
    let content: MountInput<ValueFormat>
    try {
      content = this.#content(next)
    } catch (error) {
      this.#report(error)
      return
    }
    this.#value = next
    this.#mount?.setValue(content)
    this.#sync()
  }

  get editor(): Editor | null {
    return this.#mount?.editor ?? null
  }

  get ready(): Promise<Editor> {
    return this.#ready
  }

  get form(): HTMLFormElement | null {
    return this.#internals.form
  }

  get name(): string {
    return this.getAttribute('name') ?? ''
  }

  get validity(): ValidityState {
    return this.#internals.validity
  }

  get validationMessage(): string {
    return this.#internals.validationMessage
  }

  checkValidity(): boolean {
    return this.#internals.checkValidity()
  }

  reportValidity(): boolean {
    return this.#internals.reportValidity()
  }

  override focus(options?: FocusOptions): void {
    if (this.editor) this.editor.focus()
    else super.focus(options)
  }

  connectedCallback(): void {
    if (this.#mount) return
    this.#initial ??= this.getAttribute('value') ?? ''
    const locale = this.getAttribute('locale') ?? undefined
    const label = this.getAttribute('label') ?? this.getAttribute('aria-label') ?? undefined
    this.#format = this.getAttribute('format') === 'json' ? 'json' : 'html'
    let value: MountInput<ValueFormat>
    try {
      value = this.#content(this.#value ?? this.#initial)
    } catch (error) {
      this.#sync()
      this.#rejectReady(error)
      this.#report(error)
      return
    }
    this.#mount = mountEditor<ValueFormat>(this, {
      format: this.#format,
      value,
      editable: this.#editable(),
      ...(locale === undefined ? {} : { locale }),
      ...(label === undefined ? {} : { label }),
      ...(this.getAttribute('toolbar') === 'false' ? { ui: false as const } : {}),
      onChange: () => {
        this.#sync()
        this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      },
      onFocus: () => {
        this.#focusValue = this.value
      },
      onBlur: () => {
        if (this.value !== this.#focusValue) {
          this.dispatchEvent(new Event('change', { bubbles: true }))
        }
      },
      onReady: (editor) => {
        this.#sync()
        this.#resolveReady(editor)
      },
      onError: (error) => {
        if (!this.#mount?.editor) this.#rejectReady(error)
        this.#report(error)
      },
    })
    this.#sync()
  }

  disconnectedCallback(): void {
    if (!this.#mount) return
    this.#value = this.#text(this.#mount.getValue())
    this.#mount.destroy()
    this.#mount = null
  }

  attributeChangedCallback(): void {
    this.#mount?.setEditable(this.#editable())
    this.#sync()
  }

  formResetCallback(): void {
    this.value = this.#initial ?? this.getAttribute('value') ?? ''
  }

  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled
    this.#mount?.setEditable(this.#editable())
  }

  formStateRestoreCallback(state: unknown): void {
    if (typeof state === 'string') this.value = state
  }

  #json(): boolean {
    return (this.#format ?? this.getAttribute('format')) === 'json'
  }

  #text(value: MountInput<ValueFormat> | MountValue<ValueFormat>): string {
    if (typeof value === 'string') return value
    return value === null ? '' : JSON.stringify(value)
  }

  #content(text: string): MountInput<ValueFormat> {
    if (!this.#json()) return text
    const trimmed = text.trim()
    if (trimmed === '' || trimmed === 'null') return null
    if (!trimmed.startsWith('{')) return text
    try {
      return JSON.parse(trimmed) as JSONContent
    } catch (cause) {
      throw new ViveEditorError('INVALID_CONTENT', 'The value is not valid JSON.', { cause })
    }
  }

  #report(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    const event = new ErrorEvent('error', { error, message, cancelable: true })
    if (this.dispatchEvent(event)) {
      queueMicrotask(() => {
        throw error
      })
    }
  }

  #editable(): boolean {
    return !this.#formDisabled && !this.hasAttribute('readonly') && !this.hasAttribute('disabled')
  }

  #sync(): void {
    const value = this.value
    this.#internals.setFormValue(value)
    if (this.hasAttribute('required') && value === '') {
      const message = REQUIRED_MESSAGES[resolveLocale(this.getAttribute('locale') ?? undefined)]
      const anchor = this.editor?.dom
      this.#internals.setValidity({ valueMissing: true }, message, anchor)
    } else {
      this.#internals.setValidity({})
    }
  }
}

export function defineViveEditor(tag = 'vive-editor'): CustomElementConstructor {
  const existing = customElements.get(tag)
  if (existing) return existing
  const element = class extends ViveEditorElement {}
  customElements.define(tag, element)
  adoptDefaultStyle(tag)
  return element
}

function adoptDefaultStyle(tag: string): void {
  if (typeof CSSStyleSheet === 'undefined' || !Array.isArray(document.adoptedStyleSheets)) return
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`:where(${tag}){display:block;min-width:0}`)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

declare global {
  interface HTMLElementTagNameMap {
    'vive-editor': ViveEditorElement
  }
}
