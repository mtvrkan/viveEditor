import {
  attributeValidator,
  cleanAttribute,
  cleanUrl,
  DEFAULT_ALLOWED_PROTOCOLS,
  defineExtension,
  type Extension,
  getMarkType,
  nullOr,
} from '@viveeditor/core'
import type { Mark, MarkType } from 'prosemirror-model'
import type { Command, EditorState } from 'prosemirror-state'

export interface LinkAttributes {
  href: string
  title?: string | null
  newTab?: boolean
}

export interface CurrentLink {
  href: string
  title: string | null
  newTab: boolean
}

export interface LinkOptions {
  protocols: readonly string[]
  rel: string
  openInNewTab: boolean
}

declare module '@viveeditor/core' {
  interface CommandRegistry {
    setLink: (attributes: LinkAttributes) => Command
    unsetLink: () => Command
  }
  interface QueryRegistry {
    link: () => CurrentLink | null
  }
}

const NEW_TAB = '_blank'
const MAX_TITLE = 1000

const isControl = (code: number): boolean => code < 32 || (code >= 127 && code < 160)

function cleanTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const title = Array.from(value, (character) =>
    isControl(character.charCodeAt(0)) ? ' ' : character,
  )
    .join('')
    .trim()
    .slice(0, MAX_TITLE)
  return title === '' ? null : title
}

function targetOf(element: HTMLElement): string | null {
  return (element.getAttribute('target') ?? '').trim().toLowerCase() === NEW_TAB ? NEW_TAB : null
}

function currentLink(state: EditorState, type: MarkType): CurrentLink | null {
  const { $from, from, to, empty } = state.selection
  let mark: Mark | undefined
  if (empty) {
    mark =
      type.isInSet($from.marks()) ??
      type.isInSet($from.nodeAfter?.marks ?? []) ??
      type.isInSet($from.nodeBefore?.marks ?? [])
  } else {
    state.doc.nodesBetween(from, to, (node) => {
      if (mark) return false
      if (node.isText) mark = type.isInSet(node.marks)
      return !mark
    })
  }
  if (!mark) return null
  return {
    href: String(mark.attrs.href ?? ''),
    title: typeof mark.attrs.title === 'string' ? mark.attrs.title : null,
    newTab: mark.attrs.target === NEW_TAB,
  }
}

function linkRange(state: EditorState, mark: Mark): { from: number; to: number } | null {
  const { $from } = state.selection
  const parent = $from.parent
  const hasLink = (index: number): boolean =>
    index >= 0 && index < parent.childCount && mark.isInSet(parent.child(index).marks)
  let index = $from.index()
  if (!hasLink(index)) {
    if (!hasLink(index - 1)) return null
    index -= 1
  }
  let first = index
  let last = index
  while (hasLink(first - 1)) first -= 1
  while (hasLink(last + 1)) last += 1
  let from = $from.start()
  for (let i = 0; i < first; i++) from += parent.child(i).nodeSize
  let to = from
  for (let i = first; i <= last; i++) to += parent.child(i).nodeSize
  return { from, to }
}

function linkAtCursor(state: EditorState, type: MarkType): { from: number; to: number } | null {
  const { $from } = state.selection
  const mark =
    type.isInSet($from.marks()) ??
    type.isInSet($from.nodeAfter?.marks ?? []) ??
    type.isInSet($from.nodeBefore?.marks ?? [])
  return mark ? linkRange(state, mark) : null
}

export const Link: Extension<LinkOptions> = defineExtension({
  name: 'link',
  priority: 110,
  defaultOptions: {
    protocols: DEFAULT_ALLOWED_PROTOCOLS,
    rel: 'noopener noreferrer nofollow',
    openInNewTab: false,
  },
  schemaOptions: (options) => ({ protocols: options.protocols }),
  marks: (options) => ({
    link: {
      attrs: {
        href: cleanAttribute((value) => cleanUrl(value, options.protocols), 'link href'),
        title: cleanAttribute(cleanTitle, 'link title', null),
        target: {
          default: null,
          validate: attributeValidator(
            nullOr((value) => value === NEW_TAB),
            'link target',
          ),
        },
      },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs: (node) => {
            const element = node as HTMLElement
            const href = cleanUrl(element.getAttribute('href'), options.protocols)
            if (href === null) return false
            return {
              href,
              title: cleanTitle(element.getAttribute('title')),
              target: targetOf(element),
            }
          },
        },
      ],
      toDOM: (mark) => {
        const href = cleanUrl(mark.attrs.href, options.protocols)
        const attributes: Record<string, string> = { rel: options.rel }
        if (href !== null) attributes.href = href
        if (typeof mark.attrs.title === 'string') attributes.title = mark.attrs.title
        if (options.openInNewTab || mark.attrs.target === NEW_TAB) attributes.target = NEW_TAB
        return ['a', attributes, 0]
      },
    },
  }),
  commands: ({ schema, options }) => ({
    setLink:
      ({ href, title = null, newTab = false }) =>
      (state, dispatch) => {
        const clean = cleanUrl(href, options.protocols)
        if (clean === null) return false
        const type = getMarkType(schema, 'link')
        const mark = type.create({
          href: clean,
          title: cleanTitle(title),
          target: newTab ? NEW_TAB : null,
        })
        const { from, to, empty } = state.selection
        if (empty) {
          const range = linkAtCursor(state, type)
          if (!range) return false
          dispatch?.(
            state.tr.removeMark(range.from, range.to, type).addMark(range.from, range.to, mark),
          )
          return true
        }
        dispatch?.(state.tr.removeMark(from, to, type).addMark(from, to, mark).scrollIntoView())
        return true
      },
    unsetLink: () => (state, dispatch) => {
      const type = getMarkType(schema, 'link')
      const { from, to, empty } = state.selection
      if (empty) {
        const range = linkAtCursor(state, type)
        if (!range) return false
        dispatch?.(state.tr.removeMark(range.from, range.to, type))
        return true
      }
      if (!state.doc.rangeHasMark(from, to, type)) return false
      dispatch?.(state.tr.removeMark(from, to, type))
      return true
    },
  }),
  queries: ({ schema }) => ({
    link: (state) => currentLink(state, getMarkType(schema, 'link')),
  }),
})
