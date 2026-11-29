import {
  ANNOTATION_GROUP,
  attributeValidator,
  defineExtension,
  type Extension,
} from '@viveeditor/core'
import type { MarkSpec, Schema } from 'prosemirror-model'
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { changesAt, indexChanges, resolveChanges, type TrackedChange } from './changes.js'
import {
  BREAK_ATTRIBUTE,
  type ChangeTypes,
  changeTypes,
  clearSplitBreaks,
  DELETION,
  INSERTION,
} from './structure.js'
import {
  dropInheritedChanges,
  isAnnotationOnly,
  neighbourChange,
  stripChanges,
  suggest,
} from './suggest.js'
import {
  type ChangeAttrs,
  type ChangeAuthor,
  changeAttributes,
  createChangeId,
  isAuthorId,
  isAuthorName,
  isBreakChange,
  isChangeAttrs,
  isChangeAuthor,
  isChangeId,
  isChangeTime,
  readChange,
} from './validate.js'

export type { ChangeKind, TrackedChange } from './changes.js'
export type { BreakChange, BreakKind, ChangeAttrs, ChangeAuthor, ChangeLimits } from './validate.js'
export { CHANGE_LIMITS, isBreakChange, isChangeAuthor, isChangeId } from './validate.js'

export interface TrackChangesOptions {
  user: ChangeAuthor | null
  suggesting: boolean
  locked: boolean
  types: readonly string[]
}

declare module '@viveeditor/core' {
  interface CommandRegistry {
    setSuggesting: (on: boolean) => Command
    toggleSuggesting: () => Command
    setChangeAuthor: (user: ChangeAuthor | null) => Command
    commitSuggestions: () => Command
    acceptChange: (id: string) => Command
    rejectChange: (id: string) => Command
    acceptAllChanges: () => Command
    rejectAllChanges: () => Command
  }
  interface QueryRegistry {
    isSuggesting: () => boolean
    suggestionsLocked: () => boolean
    changeAuthor: () => ChangeAuthor | null
    changes: () => readonly TrackedChange[]
    changesAt: () => readonly string[]
    suggestionRefusals: () => number
  }
}

interface TrackState {
  suggesting: boolean
  user: ChangeAuthor | null
  refusals: number
  pending: readonly (readonly [number, number])[]
}

interface TrackMeta {
  suggesting?: boolean
  user?: ChangeAuthor | null
  refused?: true
  internal?: true
  pending?: readonly (readonly [number, number])[]
  clearPending?: true
}

const trackKey = new PluginKey<TrackState>('trackChanges')
const COMPOSITION_SETTLE = 50
const typesCache = new WeakMap<Schema, ChangeTypes>()

function typesFor(schema: Schema, options: TrackChangesOptions): ChangeTypes {
  let types = typesCache.get(schema)
  if (!types) {
    types = changeTypes(schema, options.types)
    typesCache.set(schema, types)
  }
  return types
}

const readState = (state: EditorState): TrackState =>
  trackKey.getState(state) ?? { suggesting: false, user: null, refusals: 0, pending: [] }

const metaOf = (transaction: Transaction): TrackMeta | undefined =>
  transaction.getMeta(trackKey) as TrackMeta | undefined

function markSpec(tag: 'ins' | 'del'): MarkSpec {
  return {
    attrs: {
      id: { validate: attributeValidator(isChangeId, 'tracked change id') },
      author: { validate: attributeValidator(isAuthorId, 'tracked change author') },
      name: { validate: attributeValidator(isAuthorName, 'tracked change name') },
      time: { validate: attributeValidator(isChangeTime, 'tracked change time') },
    },
    inclusive: false,
    spanning: true,
    group: ANNOTATION_GROUP,
    dropContentWhenInvalid: tag === 'ins',
    parseDOM: [
      {
        tag: `${tag}[data-vive-change]`,
        priority: 60,
        getAttrs: (node: HTMLElement) => readChange(node) ?? false,
      },
      ...(tag === 'ins' ? [{ tag: 'ins[data-vive-change]', priority: 59, ignore: true }] : []),
    ],
    toDOM: (mark) => [tag, isChangeAttrs(mark.attrs) ? changeAttributes(mark.attrs) : {}, 0],
  }
}

function readBreak(element: HTMLElement): unknown {
  const kind = element.getAttribute('data-vive-break')
  const change = readChange(element)
  return change && (kind === 'insert' || kind === 'delete') ? { kind, ...change } : null
}

function compositionRanges(
  transaction: Transaction,
  pending: TrackState['pending'],
): [number, number][] | null {
  const added: [number, number][] = []
  for (let index = 0; index < transaction.steps.length; index++) {
    const step = transaction.steps[index] as Transaction['steps'][number]
    if ((step.toJSON() as { stepType: string }).stepType !== 'replace') return null
    const { from, to, slice } = step as unknown as {
      from: number
      to: number
      slice: { size: number }
    }
    if (to > from) {
      const back = transaction.mapping.slice(0, index)
      const inside = pending.some(([a, b]) => back.map(a, -1) <= from && to <= back.map(b, 1))
      if (!inside) return null
    }
    if (slice.size > 0) {
      const rest = transaction.mapping.slice(index + 1)
      added.push([rest.map(from, -1), rest.map(from + slice.size, 1)])
    }
  }
  return added
}

function commitPending(state: EditorState, types: ChangeTypes): Transaction | null {
  const { pending, user, suggesting } = readState(state)
  if (pending.length === 0) return null
  const transaction = state.tr.setMeta(trackKey, { clearPending: true } satisfies TrackMeta)
  if (suggesting && user) {
    const size = state.doc.content.size
    const clamp = (pos: number): number => Math.max(0, Math.min(pos, size))
    const own = (pos: number, side: -1 | 1): ChangeAttrs | null =>
      neighbourChange(state.doc, clamp(pos), types.insertion, user.id, side)
    const mark = types.insertion.create(
      pending.reduce<ChangeAttrs | null>(
        (found, [from, to]) => found ?? own(from, -1) ?? own(to, 1),
        null,
      ) ?? {
        id: createChangeId(),
        author: user.id,
        name: user.name,
        time: new Date().toISOString(),
      },
    )
    for (const [from, to] of pending) {
      const start = clamp(from)
      const end = Math.max(start, clamp(to))
      if (end > start) transaction.addMark(start, end, mark)
    }
  }
  return transaction
}

function commitComposition(view: EditorView, types: ChangeTypes): void {
  if (view.isDestroyed) return
  if (view.composing) {
    setTimeout(() => commitComposition(view, types), COMPOSITION_SETTLE)
    return
  }
  const transaction = commitPending(view.state, types)
  if (transaction) view.dispatch(transaction)
}

function refuse(state: EditorState): Transaction {
  return state.tr
    .setMeta(trackKey, { refused: true } satisfies TrackMeta)
    .setMeta('addToHistory', false)
}

const isSharedUndo = (plugin: Plugin): boolean =>
  (plugin as unknown as { key: string }).key === 'y-undo$'

function resolveCommand(
  options: TrackChangesOptions,
  types: ChangeTypes,
  ids: readonly string[] | null,
  accept: boolean,
): Command {
  return (state, dispatch) => {
    if (options.locked) return false
    if (ids !== null && !ids.every(isChangeId)) return false
    const transaction = state.tr
    if (!resolveChanges(transaction, types, ids, accept)) return false
    if (state.plugins.some(isSharedUndo)) transaction.setMeta('addToHistory', false)
    dispatch?.(
      transaction.setMeta(trackKey, { internal: true } satisfies TrackMeta).scrollIntoView(),
    )
    return true
  }
}

export const TrackChanges: Extension<TrackChangesOptions> = defineExtension<TrackChangesOptions>({
  name: 'trackChanges',
  defaultOptions: { user: null, suggesting: false, locked: false, types: ['paragraph', 'heading'] },
  marks: () => ({ [INSERTION]: markSpec('ins'), [DELETION]: markSpec('del') }),
  attributes: (options) => [
    {
      types: options.types,
      attributes: {
        [BREAK_ATTRIBUTE]: {
          default: null,
          parse: readBreak,
          render: (value) =>
            isBreakChange(value)
              ? { 'data-vive-break': value.kind, ...changeAttributes(value) }
              : null,
          validate: attributeValidator(
            (value) => value === null || isBreakChange(value),
            'tracked change break',
          ),
        },
      },
    },
  ],
  commands: ({ schema, options }) => {
    const types = typesFor(schema, options)
    const setSuggesting =
      (on: boolean): Command =>
      (state, dispatch) => {
        const current = readState(state)
        if (on && !current.user) return false
        if (!on && options.locked) return false
        if (current.suggesting !== on) {
          dispatch?.(
            state.tr
              .setMeta(trackKey, { suggesting: on } satisfies TrackMeta)
              .setMeta('addToHistory', false),
          )
        }
        return true
      }
    return {
      setSuggesting,
      toggleSuggesting: () => (state, dispatch) =>
        setSuggesting(!readState(state).suggesting)(state, dispatch),
      setChangeAuthor: (user) => (state, dispatch) => {
        if (user !== null && !isChangeAuthor(user)) return false
        const current = readState(state)
        if (user === null && current.suggesting && options.locked) return false
        const next = user === null ? null : { id: user.id, name: user.name }
        const meta: TrackMeta = {
          user: next,
          suggesting: next !== null && (current.suggesting || options.locked),
        }
        dispatch?.(state.tr.setMeta(trackKey, meta).setMeta('addToHistory', false))
        return true
      },
      commitSuggestions: () => (state, dispatch) => {
        const transaction = commitPending(state, types)
        if (!transaction) return false
        dispatch?.(transaction)
        return true
      },
      acceptChange: (id) => resolveCommand(options, types, [id], true),
      rejectChange: (id) => resolveCommand(options, types, [id], false),
      acceptAllChanges: () => resolveCommand(options, types, null, true),
      rejectAllChanges: () => resolveCommand(options, types, null, false),
    }
  },
  queries: ({ schema, options }) => {
    const types = typesFor(schema, options)
    return {
      isSuggesting: (state) => readState(state).suggesting,
      suggestionsLocked: () => options.locked,
      changeAuthor: (state) => readState(state).user,
      changes: (state) => indexChanges(state.doc, types).changes,
      changesAt: (state) => changesAt(state, types),
      suggestionRefusals: (state) => readState(state).refusals,
    }
  },
  pausesInputRules: (state) => readState(state).suggesting,
  transformTransaction: (transaction, state, { schema, options }) => {
    const track = readState(state)
    const tracking = track.suggesting && track.user !== null
    if (!transaction.docChanged) return null
    if (
      metaOf(transaction) ||
      transaction.getMeta('addToHistory') === false ||
      transaction.getMeta('history$') !== undefined
    ) {
      return null
    }
    const types = typesFor(schema, options)
    if (!tracking && !options.locked) {
      const dropped = dropInheritedChanges(transaction, types, track.user)
      const target = dropped ?? transaction
      return clearSplitBreaks(target, track.user?.id ?? null, false) || dropped ? target : null
    }
    if (isAnnotationOnly(transaction, types)) return null
    if (!tracking || !track.user) return refuse(state)
    try {
      if (transaction.getMeta('composition') !== undefined) {
        const pending = compositionRanges(transaction, track.pending)
        if (pending) return transaction.setMeta(trackKey, { pending } satisfies TrackMeta)
      }
      const out = suggest(transaction, state, types, track.user)
      if (out) clearSplitBreaks(out, track.user.id, true)
      return out ?? refuse(state)
    } catch {
      return refuse(state)
    }
  },
  plugins: ({ schema, options }) => {
    const types = typesFor(schema, options)
    const user = isChangeAuthor(options.user)
      ? { id: options.user.id, name: options.user.name }
      : null
    return [
      new Plugin<TrackState>({
        key: trackKey,
        state: {
          init: () => ({
            suggesting: (options.suggesting || options.locked) && user !== null,
            user,
            refusals: 0,
            pending: [],
          }),
          apply: (transaction, value) => {
            const meta = metaOf(transaction)
            let pending = value.pending
            if (transaction.docChanged && pending.length > 0) {
              pending = pending
                .map(
                  ([from, to]) =>
                    [transaction.mapping.map(from, -1), transaction.mapping.map(to, 1)] as const,
                )
                .filter(([from, to]) => to > from)
            }
            if (!meta) return pending === value.pending ? value : { ...value, pending }
            return {
              suggesting: meta.suggesting ?? value.suggesting,
              user: meta.user === undefined ? value.user : meta.user,
              refusals: value.refusals + (meta.refused ? 1 : 0),
              pending: meta.clearPending ? [] : [...pending, ...(meta.pending ?? [])],
            }
          },
        },
        props: {
          transformPasted: (slice, view) =>
            view.dragging?.move ? slice : stripChanges(slice, types),
          handleDOMEvents: {
            blur: (view) => {
              commitComposition(view, types)
              return false
            },
            compositionend: (view) => {
              if (readState(view.state).suggesting) {
                setTimeout(() => commitComposition(view, types), COMPOSITION_SETTLE)
              }
              return false
            },
          },
        },
      }),
    ]
  },
})

export { createChangeId }
