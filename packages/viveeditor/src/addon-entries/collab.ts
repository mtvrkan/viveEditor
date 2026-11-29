import { Collaboration, createCollabProvider, followCollabUser } from '@viveeditor/collab'
import { createSharedThreads } from '@viveeditor/collab/threads'
import { collabPresence } from '@viveeditor/ui/collab'

declare const __VIVE_VERSION__: string

const collaboration = (provider: Parameters<typeof followCollabUser>[1]) =>
  Collaboration.configure({ provider })

const host: unknown = (globalThis as { ViveEditor?: unknown }).ViveEditor
const register: unknown =
  typeof host === 'object' && host !== null ? Reflect.get(host, 'registerAddon') : undefined
if (typeof register === 'function') {
  register('collab', __VIVE_VERSION__, {
    collaboration,
    collabPresence,
    createCollabProvider,
    createSharedThreads,
    followCollabUser,
  })
}
