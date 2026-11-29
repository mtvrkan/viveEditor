import MarkdownIt from 'markdown-it'
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs'
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs'
import type Token from 'markdown-it/lib/token.mjs'
import { MAX_MARKDOWN_LENGTH } from './limits.js'

const TASK_MARKER = /^\[([ xX])\](?:\s+|$)/

function firstInline(tokens: Token[], itemIndex: number): Token | null {
  const next = tokens[itemIndex + 1]
  const inline = next?.type === 'paragraph_open' ? tokens[itemIndex + 2] : next
  return inline?.type === 'inline' ? inline : null
}

function closingIndex(tokens: Token[], openIndex: number): number {
  const open = tokens[openIndex]
  if (!open) return -1
  for (let index = openIndex + 1; index < tokens.length; index++) {
    const token = tokens[index]
    if (token?.type === open.type.replace('_open', '_close') && token.level === open.level) {
      return index
    }
  }
  return -1
}

function markTaskLists(state: StateCore): void {
  const { tokens } = state
  tokens.forEach((list, listIndex) => {
    if (list.type !== 'bullet_list_open') return
    const end = closingIndex(tokens, listIndex)
    const items = tokens
      .slice(listIndex + 1, end)
      .map((token, offset) => ({ token, index: listIndex + 1 + offset }))
      .filter(({ token }) => token.type === 'list_item_open' && token.level === list.level + 1)
    const markers = items.map(({ index }) => {
      const inline = firstInline(tokens, index)
      const match = inline ? TASK_MARKER.exec(inline.content) : null
      return match && inline ? { inline, match } : null
    })
    if (items.length === 0 || markers.some((marker) => marker === null)) return
    list.attrSet('data-type', 'taskList')
    items.forEach(({ token }, position) => {
      const marker = markers[position]
      if (!marker) return
      token.attrSet('data-type', 'taskItem')
      token.attrSet('data-checked', String(marker.match[1] !== ' '))
      const { inline, match } = marker
      inline.content = inline.content.slice(match[0].length)
      const text = inline.children?.[0]
      if (text?.type === 'text') text.content = text.content.replace(TASK_MARKER, '')
    })
  })
}

function trimCodeEndings(state: StateCore): void {
  for (const token of state.tokens) {
    if (token.type === 'fence' || token.type === 'code_block') {
      token.content = token.content.replace(/\r?\n$/, '')
    }
  }
}

function unwrapImageParagraphs(state: StateCore): void {
  const { tokens } = state
  tokens.forEach((token, index) => {
    const inline = tokens[index + 1]
    const close = tokens[index + 2]
    if (token.type !== 'paragraph_open' || close?.type !== 'paragraph_close') return
    const children = inline?.children ?? []
    const onlyImages =
      children.some((child) => child.type === 'image') &&
      children.every(
        (child) =>
          child.type === 'image' ||
          child.type === 'softbreak' ||
          (child.type === 'text' && child.content.trim() === ''),
      )
    if (!onlyImages) return
    const opensItem = tokens[index - 1]?.type === 'list_item_open'
    token.hidden = !opensItem
    close.hidden = !opensItem
  })
}

const SCRIPT_TAGS = ['sup', 'sub'] as const
type ScriptTag = (typeof SCRIPT_TAGS)[number]
type CloseSearch = { from: number; end: number }

const closings = new WeakMap<StateInline, Map<ScriptTag, CloseSearch>>()

function closingTag(state: StateInline, tag: ScriptTag, from: number): number {
  let searches = closings.get(state)
  if (!searches) {
    searches = new Map()
    closings.set(state, searches)
  }
  const known = searches.get(tag)
  if (known && known.from <= from && (known.end < 0 || known.end >= from)) return known.end
  const end = state.src.indexOf(`</${tag}>`, from)
  searches.set(tag, { from, end })
  return end
}

function scriptTag(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state
  if (src.charCodeAt(pos) !== 0x3c) return false
  const tag = SCRIPT_TAGS.find((name) => src.startsWith(`<${name}>`, pos))
  if (!tag) return false
  const start = pos + tag.length + 2
  const end = closingTag(state, tag, start)
  if (end < 0 || end > posMax || end === start) return false
  if (silent) return true
  state.posMax = end
  state.pos = start
  state.push(`${tag}_open`, tag, 1)
  state.md.inline.tokenize(state)
  state.push(`${tag}_close`, tag, -1)
  state.pos = end + tag.length + 3
  state.posMax = posMax
  return true
}

const markdown = new MarkdownIt('default', { html: false, linkify: false, breaks: false })
Object.assign(markdown.options, { maxNesting: 20 })
markdown.inline.ruler.before('html_inline', 'vive_script', scriptTag)
markdown.core.ruler.after('inline', 'vive_markdown', (state) => {
  markTaskLists(state)
  trimCodeEndings(state)
  unwrapImageParagraphs(state)
  return true
})

export function markdownToHtml(source: string): string {
  if (source.length > MAX_MARKDOWN_LENGTH) {
    throw new RangeError(`Markdown is longer than ${MAX_MARKDOWN_LENGTH} characters.`)
  }
  return markdown.render(source)
}
