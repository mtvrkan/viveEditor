import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canDownscale, downscaleImage, MAX_DOWNSCALE_INPUT } from '../src/downscale.js'

const OPTIONS = { maxPixels: 12_500_000, quality: 0.9 }

let drawn: { width: number; height: number } | null = null
let encodeAs: string | null = null

function stubBrowser(width: number, height: number): ReturnType<typeof vi.fn> {
  const close = vi.fn()
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width, height, close })),
  )
  return close
}

beforeEach(() => {
  drawn = null
  encodeAs = null
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: () => {
        drawn = { width: this.width, height: this.height }
      },
    } as unknown as CanvasRenderingContext2D
  } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) => {
    callback(new Blob(['encoded'], { type: encodeAs ?? type ?? 'image/png' }))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const photo = (type = 'image/jpeg', size = 4) =>
  new File([new Uint8Array(size)], 'telefon.jpg', { type, lastModified: 7 })

describe('downscaleImage', () => {
  it('shrinks a 24 MP photo under the pixel limit and keeps its shape, type and name', async () => {
    const close = stubBrowser(6000, 4000)

    const smaller = await downscaleImage(photo(), 'image/jpeg', OPTIONS)

    expect(smaller?.type).toBe('image/jpeg')
    expect(smaller?.name).toBe('telefon.jpg')
    expect(smaller?.lastModified).toBe(7)
    expect(drawn && drawn.width * drawn.height).toBeLessThanOrEqual(OPTIONS.maxPixels)
    expect(drawn && Math.abs(drawn.width / drawn.height - 1.5)).toBeLessThan(0.01)
    expect(close).toHaveBeenCalledOnce()
  })

  it('leaves a 12 MP phone photo alone', async () => {
    const close = stubBrowser(4032, 3024)

    const smaller = await downscaleImage(photo(), 'image/jpeg', OPTIONS)

    expect(smaller).toBeNull()
    expect(drawn).toBeNull()
    expect(close).toHaveBeenCalledOnce()
  })

  it('keeps the original when the browser cannot write that format', async () => {
    stubBrowser(8000, 6000)
    encodeAs = 'image/png'

    const smaller = await downscaleImage(photo('image/webp'), 'image/webp', OPTIONS)

    expect(smaller).toBeNull()
  })
})

describe('canDownscale', () => {
  it('accepts JPEG, PNG and WebP within the input limit', () => {
    stubBrowser(1, 1)

    expect(canDownscale(photo('image/jpeg'), OPTIONS)).toBe(true)
    expect(canDownscale(photo('image/png'), OPTIONS)).toBe(true)
    expect(canDownscale(photo('image/webp'), OPTIONS)).toBe(true)
  })

  it('skips GIF and AVIF, turned-off options and files over the input limit', () => {
    stubBrowser(1, 1)
    const huge = { type: 'image/jpeg', size: MAX_DOWNSCALE_INPUT + 1 } as File

    expect(canDownscale(photo('image/gif'), OPTIONS)).toBe(false)
    expect(canDownscale(photo('image/avif'), OPTIONS)).toBe(false)
    expect(canDownscale(photo(), null)).toBe(false)
    expect(canDownscale(huge, OPTIONS)).toBe(false)
  })

  it('is off where the browser has no image decoding', () => {
    vi.stubGlobal('createImageBitmap', undefined)

    expect(canDownscale(photo(), OPTIONS)).toBe(false)
  })
})
