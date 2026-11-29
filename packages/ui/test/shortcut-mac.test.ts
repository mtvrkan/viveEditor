import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUI, type EditorUI } from '../src/index.js'
import * as panelKit from '../src/panel-kit.js'

vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15',
  })
})

let mounted: Array<{ editor: Editor; ui: EditorUI }> = []

async function mount(): Promise<{ editor: Editor; root: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, { extensions: basicExtensions, content: '<p>a</p>' })
  const ui = createUI(editor, { locale: 'en', panels: panelKit })
  mounted.push({ editor, ui })
  return { editor, root }
}

const press = (editor: Editor, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    code: 'Digit0',
    bubbles: true,
    cancelable: true,
    ...init,
  })
  editor.dom.dispatchEvent(event)
  return event
}

const shortcutList = (root: HTMLElement): HTMLElement | null =>
  root.querySelector<HTMLElement>('.ve-shortcuts')

afterEach(() => {
  for (const { editor, ui } of mounted) {
    ui.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
})

describe('shortcut list on macOS', () => {
  it('opens with Control+Option+0', async () => {
    const { editor, root } = await mount()

    const event = press(editor, { key: '0', ctrlKey: true, altKey: true })

    expect(event.defaultPrevented).toBe(true)
    expect(shortcutList(root)?.hidden).toBe(false)
  })

  it('leaves Option+0 to type its character', async () => {
    const { editor, root } = await mount()

    const event = press(editor, { key: 'º', altKey: true })

    expect(event.defaultPrevented).toBe(false)
    expect(shortcutList(root)?.hidden ?? true).toBe(true)
  })

  it('shows Control+Option+0 in the button hint and in the list', async () => {
    const { editor, root } = await mount()
    const button = root.querySelector<HTMLButtonElement>('.ve-pill [data-tool="shortcuts"]')

    press(editor, { key: '0', ctrlKey: true, altKey: true })
    const keys = [...(shortcutList(root)?.querySelectorAll('kbd') ?? [])].map(
      (item) => item.textContent,
    )

    expect(button?.getAttribute('aria-label')).toBe('Keyboard shortcuts (⌃⌥0)')
    expect(button?.getAttribute('aria-keyshortcuts')).toBe('Control+Alt+0')
    expect(keys).toContain('⌃⌥0')
    expect(keys).not.toContain('⌥0')
  })
})
