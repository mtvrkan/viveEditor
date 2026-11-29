import type { ImageUploader, UploadResult } from '@viveeditor/ext-image'
import type { ClassicUpload } from './presets.js'

const TOKEN = /^[A-Za-z0-9._~+/=-]{1,4096}$/
const KNOWN_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

function readResult(value: unknown): UploadResult {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('The upload answer is not a JSON object')
  }
  const src: unknown = Reflect.get(value, 'src')
  if (typeof src !== 'string' || src === '') throw new TypeError('The upload answer has no src')
  const result: { src: string; width?: number; height?: number } = { src }
  for (const key of ['width', 'height'] as const) {
    const size: unknown = Reflect.get(value, key)
    if (size === undefined) continue
    if (!isSize(size)) throw new TypeError(`The upload answer has an invalid ${key}`)
    result[key] = size
  }
  return result
}

function sender(target: string, token: string | undefined): ImageUploader {
  return async (file, { signal }) => {
    const body = new FormData()
    body.append('file', file, file.name)
    const response = await fetch(target, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(token ? { 'X-CSRF-TOKEN': token } : {}) },
      body,
      signal,
    })
    if (response.type !== 'basic') throw new TypeError('The upload answer is not same-origin')
    if (!response.ok) throw new TypeError(`The upload failed with ${response.status}`)
    const type = response.headers.get('Content-Type') ?? ''
    if (!/^application\/json(\s*;|$)/i.test(type)) {
      throw new TypeError('The upload answer is not JSON')
    }
    return readResult(await response.json())
  }
}

export function uploadFor(textarea: HTMLTextAreaElement): ClassicUpload | undefined {
  const { uploadUrl, uploadToken, uploadTypes } = textarea.dataset
  if (uploadUrl === undefined) return undefined
  const page = textarea.ownerDocument
  const fail = (reason: string): undefined => {
    console.error(`[viveEditor] ${reason}; images can only be added by address.`)
    return undefined
  }
  const origin = page.defaultView?.location.origin
  if (origin === undefined || origin === '' || origin === 'null') {
    return fail('the page has no origin to upload to')
  }
  let target: URL
  try {
    target = new URL(uploadUrl, page.baseURI)
  } catch {
    return fail('data-upload-url is not a valid address')
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return fail('data-upload-url must be an http or https address')
  }
  if (target.origin !== origin) {
    return fail('data-upload-url must be on the same origin as the page')
  }
  if (uploadToken !== undefined && !TOKEN.test(uploadToken)) {
    return fail('data-upload-token is not a valid token')
  }
  const upload = sender(target.href, uploadToken)
  if (uploadTypes === undefined) return { upload }
  const wanted = uploadTypes.split(',').map((type) => type.trim().toLowerCase())
  const mimeTypes = KNOWN_TYPES.filter((type) => wanted.includes(type))
  if (mimeTypes.length === 0) return fail('data-upload-types names no supported image type')
  return { upload, mimeTypes }
}
