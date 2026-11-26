import { createThreadStore } from '@viveeditor/ext-comments/threads'
import { commentsPanel } from '@viveeditor/ui/review'

declare const __VIVE_VERSION__: string

const host: unknown = (globalThis as { ViveEditor?: unknown }).ViveEditor
const register: unknown =
  typeof host === 'object' && host !== null ? Reflect.get(host, 'registerAddon') : undefined
if (typeof register === 'function') {
  register('review', __VIVE_VERSION__, { commentsPanel, createThreadStore })
}
