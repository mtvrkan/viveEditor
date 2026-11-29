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
  readonly scroller: HTMLElement
}

type Span = [number, number]

interface MountedCard {
  element: HTMLElement
  key: string
}

export interface SuggestionsSection {
  readonly list: HTMLElement
  readonly actions: HTMLElement
  count(): number
  size(): number
  render(force: boolean): void
  markActive(scroll: boolean): void
  syncActive(focused: boolean): void
  sync(): void
  toggle(): void
}

const MAX_SHOWN = 48
const WINDOW_FROM = 40
const OVERSCAN = 6
const ESTIMATE = 128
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

  const track = h('div', {
    class: 've-review-track',
    role: 'list',
    'aria-label': messages.suggestions,
  })
  let items: readonly TrackedChangeView[] = []
  let indexById = new Map<string, number>()
  let writable = false
  let mounted = new Map<string, MountedCard>()
  const heights = new Map<string, number>()
  let frame = 0
  let known = 0

  const reveal = (id: string): void => {
    for (const element of editor.dom.querySelectorAll<HTMLElement>('[data-vive-change]')) {
      if (element.dataset.viveChange !== id) continue
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      return
    }
  }

  const select = (id: string, focus: boolean): void => {
    const change = items[indexById.get(id) ?? -1]
    if (!change) return
    active = change.id
    commands.run('setTextSelection', change.from)
    reveal(change.id)
    markActive(false)
    if (focus && !editor.isDestroyed) editor.focus()
  }

  const card = (change: TrackedChangeView, index: number): HTMLElement => {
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
      () => select(change.id, true),
    )
    text.title = messages.goToText
    text.id = uniqueId('ve-review-change')
    const element = h(
      'article',
      {
        class: 've-review-card',
        role: 'listitem',
        'aria-setsize': String(items.length),
        'aria-posinset': String(index + 1),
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
      select(change.id, false)
    })
    return element
  }

  const keyOf = (item: TrackedChangeView): string =>
    [item.id, item.kind, item.author, item.name, item.time, item.inserted, item.deleted].join(
      '\u0000',
    )

  const windowed = (): boolean => items.length > WINDOW_FROM

  const offsets = (gap: number): number[] => {
    const tops = [0]
    let top = 0
    for (const item of items) {
      top += (heights.get(item.id) ?? ESTIMATE) + gap
      tops.push(top)
    }
    return tops
  }

  const indexAt = (tops: readonly number[], y: number): number => {
    let low = 0
    let high = items.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if ((tops[middle + 1] ?? 0) > y) high = middle
      else low = middle + 1
    }
    return low
  }

  const visibleRange = (tops: readonly number[]): Span => {
    const scroller = context.scroller
    const start = scroller.getBoundingClientRect().top - track.getBoundingClientRect().top
    const height = scroller.clientHeight || window.innerHeight
    return [
      Math.max(0, indexAt(tops, start) - OVERSCAN),
      Math.min(items.length - 1, indexAt(tops, start + height) + OVERSCAN),
    ]
  }

  const spans = (range: Span, kept: readonly number[]): Span[] => {
    const last = items.length - 1
    const all: Span[] = [
      range,
      ...kept
        .filter((index) => index >= 0 && index <= last)
        .map((index): Span => [Math.max(0, index - 1), Math.min(last, index + 1)]),
    ].sort((a, b) => a[0] - b[0])
    const merged: Span[] = []
    for (const span of all) {
      const previous = merged.at(-1)
      if (previous && span[0] <= previous[1] + 1) previous[1] = Math.max(previous[1], span[1])
      else merged.push([span[0], span[1]])
    }
    return merged
  }

  const reconcile = (wanted: readonly HTMLElement[]): void => {
    const keep = new Set<Element>(wanted)
    for (const child of [...track.children]) if (!keep.has(child)) child.remove()
    let reference = track.firstElementChild
    for (const element of wanted) {
      if (element === reference) reference = reference.nextElementSibling
      else track.insertBefore(element, reference)
    }
  }

  const paint = (kept: readonly number[]): void => {
    const gap = Number.parseFloat(getComputedStyle(track).rowGap) || 0
    const ranges: Span[] = windowed()
      ? spans(visibleRange(offsets(gap)), kept)
      : [[0, items.length - 1]]
    const wanted: HTMLElement[] = []
    const spacers: [HTMLElement, number, number][] = []
    const next = new Map<string, MountedCard>()
    let cursor = 0
    const spacer = (from: number, to: number): void => {
      const element = h('div', { class: 've-review-spacer', 'aria-hidden': 'true' })
      spacers.push([element, from, to])
      wanted.push(element)
    }
    for (const [from, to] of ranges) {
      if (from > cursor) spacer(cursor, from)
      for (let index = from; index <= to; index++) {
        const item = items[index]
        if (!item) continue
        const key = keyOf(item)
        const current = mounted.get(item.id)
        const element = current?.key === key ? current.element : card(item, index)
        next.set(item.id, { element, key })
        wanted.push(element)
      }
      cursor = to + 1
    }
    if (cursor < items.length) spacer(cursor, items.length)
    mounted = next
    reconcile(wanted)
    for (const [id, { element }] of mounted) {
      const height = element.getBoundingClientRect().height
      if (height > 0) heights.set(id, height)
    }
    if (spacers.length === 0) return
    const tops = offsets(gap)
    for (const [element, from, to] of spacers) {
      element.style.height = `${Math.max(0, (tops[to] ?? 0) - (tops[from] ?? 0) - gap)}px`
    }
  }

  const focusedIndex = (): number => {
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement) || !track.contains(focused)) return -1
    const id = focused.closest<HTMLElement>('[data-change]')?.dataset.change
    return id === undefined ? -1 : (indexById.get(id) ?? -1)
  }

  const markActive = (scroll: boolean): void => {
    const index = active === null ? undefined : indexById.get(active)
    if (scroll && active !== null && index !== undefined && !mounted.has(active)) {
      paint([focusedIndex(), index])
    }
    for (const [id, { element }] of mounted) {
      const current = id === active
      element.classList.toggle('is-active', current)
      if (current) element.setAttribute('aria-current', 'true')
      else element.removeAttribute('aria-current')
      if (current && scroll) element.scrollIntoView?.({ block: 'nearest' })
    }
  }

  const refreshCards = (): void => {
    for (const [id, entry] of mounted) {
      const index = indexById.get(id) ?? -1
      const item = items[index]
      if (!item) continue
      const key = keyOf(item)
      if (key === entry.key) continue
      const focused = document.activeElement as HTMLElement | null
      const focusKey = entry.element.contains(focused) ? focused?.dataset.key : undefined
      const replacement = card(item, index)
      entry.element.replaceWith(replacement)
      mounted.set(id, { element: replacement, key })
      if (focusKey) replacement.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus()
    }
  }

  context.scroller.addEventListener(
    'scroll',
    () => {
      if (frame !== 0 || !windowed()) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (track.isConnected && !list.hidden && windowed()) paint([focusedIndex()])
      })
    },
    { passive: true },
  )

  const render = (force: boolean): void => {
    const latest = changes()
    known = latest.length
    if (!force && latest === items && writable === canResolve()) {
      markActive(false)
      return
    }
    writable = canResolve()
    const next = [
      writable ? 'w' : '',
      context.currentUser()?.id ?? '',
      latest.map((item) => item.id).join('\u0001'),
    ].join('\u0002')
    actions.hidden = !writable || latest.length === 0
    if (!force && next === signature) {
      items = latest
      refreshCards()
      markActive(false)
      return
    }
    signature = next
    const focused = document.activeElement as HTMLElement | null
    const inside = focused !== null && (list.contains(focused) || actions.contains(focused))
    const key = inside ? focused?.dataset.key : undefined
    const focusedId = inside
      ? focused?.closest<HTMLElement>('[data-change]')?.dataset.change
      : undefined
    const position = focusedId === undefined ? -1 : (indexById.get(focusedId) ?? -1)
    items = latest
    indexById = new Map(items.map((item, index) => [item.id, index]))
    for (const id of heights.keys()) if (!indexById.has(id)) heights.delete(id)
    mounted = new Map()
    track.replaceChildren()
    const keep =
      focusedId !== undefined && indexById.has(focusedId)
        ? (indexById.get(focusedId) ?? -1)
        : position >= 0
          ? Math.min(position, items.length - 1)
          : -1
    if (items.length === 0) {
      list.replaceChildren(h('p', { class: 've-empty' }, [messages.emptySuggestions]))
    } else {
      if (list.firstElementChild !== track || list.childElementCount !== 1) {
        list.replaceChildren(track)
      }
      paint([keep])
    }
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
    const nearestId = items[keep]?.id
    const nearest = nearestId === undefined ? undefined : mounted.get(nearestId)?.element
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
    count: () => {
      known = changes().length
      return known
    },
    size: () => known,
    render,
    markActive,
    syncActive,
    sync,
    toggle,
  }
}
