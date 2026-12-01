import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  ErrorHandler,
  effect,
  forwardRef,
  type InputSignal,
  type InputSignalWithTransform,
  inject,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  type WritableSignal,
} from '@angular/core'
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms'
import {
  type Editor,
  type EditorMount,
  type JSONContent,
  type MountInput,
  type MountOptions,
  type MountValue,
  mountEditor,
  type ValueFormat,
  ViveEditorError,
} from 'viveeditor'

@Component({
  selector: 'vive-ng-editor',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => ViveEditorComponent),
      multi: true,
    },
  ],
})
export class ViveEditorComponent implements ControlValueAccessor {
  readonly extensions: InputSignal<MountOptions['extensions']> = input<MountOptions['extensions']>()
  readonly ui: InputSignal<MountOptions['ui']> = input<MountOptions['ui']>()
  readonly locale: InputSignal<string | undefined> = input<string>()
  readonly label: InputSignal<string | undefined> = input<string>()
  readonly format: InputSignal<ValueFormat | undefined> = input<ValueFormat>()
  readonly readonly: InputSignalWithTransform<boolean, unknown> = input(false, {
    transform: booleanAttribute,
  })

  readonly ready: OutputEmitterRef<Editor> = output<Editor>()
  readonly editorFocus: OutputEmitterRef<Editor> = output<Editor>()
  readonly editorBlur: OutputEmitterRef<Editor> = output<Editor>()
  readonly editorError: OutputEmitterRef<unknown> = output<unknown>()

  readonly #host: ElementRef<HTMLElement> = inject(ElementRef)
  readonly #changes: ChangeDetectorRef = inject(ChangeDetectorRef)
  readonly #errors: ErrorHandler = inject(ErrorHandler)
  readonly #disabled: WritableSignal<boolean> = signal(false)
  readonly #editable: Signal<boolean> = computed(() => !this.readonly() && !this.#disabled())
  #mount: EditorMount<ValueFormat> | null = null
  #value: MountInput<ValueFormat> | undefined = undefined
  #onChange: (value: MountValue<ValueFormat>) => void = () => undefined
  #onTouched: () => void = () => undefined

  constructor() {
    afterNextRender(() => {
      const extensions = this.extensions()
      const ui = this.ui()
      const locale = this.locale()
      const label = this.label()
      const format = this.format()
      this.#mount = mountEditor<ValueFormat>(this.#host.nativeElement, {
        ...(format === undefined ? {} : { format }),
        ...(this.#value === undefined ? {} : { value: this.#value }),
        editable: this.#editable(),
        ...(extensions === undefined ? {} : { extensions }),
        ...(ui === undefined ? {} : { ui }),
        ...(locale === undefined ? {} : { locale }),
        ...(label === undefined ? {} : { label }),
        onChange: (value) => {
          this.#value = value
          this.#onChange(value)
          this.#changes.markForCheck()
        },
        onReady: (editor) => this.ready.emit(editor),
        onFocus: (editor) => this.editorFocus.emit(editor),
        onBlur: (editor) => {
          this.#onTouched()
          this.#changes.markForCheck()
          this.editorBlur.emit(editor)
        },
        onError: (error) => this.#report(error),
      })
    })
    effect(() => {
      const editable = this.#editable()
      this.#mount?.setEditable(editable)
    })
    inject(DestroyRef).onDestroy(() => {
      this.#mount?.destroy()
      this.#mount = null
    })
  }

  get editor(): Editor | null {
    return this.#mount?.editor ?? null
  }

  writeValue(value: unknown): void {
    const accepted = this.#accepted(value)
    if (accepted === undefined) {
      this.#report(
        new ViveEditorError('INVALID_CONTENT', 'The value must be a JSON object, HTML or null.'),
      )
      return
    }
    this.#value = accepted
    this.#mount?.setValue(accepted)
  }

  registerOnChange(fn: (value: MountValue<ValueFormat>) => void): void {
    this.#onChange = fn
  }

  registerOnTouched(fn: () => void): void {
    this.#onTouched = fn
  }

  setDisabledState(disabled: boolean): void {
    this.#disabled.set(disabled)
  }

  #accepted(value: unknown): MountInput<ValueFormat> | undefined {
    if (this.format() !== 'json') return typeof value === 'string' ? value : ''
    if (value === null || value === undefined || value === '') return null
    if (typeof value === 'string') return value
    if (typeof value === 'object' && !Array.isArray(value)) return value as JSONContent
    return undefined
  }

  #report(error: unknown): void {
    this.editorError.emit(error)
    this.#errors.handleError(error)
  }
}
