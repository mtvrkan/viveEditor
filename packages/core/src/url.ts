export const DEFAULT_ALLOWED_PROTOCOLS: readonly string[] = ['http', 'https', 'mailto', 'tel']

const SCHEME = /^([a-z][a-z0-9+.-]*):/i

function isInvisible(code: number): boolean {
  return (
    code <= 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xad ||
    (code >= 0x200b && code <= 0x200f) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0xfeff
  )
}

export function isAllowedUrl(
  url: string,
  protocols: readonly string[] = DEFAULT_ALLOWED_PROTOCOLS,
): boolean {
  const normalized = Array.from(url)
    .filter((character) => !isInvisible(character.codePointAt(0) ?? 0))
    .join('')
  if (normalized === '') return false
  const scheme = SCHEME.exec(normalized)?.[1]
  if (!scheme) return true
  return protocols.includes(scheme.toLowerCase())
}

const MAX_URL_BYTES = 2048
const LINE_BREAKS = /[\t\n\r]/g
const encoder = new TextEncoder()

function trimEdges(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) <= 0x20) start++
  while (end > start && value.charCodeAt(end - 1) <= 0x20) end--
  return value.slice(start, end)
}

function hasHidden(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code !== 0x20 && isInvisible(code)) return true
  }
  return false
}

export function cleanUrl(
  value: unknown,
  protocols: readonly string[] = DEFAULT_ALLOWED_PROTOCOLS,
): string | null {
  if (typeof value !== 'string') return null
  const url = trimEdges(value.replace(LINE_BREAKS, ''))
  if (url === '' || url.includes('\\') || hasHidden(url)) return null
  if (encoder.encode(url).length > MAX_URL_BYTES) return null
  return isAllowedUrl(url, protocols) ? url : null
}
