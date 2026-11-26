export function articleHtml(options?: { paragraphs?: number; seed?: number }): string
export function tableHtml(options?: { rows?: number; columns?: number; seed?: number }): string
export function wordPasteHtml(options?: { bytes?: number; seed?: number }): string
export function reviewHtml(options?: {
  suggestions?: number
  threads?: number
  seed?: number
}): string
export function reviewThreads(options?: { threads?: number }): {
  id: string
  resolved: boolean
  comments: { id: string; author: { id: string; name: string }; body: string; created: string }[]
}[]
