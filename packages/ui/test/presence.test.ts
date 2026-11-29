import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type CollabPresenceOptions,
  collabPresence,
  type PresenceProvider,
  type PresenceStatus,
  type PresenceTooLarge,
} from '../src/collab/index.js'
import { createUI, type EditorUI } from '../src/index.js'

interface FakeProvider extends PresenceProvider {
  status: PresenceStatus
  access: 'read' | 'write' | null
  states: Map<number, unknown>
  unsent: boolean
  tooLarge: PresenceTooLarge | null
  retried: number
  hold(change: PresenceTooLarge | null): void
  set(status: PresenceStatus, access?: 'read' | 'write' | null): void
  join(id: number, user: unknown): void
  leave(id: number): void
  listeners(): number
}

function fakeProvider(): FakeProvider {
  const change = new Set<() => void>()
  const events = new Map<string, Set<() => void>>()
  const states = new Map<number, unknown>([[1, { user: { name: 'Ada', color: '#1d4ed8' } }]])
  const emit = (name: string): void => {
    for (const listener of events.get(name) ?? []) listener()
  }
  const provider: FakeProvider = {
    status: 'connecting',
    access: null,
    user: { name: 'Ada', color: '#1d4ed8' },
    states,
    unsent: false,
    tooLarge: null,
    retried: 0,
    reconnect() {
      provider.retried += 1
    },
    hold(change) {
      provider.tooLarge = change
      provider.unsent = change !== null
      provider.status = change ? 'too-large' : 'connected'
      emit('too-large')
      emit('status')
    },
    awareness: {
      clientID: 1,
      getStates: () => states,
      on: (_event, listener) => change.add(listener),
      off: (_event, listener) => change.delete(listener),
    },
    on(name, listener) {
      const set = events.get(name) ?? new Set()
      events.set(name, set)
      set.add(listener)
      return () => set.delete(listener)
    },
    set(status, access = provider.access) {
      const accessChanged = access !== provider.access
      provider.status = status
      provider.access = access
      emit('status')
      if (accessChanged) emit('access')
    },
    join(id, user) {
      states.set(id, { user })
      for (const listener of change) listener()
    },
    leave(id) {
      states.delete(id)
      for (const listener of change) listener()
    },
    listeners: () => change.size + [...events.values()].reduce((sum, set) => sum + set.size, 0),
  }
  return provider
}

let mounted: Array<{ editor: Editor; ui: EditorUI }> = []
const destroyed = new WeakSet<EditorUI>()

afterEach(() => {
  for (const { editor, ui } of mounted) {
    if (!destroyed.has(ui)) ui.destroy()
    editor.destroy()
  }
  mounted = []
  document.body.innerHTML = ''
})

async function mount(
  provider: FakeProvider,
  options: Partial<CollabPresenceOptions> = {},
  locale: 'tr' | 'en' = 'tr',
): Promise<{ ui: EditorUI; root: HTMLElement; button: HTMLButtonElement; status: HTMLElement }> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, { extensions: basicExtensions, content: '<p>a</p>' })
  const ui = createUI(editor, { locale, plugins: [collabPresence({ provider, ...options })] })
  mounted.push({ editor, ui })
  const button = root.querySelector<HTMLButtonElement>('.ve-presence')
  const status = root.querySelector<HTMLElement>('.ve-sr[role="status"]')
  if (!button || !status) throw new Error('presence not mounted')
  return { ui, root, button, status }
}

describe('collab presence', () => {
  it('sits in the toolbar and lists the people in the document', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    provider.join(2, { name: 'Bob', color: '#ffcc00' })
    const { root, button } = await mount(provider)

    expect(button.closest('[role="toolbar"]')).not.toBeNull()
    expect(button.getAttribute('aria-label')).toBe('Burada 1 kişi daha var. Bağlı')
    const avatars = button.querySelectorAll<HTMLElement>('.ve-avatar')
    expect([...avatars].map((avatar) => avatar.dataset.initial)).toEqual(['B'])
    expect(avatars[0]?.style.getPropertyValue('--ve-avatar')).toBe('#ffcc00')
    expect(avatars[0]?.style.getPropertyValue('--ve-avatar-text')).toBe('#000000')

    button.click()
    const panel = root.querySelector<HTMLElement>('.ve-presence-panel')
    expect(panel?.hidden).toBe(false)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(panel)
    expect(
      [...(panel?.querySelectorAll('.ve-person') ?? [])].map((item) => item.textContent),
    ).toEqual(['Ada(siz)', 'Bob'])
  })

  it('keeps the people button but hides the editing tools while read-only', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'read')
    const { ui, root, button } = await mount(provider)
    const editor = mounted[mounted.length - 1]?.editor
    const visibleTools = () =>
      [...root.querySelectorAll<HTMLElement>('.ve-pill [data-tool]')].filter(
        (tool) => !tool.hidden && !tool.closest('[hidden]'),
      )
    expect(visibleTools().length).toBeGreaterThan(0)

    editor?.setEditable(false)
    ui.refresh()

    expect(root.querySelector<HTMLElement>('.ve-dock')?.hidden).toBe(false)
    expect(button.closest('[hidden]')).toBeNull()
    expect(visibleTools()).toEqual([])
    expect(root.querySelector<HTMLElement>('.ve-more')?.closest('[hidden]')).not.toBeNull()

    editor?.setEditable(true)
    ui.refresh()

    expect(visibleTools().length).toBeGreaterThan(0)
  })

  it('shows only you when nobody else is here', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { button } = await mount(provider, {}, 'en')

    expect(button.getAttribute('aria-label')).toBe('Only you are here. Connected')
    expect(
      [...button.querySelectorAll<HTMLElement>('.ve-avatar')].map((item) => item.dataset.initial),
    ).toEqual(['A'])
  })

  it('folds more than three people into a count and follows joins and leaves', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { button } = await mount(provider)
    for (const [id, name] of [
      [2, 'Bob'],
      [3, 'Cem'],
      [4, 'Deniz'],
      [5, 'Ece'],
    ] as const) {
      provider.join(id, { name, color: '#123456' })
    }

    expect(
      [...button.querySelectorAll<HTMLElement>('.ve-avatar')].map((item) => item.dataset.initial),
    ).toEqual(['B', 'C', 'D', '+1', '+3'])
    expect(button.getAttribute('aria-label')).toBe('Burada 4 kişi daha var. Bağlı')

    provider.leave(5)
    provider.leave(4)
    expect(
      [...button.querySelectorAll<HTMLElement>('.ve-avatar')].map((item) => item.dataset.initial),
    ).toEqual(['B', 'C', '+1'])
  })

  it('cleans names, refuses bad colors and merges the same person in two tabs', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    provider.join(2, { name: '‮evil\u0000 ', color: 'red; background: url(x)' })
    provider.join(3, { name: 'Ada', color: '#1d4ed8' })
    provider.join(4, { name: '   ', color: '#000000' })
    provider.join(5, 'not a user')
    const { root, button } = await mount(provider)

    button.click()
    const names = [...root.querySelectorAll('.ve-person-name')].map((item) => item.textContent)
    expect(names).toEqual(['Ada', 'evil'])
    const evil = button.querySelector<HTMLElement>('.ve-avatar')
    expect(evil?.style.getPropertyValue('--ve-avatar')).toBe('#6b7280')
    expect(root.querySelector('.ve-presence-panel')?.innerHTML).not.toContain('url(')
  })

  it('shows and announces connection and access changes', async () => {
    const provider = fakeProvider()
    const { button, status } = await mount(provider)
    const label = button.querySelector('.ve-presence-state')

    expect(button.dataset.state).toBe('connecting')
    expect(label?.textContent).toBe('Bağlanıyor…')
    expect(status.textContent).toBe('')

    provider.set('connected', 'write')
    expect(label?.textContent).toBe('')
    expect(status.textContent).toBe('')

    provider.set('offline')
    expect(button.dataset.state).toBe('offline')
    expect(label?.textContent).toBe('Çevrimdışı')
    expect(status.textContent).toContain('Bağlantı koptu')

    provider.set('connecting')
    provider.set('connected')
    expect(status.textContent).toBe('Bağlantı yeniden kuruldu.')

    provider.set('connected', 'read')
    expect(label?.textContent).toBe('Salt okunur')
    expect(status.textContent).toBe('Bu belgeyi okuyabilir ama düzenleyemezsiniz.')

    provider.set('connected', 'write')
    expect(status.textContent).toBe('Bu belgeyi yeniden düzenleyebilirsiniz.')

    provider.set('refused')
    expect(button.dataset.state).toBe('refused')
    expect(label?.textContent).toBe('Değişiklik reddedildi')
    expect(status.textContent).toContain('Sunucu son değişikliğinizi kabul etmedi')

    provider.set('denied')
    expect(button.dataset.state).toBe('denied')
    expect(status.textContent).toBe('Bu belgeye artık erişiminiz yok.')
  })

  it('shows a change too large to share, offers to try again and guards leaving the page', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { root, button, status } = await mount(provider)
    button.click()
    const retry = root.querySelector<HTMLButtonElement>('.ve-presence-retry')
    expect(retry?.hidden).toBe(true)
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leaving()).toBe(false)

    provider.hold({ reason: 'update', size: 1_500_000, limit: 1_048_576 })

    expect(button.dataset.state).toBe('too-large')
    expect(button.querySelector('.ve-presence-state')?.textContent).toBe(
      'Paylaşılamayacak kadar büyük',
    )
    expect(status.textContent).toBe(
      'Son değişikliğiniz (1,4 MB) sunucunun kabul ettiğinden (1 MB) büyük ve yalnızca bu cihazda duruyor. Geri alın ya da bir kısmını silin; sığınca kendiliğinden gönderilir.',
    )
    expect(retry?.hidden).toBe(false)
    retry?.click()
    expect(provider.retried).toBe(1)
    expect(leaving()).toBe(true)

    provider.hold({ reason: 'document', size: 2048, limit: null })
    expect(button.querySelector('.ve-presence-state')?.textContent).toBe('Belge dolu')
    expect(root.querySelector('.ve-presence-panel .ve-hint')?.textContent).toContain(
      'izin verdiği boyuta ulaştı',
    )

    provider.hold(null)
    expect(retry?.hidden).toBe(true)
    expect(leaving()).toBe(false)
  })

  it('tells the size of a held change in English', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { button } = await mount(provider, {}, 'en')

    provider.hold({ reason: 'update', size: 600_000, limit: 524_288 })

    expect(button.querySelector('.ve-presence-state')?.textContent).toBe('Too large to share')
    expect(button.getAttribute('aria-label')).toContain(
      'Your last change (585.9 KB) is larger than the server accepts (512 KB)',
    )
  })

  it('starts the button name with the visible state so voice control can find it', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { button } = await mount(provider, {}, 'en')

    provider.set('offline')

    const visible = button.querySelector('.ve-presence-state')?.textContent ?? ''
    expect(visible).not.toBe('')
    expect(button.getAttribute('aria-label')?.startsWith(`${visible}. `)).toBe(true)
  })

  it('keeps focus in the panel when the retry button disappears under it', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { root, button } = await mount(provider, {}, 'en')
    provider.hold({ reason: 'update', size: 600_000, limit: 524_288 })
    button.click()
    const panel = root.querySelector<HTMLElement>('.ve-presence-panel')
    panel?.querySelector<HTMLButtonElement>('.ve-presence-retry')?.focus()

    provider.hold(null)

    expect(document.activeElement).toBe(panel)
    expect(panel?.hidden).toBe(false)
  })

  it('tells the reader the document was reset and keeps the note in the panel', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { root, button, status } = await mount(provider, {}, 'en')

    provider.set('reset')
    expect(button.querySelector('.ve-presence-state')?.textContent).toBe('Reload')
    expect(status.textContent).toBe('This document was replaced on the server. Reload the page.')
    button.click()
    expect(root.querySelector('.ve-presence-panel .ve-hint')?.textContent).toBe(status.textContent)
  })

  it('tells the writer the copy is out of sync and to copy the text, in both languages', async () => {
    const english = fakeProvider()
    english.set('connected', 'write')
    const turkish = fakeProvider()
    turkish.set('connected', 'write')
    const en = await mount(english, {}, 'en')
    const tr = await mount(turkish)

    english.set('diverged')
    turkish.set('diverged')

    expect(en.button.dataset.state).toBe('diverged')
    expect(en.button.querySelector('.ve-presence-state')?.textContent).toBe(
      'Out of sync — copy your text',
    )
    expect(en.status.textContent).toContain('copy it before you reload the page')
    expect(tr.button.querySelector('.ve-presence-state')?.textContent).toBe(
      'Eşitlenemedi — metninizi kopyalayın',
    )
    expect(tr.status.textContent).toContain('sayfayı yenilemeden önce kopyalayın')
  })

  it('closes on Escape, outside clicks and focus leaving', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { root, button } = await mount(provider)
    const panel = (): HTMLElement | null => root.querySelector('.ve-presence-panel')

    button.click()
    panel()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(panel()?.hidden).toBe(true)
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')

    button.click()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(panel()?.hidden).toBe(true)

    button.click()
    const other = document.createElement('button')
    document.body.append(other)
    panel()?.dispatchEvent(new FocusEvent('focusout', { relatedTarget: other }))
    expect(panel()?.hidden).toBe(true)
  })

  it('uses custom messages', async () => {
    const provider = fakeProvider()
    provider.set('offline')
    const { button } = await mount(provider, { messages: { offline: 'Bağlantı yok' } })

    expect(button.querySelector('.ve-presence-state')?.textContent).toBe('Bağlantı yok')
  })

  it('stops listening and removes its panel on destroy', async () => {
    const provider = fakeProvider()
    provider.set('connected', 'write')
    const { ui, root, button } = await mount(provider)
    button.click()

    ui.destroy()
    destroyed.add(ui)

    expect(provider.listeners()).toBe(0)
    expect(root.querySelector('.ve-presence-panel')).toBeNull()
  })
})
