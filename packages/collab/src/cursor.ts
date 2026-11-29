import { COLOR } from './protocol.js'

const NEUTRAL = '#6b7280'
const MAX_NAME = 100

interface CursorUser {
  name?: unknown
  color?: unknown
}

export function cursorColor(value: unknown): string {
  return typeof value === 'string' && COLOR.test(value) ? value : NEUTRAL
}

const channel = (hex: string): number => {
  const value = Number.parseInt(hex, 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function cursorTextColor(color: string): string {
  const luminance =
    0.2126 * channel(color.slice(1, 3)) +
    0.7152 * channel(color.slice(3, 5)) +
    0.0722 * channel(color.slice(5, 7))
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff'
}

const isHidden = (code: number): boolean =>
  code < 0x20 ||
  (code >= 0x7f && code <= 0x9f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069)

export function cursorName(value: unknown): string {
  if (typeof value !== 'string') return ''
  return Array.from(value)
    .filter((character) => !isHidden(character.codePointAt(0) ?? 0))
    .slice(0, MAX_NAME)
    .join('')
}

export function buildCursor(user: CursorUser): HTMLElement {
  const caret = document.createElement('span')
  caret.className = 've-collab-caret'
  caret.setAttribute('aria-hidden', 'true')
  const color = cursorColor(user.color)
  caret.style.setProperty('--ve-collab-color', color)
  caret.style.setProperty('--ve-collab-text', cursorTextColor(color))
  const label = document.createElement('span')
  label.className = 've-collab-name'
  label.textContent = cursorName(user.name)
  caret.append(label)
  return caret
}

export function buildSelection(user: CursorUser): { class: string; style: string } {
  return {
    class: 've-collab-selection',
    style: `--ve-collab-color: ${cursorColor(user.color)}`,
  }
}
