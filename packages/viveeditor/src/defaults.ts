import type { MarkdownConverter } from '@viveeditor/markdown/paste'
import type { FileOptions, PanelSource } from '@viveeditor/ui'
import type { ReviewKit } from './addons.js'

export interface DropInDefaults {
  files?: FileOptions
  markdown?: () => Promise<MarkdownConverter>
  panels?: PanelSource
  review?: () => Promise<ReviewKit>
}

let current: DropInDefaults = {}

export function setDropInDefaults(defaults: DropInDefaults): void {
  current = defaults
}

export function dropInDefaults(): DropInDefaults {
  return current
}
