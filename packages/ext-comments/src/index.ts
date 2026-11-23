import { ANNOTATION_GROUP, defineExtension, type Extension, getMarkType } from '@viveeditor/core'
import { Fragment, type MarkType, type Node as ProseMirrorNode, Slice } from 'prosemirror-model'
import { type Command, type EditorState, Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { isCommentId } from './threads.js'

export interface CommentAnchor {
  id: string
  from: number
  to: number
  text: string
}

declare module '@viveeditor/core' {
  interface CommandRegistry {
    addComment: (id: string) => Command
    removeComment: (id: string) => Command
    setActiveComment: (id: string | null) => Command
  }
  interface QueryRegistry {
    comments: () => readonly CommentAnchor[]
    commentsAt: () => readonly string[]
    activeComment: () => string | null
  }
}

const COMMENT = 'comment'
const ATTRIBUTE = 'data-vive-comment'
const ACTIVE_CLASS = 'vive-comment-active'
const MAX_ANCHOR_TEXT = 200

const activeKey = new PluginKey<string | null>('activeComment')

function assertCommentId(value: unknown): void {
  if (!isCommentId(value)) throw new RangeError('Invalid comment id.')
}

const commentIds = (type: MarkType, node: ProseMirrorNode): string[] =>
  node.marks.filter((mark) => mark.type === type).map((mark) => String(mark.attrs.id))

interface CommentIndex {
  anchors: readonly CommentAnchor[]
  segments: ReadonlyMap<string, readonly (readonly [number, number])[]>
}

const indexCache = new WeakMap<ProseMirrorNode, CommentIndex>()

function indexComments(doc: ProseMirrorNode, type: MarkType): CommentIndex {
  const cached = indexCache.get(doc)
  if (cached) return cached
  const anchors = new Map<string, CommentAnchor>()
  const segments = new Map<string, [number, number][]>()
  doc.descendants((node, pos) => {
    if (!node.isInline) return true
    const end = pos + node.nodeSize
    for (const id of commentIds(type, node)) {
      const text = node.isText ? (node.text ?? '') : ''
      const anchor = anchors.get(id)
      const ranges = segments.get(id) ?? []
      const last = ranges.at(-1)
      if (last && last[1] === pos) last[1] = end
      else ranges.push([pos, end])
      segments.set(id, ranges)
      if (!anchor) {
        anchors.set(id, { id, from: pos, to: end, text })
        continue
      }
      anchor.to = end
      if (anchor.text.length < MAX_ANCHOR_TEXT) anchor.text += text
    }
    return false
  })
  const index: CommentIndex = {
    anchors: Object.freeze(
      [...anchors.values()].map((anchor) =>
        Object.freeze({ ...anchor, text: [...anchor.text].slice(0, MAX_ANCHOR_TEXT).join('') }),
      ),
    ),
    segments,
  }
  indexCache.set(doc, index)
  return index
}

function commentsAt(state: EditorState, type: MarkType): string[] {
  const { empty, from, to, $from } = state.selection
  const ids = new Set<string>()
  if (empty) {
    for (const node of [$from.nodeAfter, $from.nodeBefore]) {
      if (node) for (const id of commentIds(type, node)) ids.add(id)
    }
    return [...ids]
  }
  state.doc.nodesBetween(from, to, (node) => {
    for (const id of commentIds(type, node)) ids.add(id)
    return true
  })
  return [...ids]
}

function stripComments(fragment: Fragment, type: MarkType): Fragment {
  let changed = false
  const nodes: ProseMirrorNode[] = []
  fragment.forEach((node) => {
    const content = stripComments(node.content, type)
    const marks = type.removeFromSet(node.marks)
    const same = content === node.content && marks.length === node.marks.length
    changed ||= !same
    nodes.push(
      same ? node : node.isText ? node.mark(marks) : node.type.create(node.attrs, content, marks),
    )
  })
  return changed ? Fragment.from(nodes) : fragment
}

function addComment(type: MarkType, id: string): Command {
  return (state, dispatch) => {
    if (!isCommentId(id) || state.selection.empty) return false
    const mark = type.create({ id })
    const ranges: [number, number][] = []
    for (const { $from, $to } of state.selection.ranges) {
      state.doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
        if (!node.isInline || !parent?.type.allowsMarkType(type)) return true
        ranges.push([Math.max(pos, $from.pos), Math.min(pos + node.nodeSize, $to.pos)])
        return false
      })
    }
    if (ranges.length === 0) return false
    if (dispatch) {
      const transaction = state.tr
      for (const [from, to] of ranges) transaction.addMark(from, to, mark)
      dispatch(transaction.setMeta(activeKey, id))
    }
    return true
  }
}

function removeComment(type: MarkType, id: string): Command {
  return (state, dispatch) => {
    const ranges = indexComments(state.doc, type).segments.get(id)
    if (!ranges) return false
    if (dispatch) {
      const transaction = state.tr
      const mark = type.create({ id })
      for (const [from, to] of ranges) transaction.removeMark(from, to, mark)
      dispatch(transaction)
    }
    return true
  }
}

function activeDecorations(state: EditorState, type: MarkType, id: string | null): DecorationSet {
  const ranges = id === null ? undefined : indexComments(state.doc, type).segments.get(id)
  if (!ranges) return DecorationSet.empty
  return DecorationSet.create(
    state.doc,
    ranges.map(([from, to]) => Decoration.inline(from, to, { class: ACTIVE_CLASS })),
  )
}

export const Comments: Extension<Record<string, never>> = defineExtension({
  name: 'comments',
  defaultOptions: {},
  marks: () => ({
    [COMMENT]: {
      attrs: { id: { validate: assertCommentId } },
      excludes: '',
      inclusive: false,
      spanning: true,
      group: ANNOTATION_GROUP,
      parseDOM: [
        {
          tag: `span[${ATTRIBUTE}]`,
          getAttrs: (node) => {
            const id = (node as HTMLElement).getAttribute(ATTRIBUTE)
            return isCommentId(id) ? { id } : false
          },
        },
      ],
      toDOM: (mark) => {
        const id = mark.attrs.id
        return ['span', isCommentId(id) ? { [ATTRIBUTE]: id } : {}, 0]
      },
    },
  }),
  commands: ({ schema }) => {
    const type = getMarkType(schema, COMMENT)
    return {
      addComment: (id) => addComment(type, id),
      removeComment: (id) => removeComment(type, id),
      setActiveComment: (id) => (state, dispatch) => {
        if (id !== null && !isCommentId(id)) return false
        if (activeKey.getState(state) === id) return false
        dispatch?.(state.tr.setMeta(activeKey, id).setMeta('addToHistory', false))
        return true
      },
    }
  },
  queries: ({ schema }) => {
    const type = getMarkType(schema, COMMENT)
    return {
      comments: (state) => indexComments(state.doc, type).anchors,
      commentsAt: (state) => commentsAt(state, type),
      activeComment: (state) => activeKey.getState(state) ?? null,
    }
  },
  plugins: ({ schema }) => {
    const type = getMarkType(schema, COMMENT)
    return [
      new Plugin<string | null>({
        key: activeKey,
        state: {
          init: () => null,
          apply: (transaction, value) => {
            const next = transaction.getMeta(activeKey) as string | null | undefined
            return next === undefined ? value : next
          },
        },
        props: {
          decorations: (state) => activeDecorations(state, type, activeKey.getState(state) ?? null),
          transformPasted: (slice, view) =>
            view.dragging?.move
              ? slice
              : new Slice(stripComments(slice.content, type), slice.openStart, slice.openEnd),
        },
      }),
    ]
  },
})

export { isCommentId } from './threads.js'
