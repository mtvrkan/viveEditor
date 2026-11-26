import { h } from '../dom.js'

const MINUTE = 60
const HOUR = 3600
const DAY = 86_400
const WEEK = 604_800

export type ReviewButton = (
  label: string,
  className: string,
  key: string,
  run: () => void,
  visual?: SVGSVGElement,
) => HTMLButtonElement

export function hueOf(id: string): number {
  let hash = 0
  for (const character of id) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 360
  return hash
}

const formatters = new Map<string, Intl.DateTimeFormat | Intl.RelativeTimeFormat>()

function formatter<T extends Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  key: string,
  create: () => T,
): T {
  const cached = formatters.get(key)
  if (cached) return cached as T
  const created = create()
  formatters.set(key, created)
  return created
}

export function relativeTime(value: string, locale: string): { text: string; title: string } {
  const date = new Date(value)
  const title = formatter(
    `long ${locale}`,
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }),
  ).format(date)
  const seconds = Math.round((date.getTime() - Date.now()) / 1000)
  const distance = Math.abs(seconds)
  if (distance >= WEEK) {
    const medium = formatter(
      `medium ${locale}`,
      () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }),
    )
    return { text: medium.format(date), title }
  }
  const format = formatter(
    `relative ${locale}`,
    () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
  )
  const text =
    distance < MINUTE
      ? format.format(0, 'second')
      : distance < HOUR
        ? format.format(Math.round(seconds / MINUTE), 'minute')
        : distance < DAY
          ? format.format(Math.round(seconds / HOUR), 'hour')
          : format.format(Math.round(seconds / DAY), 'day')
  return { text, title }
}

export function avatar(id: string, name: string, locale: string): HTMLElement {
  const element = h('span', { class: 've-review-avatar', 'aria-hidden': 'true' }, [
    [...name][0]?.toLocaleUpperCase(locale) ?? '?',
  ])
  element.style.setProperty('--ve-review-hue', String(hueOf(id)))
  return element
}
