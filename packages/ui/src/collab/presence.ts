import { h, placeInDock, uniqueId } from '../dom.js'
import { format } from '../messages.js'
import type { UiPlugin } from '../plugins.js'
import { type PresenceMessages, presenceMessages } from './messages.js'

export type PresenceStatus =
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'too-large'
  | 'refused'
  | 'diverged'
  | 'denied'
  | 'reset'

export interface PresenceTooLarge {
  reason: 'update' | 'document'
  size: number
  limit: number | null
}

export interface PresenceAwareness {
  readonly clientID: number
  getStates(): Map<number, unknown>
  on(event: 'change', listener: () => void): void
  off(event: 'change', listener: () => void): void
}

export interface PresenceProvider {
  readonly status: PresenceStatus
  readonly access: 'read' | 'write' | null
  readonly user: { name: string; color: string } | null
  readonly awareness: PresenceAwareness
  readonly unsent?: boolean
  readonly tooLarge?: PresenceTooLarge | null
  reconnect?(): void
  on(name: 'status' | 'access' | 'too-large', listener: () => void): () => void
}

export interface CollabPresenceOptions {
  provider: PresenceProvider
  messages?: Partial<PresenceMessages>
}

interface Person {
  name: string
  color: string
  self: boolean
}

type State = PresenceStatus | 'read'

const COLOR = /^#[0-9a-f]{6}$/i
const NEUTRAL = '#6b7280'
const SHOWN = 3
const MAX_NAME = 100
const MB = 1_048_576

const isHidden = (code: number): boolean =>
  code < 0x20 ||
  (code >= 0x7f && code <= 0x9f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069)

function cleanName(value: unknown): string {
  if (typeof value !== 'string') return ''
  return Array.from(value)
    .filter((character) => !isHidden(character.codePointAt(0) ?? 0))
    .slice(0, MAX_NAME)
    .join('')
    .trim()
}

const channel = (hex: string): number => {
  const value = Number.parseInt(hex, 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function textOn(color: string): string {
  const light =
    0.2126 * channel(color.slice(1, 3)) +
    0.7152 * channel(color.slice(3, 5)) +
    0.0722 * channel(color.slice(5, 7))
  return (light + 0.05) / 0.05 > 1.05 / (light + 0.05) ? '#000000' : '#ffffff'
}

const userOf = (state: unknown): { name?: unknown; color?: unknown } | null => {
  const user = (state as { user?: unknown } | null)?.user
  return typeof user === 'object' && user !== null ? user : null
}

export function collabPresence(options: CollabPresenceOptions): UiPlugin {
  return (host) => {
    const { provider } = options
    const messages = presenceMessages(host.locale, options.messages)
    const locale = host.locale === 'tr' ? 'tr-TR' : 'en'

    const people = (): Person[] => {
      const list: Person[] = []
      const seen = new Set<string>()
      const add = (user: { name?: unknown; color?: unknown } | null, self: boolean): void => {
        const name = cleanName(user?.name)
        if (name === '') return
        const color =
          typeof user?.color === 'string' && COLOR.test(user.color) ? user.color : NEUTRAL
        const key = `${name}\n${color.toLowerCase()}`
        if (seen.has(key)) return
        seen.add(key)
        list.push({ name, color, self })
      }
      add(provider.user, true)
      for (const [id, state] of provider.awareness.getStates()) {
        if (id !== provider.awareness.clientID) add(userOf(state), false)
      }
      return list
    }

    const stateOf = (): State =>
      provider.status === 'connected' && provider.access === 'read' ? 'read' : provider.status

    const documentFull = (): boolean => provider.tooLarge?.reason === 'document'

    const size = (bytes: number): string => {
      const megabytes = bytes >= MB
      const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
        megabytes ? bytes / MB : Math.max(0.1, bytes / 1024),
      )
      return `${number} ${megabytes ? 'MB' : 'KB'}`
    }

    const tooLargeDetail = (): string => {
      if (documentFull()) return messages.documentFullDetail
      const change = provider.tooLarge
      const bytes = change?.size ?? 0
      return format(messages.tooLargeDetail, {
        size: size(bytes),
        limit: size(change?.limit ?? bytes),
      })
    }

    const shortLabel = (state: State): string => {
      if (state === 'read') return messages.readOnly
      if (state === 'connected') return ''
      if (state === 'too-large') return documentFull() ? messages.documentFull : messages.tooLarge
      return messages[state]
    }

    const detail = (state: State): string =>
      state === 'too-large'
        ? tooLargeDetail()
        : {
            connecting: messages.connecting,
            connected: messages.connected,
            offline: messages.offlineDetail,
            refused: messages.refusedDetail,
            diverged: messages.divergedDetail,
            denied: messages.deniedDetail,
            reset: messages.resetDetail,
            read: messages.readOnlyDetail,
          }[state]

    const avatar = (person: Person): HTMLElement => {
      const element = h('span', {
        class: 've-avatar',
        'aria-hidden': 'true',
        'data-initial': Array.from(person.name)[0]?.toLocaleUpperCase(locale) ?? '?',
      })
      element.style.setProperty('--ve-avatar', person.color)
      element.style.setProperty('--ve-avatar-text', textOn(person.color))
      return element
    }

    const avatars = h('span', { class: 've-avatars' })
    const label = h('span', { class: 've-presence-state' })
    const button = h(
      'button',
      {
        type: 'button',
        class: 've-btn ve-presence',
        'aria-haspopup': 'dialog',
        'aria-expanded': 'false',
      },
      [avatars, label],
    )
    const titleId = uniqueId('ve-presence-title')
    const list = h('ul', { class: 've-people' })
    const note = h('p', { class: 've-hint' })
    const retry = h(
      'button',
      { type: 'button', class: 've-primary ve-presence-retry', hidden: '' },
      [messages.retry],
    )
    const panel = h(
      'div',
      {
        class: 've-panel ve-presence-panel ve-glass ve-solid',
        role: 'dialog',
        'aria-labelledby': titleId,
        hidden: '',
        tabindex: '-1',
      },
      [h('h2', { class: 've-eyebrow', id: titleId }, [messages.people]), list, note, retry],
    )

    let signature = ''
    let shown: State = stateOf()
    let reached = provider.status === 'connected'

    const render = (): void => {
      const everyone = people()
      const others = everyone.filter((person) => !person.self)
      const state = stateOf()
      const next = JSON.stringify([everyone, state, provider.tooLarge ?? null])
      if (next === signature) return
      signature = next
      const visible = others.length > 0 ? others : everyone
      avatars.replaceChildren(...visible.slice(0, SHOWN).map(avatar))
      const more = (hidden: number, extra: string): HTMLElement =>
        h('span', {
          class: `ve-avatar ve-avatar-more${extra}`,
          'aria-hidden': 'true',
          'data-initial': `+${hidden}`,
        })
      if (visible.length > SHOWN) avatars.append(more(visible.length - SHOWN, ''))
      if (visible.length > 1) avatars.append(more(visible.length - 1, ' ve-avatar-compact'))
      label.textContent = shortLabel(state)
      button.dataset.state = state
      const count =
        others.length === 0
          ? messages.alone
          : others.length === 1
            ? messages.oneOther
            : format(messages.others, { count: String(others.length) })
      const summary = [shortLabel(state), count, detail(state)]
        .filter((part, index, all) => part !== '' && all.indexOf(part) === index)
        .join('. ')
      button.setAttribute('aria-label', summary)
      button.title = summary
      list.replaceChildren(
        ...everyone.map((person) =>
          h('li', { class: 've-person' }, [
            avatar(person),
            h('span', { class: 've-person-name' }, [person.name]),
            person.self ? h('span', { class: 've-person-you' }, [`(${messages.you})`]) : null,
          ]),
        ),
      )
      note.textContent = state === 'connected' ? '' : detail(state)
      const retryHidden = state !== 'too-large' || !provider.reconnect
      if (retryHidden && document.activeElement === retry) panel.focus()
      retry.hidden = retryHidden
    }

    let guarding = false
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault()
      event.returnValue = ''
    }
    const guardUnload = (): void => {
      const unsent = provider.unsent === true
      if (unsent === guarding) return
      guarding = unsent
      if (unsent) window.addEventListener('beforeunload', warn)
      else window.removeEventListener('beforeunload', warn)
    }

    const announce = (): void => {
      const state = stateOf()
      if (state === shown) return
      const before = shown
      shown = state
      if (state === 'connected') {
        if (before === 'read') host.announce(messages.writable)
        else if (reached) host.announce(messages.restored)
        reached = true
        return
      }
      if (state === 'read') reached = true
      if (state !== 'connecting') host.announce(detail(state))
    }

    const refresh = (): void => {
      render()
      announce()
      guardUnload()
    }

    const isOpen = (): boolean => !panel.hidden
    const close = (returnFocus: boolean): void => {
      if (!isOpen()) return
      panel.hidden = true
      button.setAttribute('aria-expanded', 'false')
      if (returnFocus) button.focus()
    }
    const open = (): void => {
      host.closeFloating()
      const dock = host.root.querySelector<HTMLElement>(':scope > .ve-dock') ?? host.root
      if (panel.parentElement !== dock) dock.append(panel)
      panel.hidden = false
      button.setAttribute('aria-expanded', 'true')
      placeInDock(panel, button, dock)
      panel.focus()
    }

    const outside = (event: Event): void => {
      const target = event.target as Node
      if (isOpen() && !panel.contains(target) && !button.contains(target)) close(false)
    }

    button.addEventListener('click', () => (isOpen() ? close(true) : open()))
    retry.addEventListener('click', () => provider.reconnect?.())
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close(true)
    })
    panel.addEventListener('focusout', (event) => {
      const next = event.relatedTarget as Node | null
      if (next && !panel.contains(next) && !button.contains(next)) close(false)
    })
    document.addEventListener('pointerdown', outside)
    provider.awareness.on('change', render)
    const stops = [
      provider.on('status', refresh),
      provider.on('access', refresh),
      provider.on('too-large', refresh),
    ]
    render()
    guardUnload()

    return {
      toolbar: [button],
      isOpen,
      destroy() {
        document.removeEventListener('pointerdown', outside)
        provider.awareness.off('change', render)
        for (const stop of stops) stop()
        window.removeEventListener('beforeunload', warn)
        panel.remove()
      },
    }
  }
}
