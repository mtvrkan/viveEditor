import { h, uniqueId } from '../dom.js'
import type { UiPluginHost } from '../plugins.js'
import type { ReviewMessages } from './messages.js'
import { avatar, type ReviewButton, relativeTime } from './shared.js'

export interface SuggestionAuthor {
  id: string
  name: string
}

interface TrackedChangeView {
  id: string
  kind: 'insert' | 'delete' | 'replace'
  author: string
  name: string
  time: string
  from: number
  to: number
  inserted: string
  deleted: string
}

export interface SuggestionsContext {
  host: UiPluginHost
  messages: ReviewMessages
  locale: string
  button: ReviewButton
  currentUser(): SuggestionAuthor | null
  say(text: string): void
  fallback(): void
}

export interface SuggestionsSection {
  readonly list: HTMLElement
  readonly actions: HTMLElement
  count(): number
  render(force: boolean): void
  markActive(scroll: boolean): void
  syncActive(focused: boolean): void
  sync(): void
  toggle(): void
}

const MAX_SHOWN = 48
const VOWELS = 'aıoueiöü'

export const hasTrackChanges = (host: UiPluginHost): boolean =>
  host.commands.has('acceptChange') && host.editor.schema.marks.insertion !== undefined

function owner(name: string, locale: string): string {
  if (!locale.startsWith('tr')) return `${name}'s`
  const letters = [...name.toLocaleLowerCase('tr-TR')]
  const last = letters.filter((letter) => VOWELS.includes(letter)).at(-1) ?? 'i'
  const vowel = 'aı'.includes(last)
    ? 'ı'
    : 'ei'.includes(last)
      ? 'i'
      : 'ou'.includes(last)
        ? 'u'
        : 'ü'
  const buffer = VOWELS.includes(letters.at(-1) ?? '') ? 'n' : ''
  return `${name}'${buffer}${vowel}n`
}

function shown(text: string): string {
  const flat = text.replaceAll('\n', '¶')
  const characters = [...flat]
  return characters.length > MAX_SHOWN ? `${characters.slice(0, MAX_SHOWN).join('')}…` : flat
}

function describe(change: TrackedChangeView, messages: ReviewMessages): string {
  const template =
    change.kind === 'insert'
      ? messages.inserted
      : change.kind === 'delete'
        ? messages.deleted
        : messages.replaced
  const values: Record<string, string> = {
    '{inserted}': shown(change.inserted),
    '{deleted}': shown(change.deleted),
  }
  return template.replace(/\{inserted\}|\{deleted\}/g, (token) => values[token] ?? token)
}

export function createSuggestions(context: SuggestionsContext): SuggestionsSection {
  const { host, messages, locale, button } = context
  const { editor, commands, root } = host
  let signature = ''
  let keys: readonly string[] = []
  let active: string | null = null
  let refusals = Number(commands.query('suggestionRefusals') ?? 0)

  const changes = (): readonly TrackedChangeView[] =>
    (commands.query('changes') as readonly TrackedChangeView[] | undefined) ?? []
  const locked = (): boolean => commands.query('suggestionsLocked') === true
  const suggesting = (): boolean => commands.query('isSuggesting') === true
  const canResolve = (): boolean => editor.isEditable && context.currentUser() !== null && !locked()

  const resolve = (accept: boolean, id: string | null): void => {
    if (!canResolve()) return
    const done =
      id === null
        ? commands.run(accept ? 'acceptAllChanges' : 'rejectAllChanges')
        : commands.run(accept ? 'acceptChange' : 'rejectChange', id)
    if (!done) return
    render(true)
    host.announce(
      id === null
        ? accept
          ? messages.acceptedAll
          : messages.rejectedAll
        : accept
          ? messages.accepted
          : messages.rejected,
    )
  }

  const acceptAll = button(messages.acceptAll, 've-quiet', 'bulk-accept', () => resolve(true, null))
  const rejectAll = button(messages.rejectAll, 've-quiet', 'bulk-reject', () =>
    resolve(false, null),
  )
  const actions = h('div', { class: 've-review-row ve-review-bulk' }, [acceptAll, rejectAll])
  const list = h('div', { class: 've-review-list' })

  const reveal = (id: string): void => {
    for (const element of editor.dom.querySelectorAll<HTMLElement>('[data-vive-change]')) {
      if (element.dataset.viveChange !== id) continue
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      return
    }
  }

  const select = (change: TrackedChangeView, focus: boolean): void => {
    active = change.id
    commands.run('setTextSelection', change.from)
    reveal(change.id)
    markActive(false)
    if (focus && !editor.isDestroyed) editor.focus()
  }

  const card = (change: TrackedChangeView, writable: boolean): HTMLElement => {
    const user = context.currentUser()
    const own = user !== null && user.id === change.author
    const name = own ? `${change.name} (${messages.you})` : change.name
    const description = describe(change, messages)
    const meta = h('div', { class: 've-review-meta' }, [
      avatar(change.author, change.name, locale),
      h('span', { class: 've-review-author' }, [name]),
    ])
    if (!Number.isNaN(Date.parse(change.time))) {
      const time = relativeTime(change.time, locale)
      meta.append(h('time', { datetime: change.time, title: time.title }, [time.text]))
    }
    const text = button(
      description,
      've-review-quote ve-review-change',
      `change-${change.id}`,
      () => select(change, true),
    )
    text.title = messages.goToText
    text.id = uniqueId('ve-review-change')
    const element = h(
      'article',
      {
        class: 've-review-card',
        'data-change': change.id,
        'data-kind': change.kind,
        'aria-label': `${change.name}: ${description}`,
      },
      [meta, text],
    )
    if (writable) {
      const label = owner(change.name, locale)
      const accept = button(messages.accept, 've-quiet', `accept-${change.id}`, () =>
        resolve(true, change.id),
      )
      accept.setAttribute(
        'aria-label',
        messages.acceptOne.replace('{owner}', () => label),
      )
      accept.setAttribute('aria-describedby', text.id)
      const reject = button(messages.reject, 've-quiet', `reject-${change.id}`, () =>
        resolve(false, change.id),
      )
      reject.setAttribute(
        'aria-label',
        messages.rejectOne.replace('{owner}', () => label),
      )
      reject.setAttribute('aria-describedby', text.id)
      element.append(h('div', { class: 've-review-row' }, [accept, reject]))
    }
    element.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button')) return
      select(change, false)
    })
    return element
  }

  const markActive = (scroll: boolean): void => {
    for (const element of list.querySelectorAll<HTMLElement>('[data-change]')) {
      const current = element.dataset.change === active
      element.classList.toggle('is-active', current)
      if (current) element.setAttribute('aria-current', 'true')
      else element.removeAttribute('aria-current')
      if (current && scroll) element.scrollIntoView?.({ block: 'nearest' })
    }
  }

  const keyOf = (item: TrackedChangeView): string =>
    [item.id, item.kind, item.author, item.name, item.time, item.inserted, item.deleted].join(
      '\u0000',
    )

  const refreshCards = (
    items: readonly TrackedChangeView[],
    itemKeys: readonly string[],
    writable: boolean,
  ): void => {
    const elements = [...list.children]
    itemKeys.forEach((key, index) => {
      const item = items[index]
      const current = elements[index]
      if (key === keys[index] || !item || !(current instanceof HTMLElement)) return
      const focused = document.activeElement as HTMLElement | null
      const focusKey = current.contains(focused) ? focused?.dataset.key : undefined
      const replacement = card(item, writable)
      current.replaceWith(replacement)
      if (focusKey) replacement.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus()
    })
    keys = itemKeys
  }

  const render = (force: boolean): void => {
    const items = changes()
    const writable = canResolve()
    const itemKeys = items.map(keyOf)
    const next = [
      writable ? 'w' : '',
      context.currentUser()?.id ?? '',
      items.map((item) => item.id).join('\u0001'),
    ].join('\u0002')
    actions.hidden = !writable || items.length === 0
    if (!force && next === signature) {
      refreshCards(items, itemKeys, writable)
      markActive(false)
      return
    }
    signature = next
    keys = itemKeys
    const focused = document.activeElement as HTMLElement | null
    const inside = focused !== null && (list.contains(focused) || actions.contains(focused))
    const key = inside ? focused?.dataset.key : undefined
    const cards = [...list.querySelectorAll('[data-change]')]
    const position = cards.findIndex((element) => element.contains(focused))
    list.replaceChildren(
      ...(items.length === 0
        ? [h('p', { class: 've-empty' }, [messages.emptySuggestions])]
        : items.map((item) => card(item, writable))),
    )
    markActive(false)
    if (!inside) return
    const target = key
      ? (list.querySelector<HTMLElement>(`[data-key="${key}"]`) ??
        (actions.hidden ? null : actions.querySelector<HTMLElement>(`[data-key="${key}"]`)))
      : null
    if (target) {
      target.focus()
      return
    }
    const remaining = list.querySelectorAll<HTMLElement>('[data-change]')
    const nearest = remaining[Math.min(Math.max(position, 0), remaining.length - 1)]
    const fallback = nearest?.querySelector<HTMLElement>(
      key?.startsWith('reject') ? '[data-key^="reject-"]' : '[data-key^="accept-"]',
    )
    if (fallback) fallback.focus()
    else context.fallback()
  }

  const syncActive = (focused: boolean): void => {
    if (!focused) return
    const ids = (commands.query('changesAt') as readonly string[] | undefined) ?? []
    const next = active !== null && ids.includes(active) ? active : (ids[0] ?? null)
    if (next === active) return
    active = next
    markActive(true)
  }

  const toolButtons = (): HTMLButtonElement[] => [
    ...root.querySelectorAll<HTMLButtonElement>('[data-tool="suggest"]'),
  ]

  const sync = (): void => {
    const on = suggesting()
    const disabled = locked() || !editor.isEditable || context.currentUser() === null
    for (const element of toolButtons()) {
      element.setAttribute('aria-pressed', String(on))
      element.setAttribute('aria-disabled', String(disabled))
    }
    const total = Number(commands.query('suggestionRefusals') ?? 0)
    if (total > refusals) context.say(messages.suggestRefused)
    refusals = total
  }

  const toggle = (): void => {
    if (locked() || !editor.isEditable || context.currentUser() === null) return
    if (!commands.run('toggleSuggesting')) return
    host.announce(suggesting() ? messages.suggestingOn : messages.suggestingOff)
    sync()
  }

  return {
    list,
    actions,
    count: () => changes().length,
    render,
    markActive,
    syncActive,
    sync,
    toggle,
  }
}
