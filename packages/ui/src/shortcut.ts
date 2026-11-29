export const isApple: boolean =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)

export const SHORTCUT_LIST_KEYS: string = isApple ? 'Ctrl-Alt-0' : 'Alt-0'

const APPLE_KEYS: Readonly<Record<string, string>> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃' }

export function displayShortcut(shortcut: string): string {
  const keys = shortcut.split('-')
  if (isApple) {
    return keys.map((key) => APPLE_KEYS[key] ?? key).join('')
  }
  return keys.map((key) => (key === 'Mod' ? 'Ctrl' : key)).join('+')
}

export function ariaShortcut(shortcut: string): string {
  return shortcut
    .split('-')
    .map((key) =>
      key === 'Mod' ? (isApple ? 'Meta' : 'Control') : key === 'Ctrl' ? 'Control' : key,
    )
    .join('+')
}
