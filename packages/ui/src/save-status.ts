import type { Autosave, AutosaveStatus } from './autosave.js'
import { h } from './dom.js'
import type { Messages } from './messages.js'

type SaveKey = 'saveSaved' | 'saveSaving' | 'saveUnsaved'

const LABELS: Readonly<Record<AutosaveStatus, SaveKey | null>> = {
  idle: null,
  pending: 'saveUnsaved',
  saving: 'saveSaving',
  saved: 'saveSaved',
  error: 'saveUnsaved',
}

export interface SaveStatus {
  readonly element: HTMLElement
  sync(): void
}

export function createSaveStatus(autosave: Autosave, messages: Messages): SaveStatus {
  const label = h('span', { class: 've-save-label' })
  const sizes = (['saveSaved', 'saveSaving', 'saveUnsaved'] as const).map((key) =>
    h('span', { class: 've-save-size', 'aria-hidden': 'true' }, [messages[key]]),
  )
  const announce = h('span', { class: 've-sr', 'aria-live': 'polite' })
  const element = h('span', { class: 've-save', 'data-state': 'idle' }, [label, ...sizes, announce])
  let failed = false
  const sync = (): void => {
    const state = autosave.status()
    const key = LABELS[state]
    element.dataset.state = state
    const text = key ? messages[key] : ''
    if (label.textContent !== text) label.textContent = text
    if (state === 'error' && !failed) announce.textContent = messages.saveUnsaved
    else if (state === 'saved' && failed) announce.textContent = messages.saveSaved
    if (state === 'error' || state === 'saved') failed = state === 'error'
  }
  return { element, sync }
}
