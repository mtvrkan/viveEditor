import type { EditorContent } from '@viveeditor/core'
import type { Locale } from '../messages.js'
import type { UiPlugin } from '../plugins.js'
import { foldText } from '../tools.js'
import { type ExtrasMessages, extrasMessages } from './messages.js'
import { suggestionMenu } from './suggest.js'

export interface MentionItem {
  id: string
  label: string
  description?: string
}

export interface MentionMenuOptions {
  items(
    query: string,
    signal: AbortSignal,
  ): readonly MentionItem[] | Promise<readonly MentionItem[]>
  messages?: Partial<ExtrasMessages>
}

export function mentionMenu(options: MentionMenuOptions): UiPlugin {
  return (host) => {
    if (!host.commands.has('insertMention')) return {}
    const messages = extrasMessages(host.locale, options.messages)
    return suggestionMenu<MentionItem>({
      char: '@',
      query: '[\\p{L}\\p{N}_.\\-]{0,32}',
      title: messages.mentionTitle,
      loading: messages.loading,
      empty: messages.noResults,
      items: options.items,
      select: (item, current) =>
        current.commands.run('insertMention', { id: item.id, label: item.label }),
    })(host)
  }
}

export type EmojiRow = readonly [emoji: string, name: string, keywords: readonly string[]]

export type EmojiLoader = () => Promise<readonly EmojiRow[] | { default: readonly EmojiRow[] }>

export interface EmojiMenuOptions {
  load: EmojiLoader
  locales?: Partial<Record<Locale, EmojiLoader>>
  messages?: Partial<ExtrasMessages>
}

const MAX_EMOJI_ROWS = 5000

const isEmojiRow = (row: unknown): row is EmojiRow =>
  Array.isArray(row) &&
  row.length === 3 &&
  typeof row[0] === 'string' &&
  Array.from(row[0]).length <= 16 &&
  typeof row[1] === 'string' &&
  Array.isArray(row[2]) &&
  row[2].every((keyword) => typeof keyword === 'string')

interface EmojiItem {
  label: string
  icon: string
  names: string[]
  words: string[]
}

const emojiRank = (item: EmojiItem, needle: string): number =>
  item.names.join(' ') === needle ? 0 : item.names.some((word) => word.startsWith(needle)) ? 1 : 2

const readEmojiRows = async (load: EmojiLoader): Promise<readonly EmojiRow[]> => {
  const module = await load()
  const rows: unknown = Array.isArray(module) ? module : (module as { default: unknown }).default
  if (!Array.isArray(rows) || rows.length > MAX_EMOJI_ROWS || !rows.every(isEmojiRow)) {
    throw new TypeError('Emoji data has an unexpected shape.')
  }
  return rows
}

export function emojiMenu(options: EmojiMenuOptions): UiPlugin {
  const rows = new Map<EmojiLoader, Promise<readonly EmojiRow[]>>()
  const data = new Map<string, Promise<EmojiItem[]>>()
  const loadRows = (load: EmojiLoader): Promise<readonly EmojiRow[]> => {
    let pending = rows.get(load)
    if (!pending) {
      pending = readEmojiRows(load)
      rows.set(load, pending)
      pending.catch(() => rows.delete(load))
    }
    return pending
  }
  const loadData = (locale: Locale): Promise<EmojiItem[]> => {
    const localized = options.locales?.[locale]
    const key = localized ? locale : ''
    let pending = data.get(key)
    if (!pending) {
      pending = Promise.all([loadRows(options.load), localized ? loadRows(localized) : []]).then(
        ([base, extra]) => {
          const names = new Map(extra.map(([emoji, name, keywords]) => [emoji, { name, keywords }]))
          return base.map(([emoji, name, keywords]) => {
            const local = names.get(emoji)
            const label = local?.name ?? name
            return {
              label,
              icon: emoji,
              names: foldText(label).split(/[\s_]+/),
              words: foldText(
                [name, ...keywords, ...(local ? [local.name, ...local.keywords] : [])].join(' '),
              ).split(/[\s_]+/),
            }
          })
        },
      )
      data.set(key, pending)
      pending.catch(() => data.delete(key))
    }
    return pending
  }
  return (host) => {
    const messages = extrasMessages(host.locale, options.messages)
    return suggestionMenu<EmojiItem>({
      char: ':',
      query: '[\\p{L}\\p{N}_+\\-]{2,32}',
      title: messages.emojiTitle,
      loading: messages.loading,
      empty: messages.noResults,
      delay: 60,
      items: async (query) => {
        const needle = foldText(query)
        return (await loadData(host.locale))
          .filter((item) => item.words.some((word) => word.startsWith(needle)))
          .sort((first, second) => emojiRank(first, needle) - emojiRank(second, needle))
      },
      select: (item, current) => current.commands.run('insertText', item.icon),
    })(host)
  }
}

export interface Template {
  id: string
  label: string
  description?: string
  content: EditorContent
}

const MAX_TEMPLATE_LENGTH = 2_000_000

export function templateMenu(
  templates: readonly Template[],
  overrides: Partial<ExtrasMessages> = {},
): UiPlugin {
  return (host) => {
    const messages = extrasMessages(host.locale, overrides)
    const glyph = document.createTextNode('▤')
    return {
      slash: templates
        .filter(
          (template) =>
            typeof template.content !== 'string' || template.content.length <= MAX_TEMPLATE_LENGTH,
        )
        .map((template) => ({
          id: `template-${template.id}`,
          label: `${messages.template}: ${template.label}`,
          keywords: `template sablon ${template.label} ${template.description ?? ''}`,
          icon: glyph,
          run: () => {
            if (host.editor.isEditable) host.commands.run('insertContent', template.content)
            host.editor.focus()
          },
        })),
    }
  }
}

const glyphEntry = (
  host: Parameters<UiPlugin>[0],
  id: string,
  label: string,
  keywords: string,
  glyph: string,
  command: string,
  args: unknown[],
) => ({
  id,
  label,
  keywords,
  icon: document.createTextNode(glyph),
  run: () => {
    host.editor.focus()
    if (host.editor.isEditable) host.commands.run(command, ...args)
  },
})

export function mathTools(overrides: Partial<ExtrasMessages> = {}): UiPlugin {
  return (host) => {
    if (!host.commands.has('insertMath')) return {}
    const messages = extrasMessages(host.locale, overrides)
    return {
      slash: [
        glyphEntry(
          host,
          'math',
          messages.math,
          'math formul formula latex denklem equation',
          'Σ',
          'insertMath',
          [{ display: false }],
        ),
        glyphEntry(
          host,
          'mathBlock',
          messages.mathBlock,
          'math formul formula latex denklem equation blok block',
          '∑',
          'insertMath',
          [{ display: true }],
        ),
      ],
    }
  }
}

export function footnoteTools(overrides: Partial<ExtrasMessages> = {}): UiPlugin {
  return (host) => {
    if (!host.commands.has('insertFootnote')) return {}
    const messages = extrasMessages(host.locale, overrides)
    return {
      slash: [
        glyphEntry(
          host,
          'footnote',
          messages.footnote,
          'dipnot footnote not note kaynak',
          '¹',
          'insertFootnote',
          [],
        ),
      ],
    }
  }
}
