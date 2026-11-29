import type { CommentAnchor } from '@viveeditor/ext-comments'
import {
  type CommentAuthor,
  createCommentId,
  type Thread,
  type ThreadComment,
  type ThreadStore,
} from '@viveeditor/ext-comments/threads'
import { h, uniqueId } from '../dom.js'
import { icon } from '../icons.js'
import type { UiPlugin, UiPluginHost } from '../plugins.js'
import { ariaShortcut, displayShortcut } from '../shortcut.js'
import { type ReviewMessages, reviewMessages } from './messages.js'
import { avatar, relativeTime } from './shared.js'
import { createSuggestions, hasTrackChanges } from './suggestions.js'

export interface CommentsPanelOptions {
  threads?: ThreadStore
  suggestions?: boolean
  user: CommentAuthor | null | (() => CommentAuthor | null)
  open?: boolean
  messages?: Partial<ReviewMessages>
}

type Filter = 'open' | 'resolved'
type Tab = 'comments' | 'suggestions'

interface Draft {
  from: number
  to: number
  text: string
}

const WIDE_WIDTH = 980
const WORD_AUTHOR = 'word:'
const MAX_BODY = 5000
const SHEET_SHARE = 0.6
const SHEET_GAP = 16
const DEFAULT_SCROLL_MARGIN = 5
const SHORTCUT = 'Mod-Alt-M'
const DEFER_FROM = 200
const SETTLE_MS = 150

const isAuthor = (value: unknown): value is CommentAuthor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as CommentAuthor).id === 'string' &&
  typeof (value as CommentAuthor).name === 'string'

const isBlank = (value: string): boolean => value.trim() === ''

const NO_THREADS: ThreadStore = {
  threads: [],
  get: () => undefined,
  load: () => {},
  apply: () => false,
  subscribe: () => () => {},
  toJSON: () => [],
}

export function commentsPanel(options: CommentsPanelOptions): UiPlugin {
  return (host: UiPluginHost) => {
    const { editor, commands, root } = host
    const threads = options.threads ?? NO_THREADS
    const withComments = options.threads !== undefined
    const withSuggestions = options.suggestions !== false && hasTrackChanges(host)
    const tabbed = withComments && withSuggestions
    const messages = reviewMessages(host.locale, options.messages)
    const locale = host.locale === 'tr' ? 'tr-TR' : 'en'

    let open = options.open === true
    let filter: Filter = 'open'
    let draft: Draft | null = null
    let replying: string | null = null
    let editing: string | null = null
    let menu: string | null = null
    let confirming: string | null = null
    let tab: Tab = withComments ? 'comments' : 'suggestions'
    let signature = ''
    let cardsById = new Map<string, HTMLElement>()
    let quoted = new Map<string, string>()
    let focusAfter: string | null = null
    const drafts = new Map<string, string>()

    const currentUser = (): CommentAuthor | null => {
      const value = typeof options.user === 'function' ? options.user() : options.user
      return isAuthor(value) ? value : null
    }
    const canWrite = (): boolean => editor.isEditable && currentUser() !== null
    const anchors = (): readonly CommentAnchor[] =>
      (commands.query('comments') as readonly CommentAnchor[] | undefined) ?? []
    const activeId = (): string | null =>
      (commands.query('activeComment') as string | null | undefined) ?? null

    const hint = h('p', { class: 've-hint', id: uniqueId('ve-review-hint') })
    const say = (text: string, tone?: 'error'): void => {
      hint.textContent = text
      if (tone) hint.dataset.tone = tone
      else delete hint.dataset.tone
      if (text !== '') host.announce(text)
    }
    const notify = (text: string): void => {
      if (open) say(text)
      else host.announce(text)
    }

    const button = (
      label: string,
      className: string,
      key: string,
      run: () => void,
      visual?: SVGSVGElement,
    ): HTMLButtonElement => {
      const element = h('button', { type: 'button', class: className, 'data-key': key }, [
        visual ?? label,
      ])
      if (visual) {
        element.setAttribute('aria-label', label)
        element.title = label
      }
      element.addEventListener('click', (event) => {
        event.stopPropagation()
        run()
      })
      return element
    }

    const textarea = (
      key: string,
      label: string,
      value: string,
    ): { input: HTMLTextAreaElement; field: HTMLElement } => {
      const id = uniqueId('ve-review-input')
      const input = h('textarea', {
        class: 've-input ve-review-input',
        id,
        'data-key': key,
        maxlength: String(MAX_BODY),
        rows: '2',
      })
      input.value = value
      const field = h('div', { class: 've-review-field' }, [
        h('label', { class: 've-eyebrow ve-review-label', for: id }, [label]),
        input,
      ])
      return { input, field }
    }

    const segment = (value: Filter, label: string): HTMLButtonElement => {
      const element = button(label, 've-segment-option', `filter-${value}`, () => {
        filter = value
        render(true)
      })
      return element
    }
    const openFilter = segment('open', messages.openThreads)
    const resolvedFilter = segment('resolved', messages.resolvedThreads)
    const title = h('h2', { class: 've-review-title' }, [
      withComments ? messages.comments : messages.suggestions,
    ])
    const count = h('span', { class: 've-review-count' })
    const heading = h('h2', { class: 've-sr' }, [messages.review])
    const addButton = button(
      messages.addComment,
      've-btn',
      'add',
      () => startCompose(),
      icon('comment'),
    )
    const closeButton = button(
      tabbed
        ? messages.closeReview
        : withComments
          ? messages.closeComments
          : messages.closeSuggestions,
      've-btn',
      'close',
      () => close(true),
      icon('close'),
    )
    const list = h('div', { class: 've-review-list' })
    const panel = h('aside', {
      class: 've-review',
      'aria-label': tabbed
        ? messages.review
        : withComments
          ? messages.comments
          : messages.suggestions,
      tabindex: '-1',
    })
    const suggestions = withSuggestions
      ? createSuggestions({
          host,
          messages,
          locale,
          button,
          currentUser: () => currentUser(),
          say: (text) => notify(text),
          fallback: () => panel.focus(),
          scroller: panel,
        })
      : null
    const filters = h(
      'div',
      { class: 've-segment', role: 'group', 'aria-label': messages.filter },
      [openFilter, resolvedFilter],
    )
    const tabsId = uniqueId('ve-review')
    const tabs = new Map<Tab, HTMLButtonElement>()
    const tabPanels = new Map<Tab, HTMLElement>([['comments', list]])
    if (suggestions) tabPanels.set('suggestions', suggestions.list)
    const selectTab = (next: Tab, focus: boolean): void => {
      if (next !== tab) {
        tab = next
        say('')
        render(true)
      }
      if (focus) tabs.get(next)?.focus()
    }
    const tabList = h('div', {
      class: 've-tabs ve-review-tabs',
      role: 'tablist',
      'aria-label': messages.review,
    })
    if (tabbed) {
      for (const [value, label] of [
        ['comments', messages.comments],
        ['suggestions', messages.suggestions],
      ] as const) {
        const element = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 've-tab ve-review-tab',
            id: `${tabsId}-${value}-tab`,
            'aria-controls': `${tabsId}-${value}`,
            'data-key': `tab-${value}`,
          },
          [label, ' ', h('span', { class: 've-review-count' })],
        )
        element.addEventListener('click', () => selectTab(value, false))
        tabs.set(value, element)
        tabList.append(element)
        const section = tabPanels.get(value)
        section?.setAttribute('role', 'tabpanel')
        section?.setAttribute('id', `${tabsId}-${value}`)
        section?.setAttribute('aria-labelledby', element.id)
      }
      tabList.addEventListener('keydown', (event) => {
        const order: Tab[] = ['comments', 'suggestions']
        const index = order.indexOf(tab)
        const next =
          event.key === 'ArrowRight'
            ? order[(index + 1) % order.length]
            : event.key === 'ArrowLeft'
              ? order[(index + order.length - 1) % order.length]
              : event.key === 'Home'
                ? order[0]
                : event.key === 'End'
                  ? order[order.length - 1]
                  : undefined
        if (!next) return
        event.preventDefault()
        selectTab(next, true)
      })
    }
    panel.append(
      h('div', { class: 've-review-top' }, [
        h(
          'div',
          { class: 've-review-head' },
          tabbed
            ? [heading, tabList, addButton, closeButton]
            : [title, count, addButton, closeButton],
        ),
        withComments ? filters : null,
        suggestions?.actions,
        hint,
      ]),
      ...tabPanels.values(),
    )
    panel.hidden = true

    const syncTabs = (): void => {
      filters.hidden = tab !== 'comments'
      if (suggestions) suggestions.actions.hidden ||= tab !== 'suggestions'
      for (const [value, section] of tabPanels) section.hidden = value !== tab
      for (const [value, element] of tabs) {
        const selected = value === tab
        element.setAttribute('aria-selected', String(selected))
        element.tabIndex = selected ? 0 : -1
      }
    }

    const shortcutLabel = `${messages.addComment} (${displayShortcut(SHORTCUT)})`
    const bubbleButton = h(
      'button',
      {
        type: 'button',
        class: 've-btn',
        'data-tool': 'addComment',
        'aria-label': shortcutLabel,
        'aria-keyshortcuts': ariaShortcut(SHORTCUT),
        title: shortcutLabel,
      },
      [icon('comment')],
    )
    bubbleButton.addEventListener('mousedown', (event) => event.preventDefault())
    bubbleButton.addEventListener('click', () => startCompose())

    const toolButtons = (): HTMLButtonElement[] => [
      ...root.querySelectorAll<HTMLButtonElement>('[data-tool="comments"]'),
    ]

    const countLabel = (template: string, value: number): string =>
      template.replace('{count}', () => String(value))

    const syncButtons = (): void => {
      const openCount = threads.threads.filter((thread) => !thread.resolved).length
      const changeCount = suggestions?.count() ?? 0
      const total = openCount + changeCount
      const pending = [
        withComments && openCount > 0 ? countLabel(messages.count, openCount) : '',
        changeCount > 0 ? countLabel(messages.suggestionCount, changeCount) : '',
      ].filter((part) => part !== '')
      for (const element of toolButtons()) {
        element.setAttribute('aria-pressed', String(open))
        if (total > 0) element.dataset.count = String(Math.min(total, 99))
        else delete element.dataset.count
        element.dataset.label ??= element.getAttribute('aria-label') ?? ''
        const name = [element.dataset.label, ...pending].join(', ')
        if (element.getAttribute('aria-label') !== name) element.setAttribute('aria-label', name)
      }
      const shown = withComments ? openCount : changeCount
      count.replaceChildren(
        h('span', { 'aria-hidden': 'true' }, [String(shown)]),
        h('span', { class: 've-sr' }, [
          countLabel(withComments ? messages.count : messages.suggestionCount, shown),
        ]),
      )
      for (const [value, element] of tabs) {
        const badge = element.querySelector<HTMLElement>('.ve-review-count')
        if (badge) badge.textContent = String(value === 'comments' ? openCount : changeCount)
      }
      addButton.hidden = !withComments || !canWrite()
      bubbleButton.hidden = !canWrite()
      suggestions?.sync()
    }

    const syncAuthor = (): void => {
      const user = currentUser()
      if (!suggestions || !user) return
      const author = commands.query('changeAuthor') as CommentAuthor | null | undefined
      if (author?.id === user.id && author.name === user.name) return
      commands.run('setChangeAuthor', { id: user.id, name: user.name })
    }

    let sheetSpace = 0
    const setSheetSpace = (space: number): void => {
      if (sheetSpace === space || editor.isDestroyed) return
      sheetSpace = space
      editor.setScrollMargin({ bottom: space })
      root.style.setProperty('--ve-sheet-space', `${space}px`)
      root.classList.add('ve-sheet-open')
    }
    const clearSheetSpace = (): void => {
      if (sheetSpace === 0 || editor.isDestroyed) return
      sheetSpace = 0
      editor.setScrollMargin(DEFAULT_SCROLL_MARGIN)
      root.style.removeProperty('--ve-sheet-space')
      root.classList.remove('ve-sheet-open')
    }

    const place = (): void => {
      if (!open) {
        panel.hidden = true
        root.classList.remove('ve-review-wide')
        clearSheetSpace()
        return
      }
      const dock = root.querySelector<HTMLElement>(':scope > .ve-dock')
      const wide = !dock || root.getBoundingClientRect().width >= WIDE_WIDTH
      const parent = wide ? root : dock
      if (panel.parentElement !== parent) parent.append(panel)
      const mode = wide ? 'side' : 'sheet'
      if (panel.dataset.mode !== mode) panel.dataset.mode = mode
      root.classList.toggle('ve-review-wide', wide)
      if (wide) {
        panel.style.removeProperty('max-height')
        clearSheetSpace()
      } else {
        const height = window.visualViewport?.height ?? window.innerHeight
        const limit = `${Math.floor(height * SHEET_SHARE)}px`
        if (panel.style.maxHeight !== limit) panel.style.maxHeight = limit
      }
      if (panel.hidden) panel.hidden = false
      if (!wide) {
        const height = window.visualViewport?.height ?? window.innerHeight
        for (let pass = 0; pass < 2; pass++) {
          const covered = Math.ceil(height - panel.getBoundingClientRect().top)
          setSheetSpace(Math.max(0, covered) + SHEET_GAP)
        }
      }
    }

    const focusEditor = (): void => {
      if (!editor.isDestroyed) editor.focus()
    }

    const activate = (id: string, scroll: boolean): void => {
      if (!anchors().some((anchor) => anchor.id === id)) return
      if (activeId() !== id) commands.run('setActiveComment', id)
      if (scroll) {
        editor.dom
          .querySelector('.vive-comment-active')
          ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
      markActive(false)
    }

    const goTo = (id: string): void => {
      const anchor = anchors().find((item) => item.id === id)
      if (!anchor) return
      commands.run('setTextSelection', anchor.from)
      commands.run('setActiveComment', id)
      focusEditor()
    }

    const startCompose = (): void => {
      if (!canWrite()) {
        notify(messages.readOnly)
        return
      }
      const selection = editor.getSelection()
      if (selection.empty || !commands.can('addComment', 'probe')) {
        notify(messages.selectFirst)
        if (open) render(true)
        return
      }
      host.closeFloating()
      draft = {
        from: selection.from,
        to: selection.to,
        text: String(commands.query('textBetween', selection.from, selection.to) ?? ''),
      }
      filter = 'open'
      tab = 'comments'
      say('')
      open = true
      place()
      render(true)
      list.querySelector<HTMLTextAreaElement>('[data-key="draft"]')?.focus()
    }

    const saveDraft = (body: string): void => {
      const user = currentUser()
      if (!draft || !user || !canWrite() || isBlank(body)) return
      const current = String(commands.query('textBetween', draft.from, draft.to) ?? '')
      if (current !== draft.text) {
        say(messages.textChanged, 'error')
        const input = list.querySelector<HTMLTextAreaElement>('[data-key="draft"]')
        input?.setAttribute('aria-invalid', 'true')
        input?.setAttribute('aria-describedby', hint.id)
        return
      }
      const id = createCommentId()
      commands.run('setTextSelection', draft.from, draft.to)
      if (!commands.run('addComment', id)) {
        say(messages.refused, 'error')
        return
      }
      const created = threads.apply({
        type: 'create',
        thread: {
          id,
          resolved: false,
          comments: [
            { id: createCommentId(), author: user, body, created: new Date().toISOString() },
          ],
        },
      })
      if (!created) {
        commands.run('removeComment', id)
        say(messages.refused, 'error')
        return
      }
      const end = draft.to
      draft = null
      say('')
      commands.run('setTextSelection', end)
      commands.run('setActiveComment', id)
      host.announce(messages.added)
      render(true)
      focusEditor()
    }

    const cancelDraft = (): void => {
      draft = null
      say('')
      render(true)
      focusEditor()
    }

    const reply = (thread: Thread, body: string): void => {
      const user = currentUser()
      if (!user || !canWrite() || isBlank(body)) return
      const comment: ThreadComment = {
        id: createCommentId(),
        author: user,
        body,
        created: new Date().toISOString(),
      }
      if (!threads.apply({ type: 'reply', threadId: thread.id, comment })) {
        say(messages.refused, 'error')
        return
      }
      drafts.delete(thread.id)
      replying = null
      host.announce(messages.replied)
      focusAfter = `reply-${thread.id}`
      render(true)
    }

    const resolve = (thread: Thread): void => {
      if (!canWrite()) return
      const resolved = !thread.resolved
      if (!threads.apply({ type: 'resolve', threadId: thread.id, resolved })) return
      if (resolved && activeId() === thread.id) commands.run('setActiveComment', null)
      host.announce(resolved ? messages.resolved : messages.reopened)
    }

    const saveEdit = (thread: Thread, comment: ThreadComment, body: string): void => {
      if (!canWrite() || isBlank(body)) return
      const applied = threads.apply({
        type: 'edit',
        threadId: thread.id,
        commentId: comment.id,
        body,
        edited: new Date().toISOString(),
      })
      if (!applied) {
        say(messages.refused, 'error')
        return
      }
      editing = null
      focusAfter = `more-${comment.id}`
      render(true)
    }

    const removeThread = (thread: Thread): void => {
      if (!canWrite()) return
      confirming = null
      if (!threads.apply({ type: 'remove', threadId: thread.id })) return
      commands.run('removeComment', thread.id)
      host.announce(messages.removed)
    }

    const removeReply = (thread: Thread, comment: ThreadComment): void => {
      if (!canWrite()) return
      menu = null
      if (threads.apply({ type: 'removeComment', threadId: thread.id, commentId: comment.id })) {
        host.announce(messages.removed)
      }
    }

    const submitOnShortcut = (element: HTMLTextAreaElement, submit: () => void): void => {
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          submit()
        }
      })
    }

    const quote = (text: string, id: string | null): HTMLElement => {
      const shown = text.trim() === '' ? '…' : text
      if (id === null) return h('div', { class: 've-review-quote' }, [shown])
      const element = button(shown, 've-review-quote', `quote-${id}`, () => goTo(id))
      element.title = messages.goToText
      return element
    }

    const draftCard = (current: Draft): HTMLElement => {
      const { input, field } = textarea('draft', messages.placeholder, '')
      const save = button(messages.save, 've-primary', 'draft-save', () => saveDraft(input.value))
      save.disabled = true
      input.addEventListener('input', () => {
        save.disabled = isBlank(input.value)
        input.removeAttribute('aria-invalid')
        input.removeAttribute('aria-describedby')
      })
      submitOnShortcut(input, () => saveDraft(input.value))
      return h('article', { class: 've-review-card is-draft is-active' }, [
        quote(current.text, null),
        field,
        h('div', { class: 've-review-row' }, [
          save,
          button(messages.cancel, 've-quiet', 'draft-cancel', cancelDraft),
        ]),
      ])
    }

    const commentItem = (thread: Thread, comment: ThreadComment, first: boolean): HTMLElement => {
      const user = currentUser()
      const own = canWrite() && user !== null && user.id === comment.author.id
      const time = relativeTime(comment.created, locale)
      const name = own ? `${comment.author.name} (${messages.you})` : comment.author.name
      const meta = h('div', { class: 've-review-meta' }, [
        avatar(comment.author.id, comment.author.name, locale),
        h('span', { class: 've-review-author' }, [name]),
        comment.author.id.startsWith(WORD_AUTHOR)
          ? h('span', { class: 've-review-source', title: messages.fromWord }, [
              h('span', { 'aria-hidden': 'true' }, ['Word']),
              h('span', { class: 've-sr' }, [messages.fromWord]),
            ])
          : null,
        h('time', { datetime: comment.created, title: time.title }, [time.text]),
        comment.edited ? h('span', { class: 've-review-edited' }, [messages.edited]) : null,
      ])
      const item = h('li', { class: 've-review-comment' }, [meta])
      if (own) {
        const actionsId = `ve-review-actions-${comment.id}`
        const toggle = button(
          messages.more,
          've-btn ve-review-more',
          `more-${comment.id}`,
          () => {
            menu = menu === comment.id ? null : comment.id
            render(true)
          },
          icon('more'),
        )
        toggle.setAttribute('aria-expanded', String(menu === comment.id))
        if (menu === comment.id) toggle.setAttribute('aria-controls', actionsId)
        meta.append(toggle)
        if (menu === comment.id) {
          item.append(
            h('div', { class: 've-review-row', id: actionsId, role: 'group' }, [
              button(messages.edit, 've-quiet', `edit-${comment.id}`, () => {
                editing = comment.id
                menu = null
                render(true)
                list
                  .querySelector<HTMLTextAreaElement>(`[data-key="editor-${comment.id}"]`)
                  ?.focus()
              }),
              button(messages.remove, 've-quiet ve-review-danger', `remove-${comment.id}`, () => {
                menu = null
                if (first) {
                  confirming = thread.id
                  render(true)
                  list
                    .querySelector<HTMLButtonElement>(`[data-key="confirm-${thread.id}"]`)
                    ?.focus()
                } else removeReply(thread, comment)
              }),
            ]),
          )
        }
      }
      if (own && editing === comment.id) {
        const { input, field } = textarea(`editor-${comment.id}`, messages.edit, comment.body)
        const save = button(messages.save, 've-primary', `edit-save-${comment.id}`, () =>
          saveEdit(thread, comment, input.value),
        )
        input.addEventListener('input', () => {
          save.disabled = isBlank(input.value)
        })
        submitOnShortcut(input, () => saveEdit(thread, comment, input.value))
        item.append(
          field,
          h('div', { class: 've-review-row' }, [
            save,
            button(messages.cancel, 've-quiet', `edit-cancel-${comment.id}`, () => {
              editing = null
              focusAfter = `more-${comment.id}`
              render(true)
            }),
          ]),
        )
      } else {
        item.append(h('p', { class: 've-review-body' }, [comment.body]))
      }
      return item
    }

    const threadCard = (thread: Thread, anchor: CommentAnchor | undefined): HTMLElement => {
      const writable = canWrite()
      const card = h('article', {
        class: 've-review-card',
        'data-thread': thread.id,
        'aria-label': anchor ? `${messages.comments}: ${anchor.text}` : messages.comments,
      })
      if (thread.resolved) card.classList.add('is-resolved')
      if (anchor) card.append(quote(anchor.text, thread.id))
      card.append(
        h(
          'ol',
          { class: 've-review-comments' },
          thread.comments.map((comment, index) => commentItem(thread, comment, index === 0)),
        ),
      )
      if (confirming === thread.id && writable) {
        const questionId = uniqueId('ve-review-confirm')
        const confirm = button(
          messages.remove,
          've-primary ve-review-danger',
          `confirm-${thread.id}`,
          () => removeThread(thread),
        )
        confirm.setAttribute('aria-describedby', questionId)
        card.append(
          h('div', { class: 've-review-confirm', role: 'group', 'aria-labelledby': questionId }, [
            h('p', { id: questionId }, [messages.confirmRemove]),
            h('div', { class: 've-review-row' }, [
              confirm,
              button(messages.cancel, 've-quiet', `confirm-cancel-${thread.id}`, () => {
                confirming = null
                focusAfter = `more-${thread.comments[0]?.id ?? ''}`
                render(true)
              }),
            ]),
          ]),
        )
      }
      if (writable && replying === thread.id) {
        const { input, field } = textarea(
          `reply-${thread.id}`,
          messages.replyPlaceholder,
          drafts.get(thread.id) ?? '',
        )
        const send = button(messages.reply, 've-primary', `reply-send-${thread.id}`, () =>
          reply(thread, input.value),
        )
        send.disabled = isBlank(input.value)
        input.addEventListener('input', () => {
          drafts.set(thread.id, input.value)
          send.disabled = isBlank(input.value)
        })
        submitOnShortcut(input, () => reply(thread, input.value))
        card.append(
          field,
          h('div', { class: 've-review-row' }, [
            send,
            button(messages.cancel, 've-quiet', `reply-cancel-${thread.id}`, () => {
              replying = null
              drafts.delete(thread.id)
              focusAfter = `reply-${thread.id}`
              render(true)
            }),
          ]),
        )
      } else if (writable) {
        card.append(
          h('div', { class: 've-review-row' }, [
            thread.resolved
              ? null
              : button(messages.reply, 've-quiet', `reply-${thread.id}`, () => {
                  replying = thread.id
                  render(true)
                  list
                    .querySelector<HTMLTextAreaElement>(`[data-key="reply-${thread.id}"]`)
                    ?.focus()
                }),
            button(
              thread.resolved ? messages.reopen : messages.resolve,
              've-quiet',
              `resolve-${thread.id}`,
              () => resolve(thread),
            ),
          ]),
        )
      }
      card.addEventListener('click', (event) => {
        const target = event.target as Element
        if (target.closest('button, textarea, a')) return
        activate(thread.id, true)
      })
      return card
    }

    const markActive = (scroll: boolean): void => {
      const id = activeId()
      for (const card of list.querySelectorAll<HTMLElement>('[data-thread]')) {
        const active = card.dataset.thread === id
        card.classList.toggle('is-active', active)
        if (active) card.setAttribute('aria-current', 'true')
        else card.removeAttribute('aria-current')
        if (active && scroll) card.scrollIntoView?.({ block: 'nearest' })
      }
    }

    const render = (force: boolean): void => {
      syncButtons()
      if (!open) return
      syncTabs()
      if (tab === 'suggestions') suggestions?.render(force)
      else renderComments(force)
    }

    const keepFocus = (run: () => void): void => {
      const focused = document.activeElement as HTMLElement | null
      const inside = focused !== null && panel.contains(focused)
      const focusKey = inside ? focused?.dataset.key : undefined
      const caret: [number, number] | null =
        focused instanceof HTMLTextAreaElement
          ? [focused.selectionStart, focused.selectionEnd]
          : null
      const position = inside
        ? [...list.querySelectorAll('.ve-review-card')].findIndex((card) => card.contains(focused))
        : -1
      const preferred = focusAfter
      focusAfter = null
      run()
      if (!inside) return
      const wanted = preferred ?? focusKey
      const target = wanted ? panel.querySelector<HTMLElement>(`[data-key="${wanted}"]`) : null
      if (target) {
        target.focus()
        if (target instanceof HTMLTextAreaElement && caret && wanted === focusKey) {
          target.setSelectionRange(caret[0], caret[1])
        }
        return
      }
      if (panel.contains(document.activeElement)) return
      const cards = list.querySelectorAll<HTMLElement>('.ve-review-card')
      const nearest = cards[Math.min(Math.max(position, 0), cards.length - 1)]
      const fallback = nearest?.querySelector<HTMLElement>('button')
      if (fallback) fallback.focus()
      else panel.focus()
    }

    const refreshQuotes = (anchorList: readonly CommentAnchor[]): void => {
      for (const anchor of anchorList) {
        if (quoted.get(anchor.id) === anchor.text) continue
        quoted.set(anchor.id, anchor.text)
        const current = cardsById.get(anchor.id)
        const thread = threads.get(anchor.id)
        if (!current || !thread) continue
        const replacement = threadCard(thread, anchor)
        keepFocus(() => current.replaceWith(replacement))
        cardsById.set(anchor.id, replacement)
      }
    }

    const renderComments = (force: boolean): void => {
      const anchorList = anchors()
      const next = [
        filter,
        draft ? 'draft' : '',
        anchorList.map((anchor) => anchor.id).join('\u0001'),
      ].join('\u0002')
      if (!force && next === signature) {
        refreshQuotes(anchorList)
        markActive(false)
        return
      }
      signature = next
      keepFocus(() => rebuildComments(anchorList))
    }

    const rebuildComments = (anchorList: readonly CommentAnchor[]): void => {
      openFilter.setAttribute('aria-pressed', String(filter === 'open'))
      resolvedFilter.setAttribute('aria-pressed', String(filter === 'resolved'))
      const wanted = (thread: Thread): boolean =>
        filter === 'open' ? !thread.resolved : thread.resolved
      const anchored = new Map(anchorList.map((anchor) => [anchor.id, anchor]))
      const cards: (HTMLElement | null)[] = []
      if (draft && filter === 'open') cards.push(draftCard(draft))
      const built = new Map<string, HTMLElement>()
      for (const anchor of anchorList) {
        const thread = threads.get(anchor.id)
        if (!thread || !wanted(thread)) continue
        const card = threadCard(thread, anchor)
        built.set(thread.id, card)
        cards.push(card)
      }
      cardsById = built
      quoted = new Map(anchorList.map((anchor) => [anchor.id, anchor.text]))
      const detached = threads.threads.filter(
        (thread) => !anchored.has(thread.id) && wanted(thread),
      )
      if (detached.length > 0) {
        cards.push(h('h3', { class: 've-eyebrow ve-review-detached' }, [messages.detached]))
        for (const thread of detached) cards.push(threadCard(thread, undefined))
      }
      if (cards.length === 0) {
        cards.push(
          h('p', { class: 've-empty' }, [
            filter === 'open' ? messages.empty : messages.emptyResolved,
          ]),
        )
      }
      list.replaceChildren(...cards.filter((card): card is HTMLElement => card !== null))
      markActive(false)
    }

    const show = (): void => {
      open = true
      place()
      render(true)
      panel.focus()
    }

    const close = (refocus: boolean): void => {
      if (!open) return
      const hadFocus = panel.contains(document.activeElement)
      open = false
      draft = null
      replying = null
      editing = null
      menu = null
      confirming = null
      place()
      syncButtons()
      if (!refocus && !hadFocus) return
      const visible = toolButtons().find((element) => element.offsetParent !== null)
      const more = root.querySelector<HTMLElement>('.ve-more')
      if (visible && refocus) visible.focus()
      else if (refocus && more && more.offsetParent !== null) more.focus()
      else focusEditor()
    }

    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (draft) cancelDraft()
      else if (editing || replying || menu || confirming) {
        const firstComment = confirming ? threads.get(confirming)?.comments[0]?.id : undefined
        focusAfter =
          menu || editing
            ? `more-${menu ?? editing}`
            : replying
              ? `reply-${replying}`
              : firstComment
                ? `more-${firstComment}`
                : null
        editing = null
        replying = null
        menu = null
        confirming = null
        render(true)
        if (!panel.contains(document.activeElement)) panel.focus()
      } else close(true)
    })

    const unsubscribe = threads.subscribe(() => {
      confirming = confirming && threads.get(confirming) ? confirming : null
      render(true)
    })
    const stopRejects = threads.onReject?.((action, reason) => {
      if (action.type === 'create' && !threads.get(action.thread.id) && editor.isEditable) {
        commands.run('removeComment', action.thread.id)
      }
      const text =
        reason === 'read-only'
          ? messages.readOnly
          : reason === 'busy'
            ? messages.busy
            : messages.refused
      if (open) say(text, 'error')
      else host.announce(text)
    })

    const syncActive = (focused: boolean): void => {
      if (!focused) return
      const ids = (commands.query('commentsAt') as readonly string[] | undefined) ?? []
      const visible = ids.filter((id) => {
        const thread = threads.get(id)
        return thread !== undefined && !thread.resolved
      })
      const current = activeId()
      const next = current !== null && visible.includes(current) ? current : (visible[0] ?? null)
      if (next === current) return
      commands.run('setActiveComment', next)
      if (open) markActive(true)
    }

    let settle = 0
    const viewport = window.visualViewport ?? window
    const relayout = (): void => {
      if (open) place()
    }
    viewport.addEventListener('resize', relayout)

    syncAuthor()
    place()
    render(true)

    return {
      bubble: withComments ? [bubbleButton] : [],
      ...(withComments
        ? {
            threads: {
              export: () => threads.threads,
              import: (list) => threads.load([...threads.threads, ...list]),
            },
          }
        : {}),
      tools: {
        comments: () => {
          if (open) close(true)
          else show()
        },
        ...(suggestions && currentUser() ? { suggest: () => suggestions.toggle() } : {}),
      },
      handleKey: (event) => {
        if (
          !withComments ||
          event.code !== 'KeyM' ||
          !(event.metaKey || event.ctrlKey) ||
          !event.altKey ||
          event.shiftKey
        ) {
          return false
        }
        startCompose()
        return true
      },
      update: (focused) => {
        syncAuthor()
        if (withComments) syncActive(focused)
        suggestions?.syncActive(focused)
        if (open) place()
        window.clearTimeout(settle)
        if (threads.threads.length + (suggestions?.size() ?? 0) < DEFER_FROM) {
          render(false)
          return
        }
        settle = window.setTimeout(() => {
          if (!editor.isDestroyed) render(false)
        }, SETTLE_MS)
      },
      isOpen: () => panel.contains(document.activeElement),
      destroy: () => {
        window.clearTimeout(settle)
        unsubscribe()
        stopRejects?.()
        viewport.removeEventListener('resize', relayout)
        root.classList.remove('ve-review-wide')
        clearSheetSpace()
        panel.remove()
      },
    }
  }
}
