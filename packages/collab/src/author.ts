import type { Editor } from '@viveeditor/core'
import type { CollabProvider } from './provider.js'

type AuthorCommand = (author: { id: string; name: string } | null) => boolean

export function followCollabUser(editor: Editor, provider: CollabProvider): () => void {
  const commands = editor.commands as unknown as Record<string, AuthorCommand | undefined>
  let current: string | null | undefined
  const apply = (): void => {
    if (editor.isDestroyed || !('setChangeAuthor' in commands)) return
    const user = provider.user
    const key = user ? `${user.id}\n${user.name}` : null
    if (key === current) return
    current = key
    commands.setChangeAuthor?.(user ? { id: user.id, name: user.name } : null)
  }
  apply()
  const stops = [provider.on('status', apply), provider.on('access', apply)]
  return () => {
    for (const stop of stops) stop()
  }
}
