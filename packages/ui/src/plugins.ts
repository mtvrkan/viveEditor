import type { Editor } from '@viveeditor/core'
import type { CommandAccess } from './commands.js'
import type { DocumentThreads } from './file-menu.js'
import type { IconName } from './icons.js'
import type { Locale, Messages } from './messages.js'

export interface SlashEntry {
  id: string
  label: string
  keywords: string
  icon?: IconName | Node
  hint?: string
  run(): void
}

export interface UiPluginHost {
  readonly editor: Editor
  readonly commands: CommandAccess
  readonly messages: Messages
  readonly locale: Locale
  readonly root: HTMLElement
  announce(text: string): void
  report(error: unknown): void
  closeFloating(): void
}

export interface UiPluginInstance {
  slash?: readonly SlashEntry[]
  bubble?: readonly HTMLButtonElement[]
  toolbar?: readonly HTMLButtonElement[]
  handleKey?(event: KeyboardEvent): boolean
  update?(focused: boolean): void
  tools?: Readonly<Record<string, (anchor: HTMLElement) => void>>
  threads?: DocumentThreads
  isOpen?(): boolean
  destroy?(): void
}

export type UiPlugin = (host: UiPluginHost) => UiPluginInstance

export interface PluginSet {
  slash(): SlashEntry[]
  bubble(): HTMLButtonElement[]
  toolbar(): HTMLButtonElement[]
  isOpen(): boolean
  handleKey(event: KeyboardEvent): boolean
  update(focused: boolean): void
  tools: ReadonlyMap<string, (anchor: HTMLElement) => void>
  threads(): DocumentThreads | null
  destroy(): void
}

export function startPlugins(
  plugins: readonly UiPlugin[],
  host: UiPluginHost,
  report: (error: unknown) => void,
): PluginSet {
  const guard = <T>(fallback: T, run: () => T): T => {
    try {
      return run()
    } catch (error) {
      report(error)
      return fallback
    }
  }
  const instances = plugins.flatMap((plugin) => guard<UiPluginInstance[]>([], () => [plugin(host)]))
  const tools = new Map<string, (anchor: HTMLElement) => void>()
  for (const plugin of instances) {
    for (const [id, run] of Object.entries(plugin.tools ?? {})) {
      if (!tools.has(id)) tools.set(id, (anchor) => guard(undefined, () => run(anchor)))
    }
  }
  const owner = instances.find((plugin) => plugin.threads)?.threads
  const documentThreads: DocumentThreads | null = owner
    ? {
        export: () => guard([], () => owner.export()),
        import: (list) => guard(undefined, () => owner.import(list)),
      }
    : null
  return {
    tools,
    threads: () => documentThreads,
    slash: () => instances.flatMap((plugin) => plugin.slash ?? []),
    bubble: () => instances.flatMap((plugin) => plugin.bubble ?? []),
    toolbar: () => instances.flatMap((plugin) => plugin.toolbar ?? []),
    isOpen: () => instances.some((plugin) => guard(false, () => plugin.isOpen?.() ?? false)),
    handleKey: (event) =>
      instances.some((plugin) => guard(false, () => plugin.handleKey?.(event) ?? false)),
    update: (focused) => {
      for (const plugin of instances) guard(undefined, () => plugin.update?.(focused))
    },
    destroy: () => {
      for (const plugin of instances) guard(undefined, () => plugin.destroy?.())
    },
  }
}
