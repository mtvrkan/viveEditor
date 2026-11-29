import { defineExtension, type Extension, readPendingSelection } from '@viveeditor/core'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from 'prosemirror-state'
import {
  prosemirrorToYXmlFragment,
  redo,
  undo,
  yCursorPlugin,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
  yUndoPluginKey,
} from 'y-prosemirror'
import { buildCursor, buildSelection } from './cursor.js'
import type { CollabProvider } from './provider.js'

export interface CollaborationOptions {
  provider: CollabProvider | null
  cursors: boolean
}

declare module '@viveeditor/core' {
  interface QueryRegistry {
    collabStatus: () => CollabProvider['status'] | null
  }
}

export const FRAGMENT = 'default'

const collabKey = new PluginKey<ProseMirrorNode>('viveCollab')

interface UndoState {
  undoManager?: { undoStack: unknown[]; redoStack: unknown[] }
}

const stackSize = (state: EditorState, stack: 'undoStack' | 'redoStack'): number =>
  (yUndoPluginKey.getState(state) as UndoState | undefined)?.undoManager?.[stack].length ?? 0

const undoCommand: Command = (state, dispatch) =>
  dispatch ? undo(state) : stackSize(state, 'undoStack') > 0

const redoCommand: Command = (state, dispatch) =>
  dispatch ? redo(state) : stackSize(state, 'redoStack') > 0

const isSynced = (transaction: Transaction): boolean =>
  (transaction.getMeta(ySyncPluginKey) as { isChangeOrigin?: unknown } | undefined)
    ?.isChangeOrigin === true

const canWrite = (provider: CollabProvider): boolean =>
  provider.access === 'write' || (provider.access === null && provider.offline)

const isEmptyDocument = (doc: ProseMirrorNode): boolean =>
  doc.childCount === 0 ||
  (doc.childCount === 1 &&
    doc.firstChild?.isTextblock === true &&
    doc.firstChild.content.size === 0)

function collabPlugin(provider: CollabProvider): Plugin<ProseMirrorNode> {
  const fragment = provider.doc.getXmlFragment(FRAGMENT)
  return new Plugin<ProseMirrorNode>({
    key: collabKey,
    state: {
      init: (_config, state) => state.doc,
      apply: (_transaction, initial) => initial,
    },
    filterTransaction: (transaction) =>
      !transaction.docChanged || isSynced(transaction) || canWrite(provider),
    props: {
      editable: () => canWrite(provider),
    },
    view: (view) => {
      const seed = (): void => {
        if (!provider.synced || !provider.canSeed) return
        const initial = collabKey.getState(view.state)
        if (fragment.length > 0 || !initial || isEmptyDocument(initial)) {
          provider.declineSeed()
          return
        }
        if (!provider.takeSeed()) return
        provider.doc.transact(() => {
          prosemirrorToYXmlFragment(initial, fragment)
        })
      }
      const refresh = (): void => {
        queueMicrotask(() => {
          if (view.isDestroyed) return
          readPendingSelection(view)
          view.dispatch(view.state.tr.setMeta(collabKey, true))
        })
      }
      const stops = [
        provider.on('access', refresh),
        provider.on('status', refresh),
        provider.on('seed', seed),
        provider.on('synced', seed),
      ]
      provider.attach(view.state.schema)
      return {
        destroy: () => {
          for (const stop of stops) stop()
        },
      }
    },
  })
}

function providerOf(options: CollaborationOptions): CollabProvider {
  if (!options.provider) {
    throw new TypeError('Collaboration needs a provider from createCollabProvider().')
  }
  return options.provider
}

export const Collaboration: Extension<CollaborationOptions> = defineExtension<CollaborationOptions>(
  {
    name: 'collaboration',
    defaultOptions: { provider: null, cursors: true },
    replacesHistory: true,
    isRemoteTransaction: isSynced,
    plugins: ({ options }) => {
      const provider = providerOf(options)
      const fragment = provider.doc.getXmlFragment(FRAGMENT)
      return [
        ySyncPlugin(fragment),
        ...(options.cursors
          ? [
              yCursorPlugin(provider.awareness, {
                cursorBuilder: buildCursor,
                selectionBuilder: buildSelection,
              }),
            ]
          : []),
        yUndoPlugin(),
        collabPlugin(provider),
      ]
    },
    commands: () => ({ undo: () => undoCommand, redo: () => redoCommand }),
    queries: ({ options }) => ({ collabStatus: () => options.provider?.status ?? null }),
    keymap: () => ({ 'Mod-z': undoCommand, 'Shift-Mod-z': redoCommand, 'Mod-y': redoCommand }),
  },
)
