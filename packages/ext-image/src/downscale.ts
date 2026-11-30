export interface ImageDownscaleOptions {
  maxPixels: number
  quality: number
}

export const DOWNSCALE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp']

export const MAX_DOWNSCALE_INPUT: number = 64 * 1024 * 1024

export const canDownscale = (file: File, options: ImageDownscaleOptions | null): boolean =>
  options !== null &&
  typeof createImageBitmap === 'function' &&
  DOWNSCALE_TYPES.includes(file.type) &&
  file.size <= MAX_DOWNSCALE_INPUT

function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  type: string,
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return Promise.resolve(null)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = 0
        canvas.height = 0
        resolve(blob)
      },
      type,
      quality,
    )
  })
}

export async function downscaleImage(
  file: File,
  type: string,
  options: ImageDownscaleOptions,
): Promise<File | null> {
  const bitmap = await createImageBitmap(file)
  try {
    const pixels = bitmap.width * bitmap.height
    if (pixels <= options.maxPixels) return null
    const scale = Math.sqrt(options.maxPixels / pixels)
    const width = Math.max(1, Math.floor(bitmap.width * scale))
    const height = Math.max(1, Math.floor(bitmap.height * scale))
    const blob = await encode(bitmap, width, height, type, options.quality)
    if (!blob || blob.type !== type) return null
    return new File([blob], file.name, { type, lastModified: file.lastModified })
  } finally {
    bitmap.close()
  }
}
