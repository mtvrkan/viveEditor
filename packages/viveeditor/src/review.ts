import type { ThreadStore } from '@viveeditor/ext-comments/threads'
import type { UiPlugin } from '@viveeditor/ui'
import type { ReviewKit } from './addons.js'

export interface TextareaReview {
  readonly field: HTMLInputElement | HTMLTextAreaElement
  readonly store: ThreadStore
  readonly plugin: UiPlugin
  reset(): void
  destroy(): void
}

function threadsField(
  textarea: HTMLTextAreaElement,
): HTMLInputElement | HTMLTextAreaElement | null {
  const id = textarea.dataset.threads
  if (!id) return null
  const element = textarea.ownerDocument.getElementById(id)
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element
    : null
}

function parseThreads(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return []
  }
}

export async function prepareReview(
  textarea: HTMLTextAreaElement,
  load: (() => Promise<ReviewKit>) | undefined,
): Promise<TextareaReview | null> {
  const field = threadsField(textarea)
  if (!field) return null
  if (!load) {
    console.warn('[viveEditor] Comments need the CDN script or the comments panel from npm.')
    return null
  }
  let kit: ReviewKit
  try {
    kit = await load()
  } catch (error) {
    console.warn('[viveEditor] The comments add-on could not be loaded.', error)
    return null
  }
  const initial = field.value
  const store = kit.createThreadStore(parseThreads(initial))
  const { userId, userName } = textarea.dataset
  const user = userId && userName ? { id: userId, name: userName } : null
  const write = (): void => {
    const value = JSON.stringify(store)
    if (field.value === value) return
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  write()
  const unsubscribe = store.subscribe(write)
  return {
    field,
    store,
    plugin: kit.commentsPanel({ threads: store, user }),
    reset: () => store.load(parseThreads(initial)),
    destroy: unsubscribe,
  }
}
