import { refuse, type WorkBudget } from './refusal.js'

export interface Segment {
  readonly text: string
  readonly used: Uint8Array
  free: number
}

export interface Piece {
  readonly value: string
  readonly text: string
}

interface Untouched {
  readonly list: Segment[]
  next: number
}

interface Progress {
  source: Segment | null
  end: number
  readonly done: Set<Segment>
}

export function segmentOf(text: string): Segment {
  return { text, used: new Uint8Array(text.length), free: text.length }
}

export class MovedText {
  private readonly whole = new Map<string, Map<string, Untouched>>()

  constructor(
    private readonly sources: ReadonlyMap<string, readonly Segment[]>,
    private readonly budget: WorkBudget,
  ) {}

  match(pieces: readonly Piece[]): void {
    const progress = new Map<string, Progress>()
    for (const { value, text } of pieces) {
      if (text === '') continue
      let state = progress.get(value)
      if (!state) {
        state = { source: null, end: 0, done: new Set() }
        progress.set(value, state)
      }
      const current = state.source
      let found = current
      let offset = current ? this.offsetIn(current, text, state.end) : -1
      if (offset < 0) {
        if (current) state.done.add(current)
        found = this.untouched(value, text, state.done)
        offset = found ? 0 : -1
      }
      if (offset < 0) {
        for (const candidate of this.sources.get(value) ?? []) {
          this.budget.spend(1)
          if (candidate.free < text.length || state.done.has(candidate)) continue
          offset = this.offsetIn(candidate, text, 0)
          if (offset >= 0) {
            found = candidate
            break
          }
        }
      }
      if (!found || offset < 0) refuse('author')
      found.used.fill(1, offset, offset + text.length)
      found.free -= text.length
      state.source = found
      state.end = offset + text.length
    }
  }

  private untouched(value: string, text: string, done: ReadonlySet<Segment>): Segment | null {
    let byText = this.whole.get(value)
    if (!byText) {
      byText = new Map()
      for (const source of this.sources.get(value) ?? []) {
        const entry = byText.get(source.text)
        if (entry) entry.list.push(source)
        else byText.set(source.text, { list: [source], next: 0 })
      }
      this.whole.set(value, byText)
    }
    const entry = byText.get(text)
    if (!entry) return null
    const { list } = entry
    while (entry.next < list.length && (list[entry.next] as Segment).free !== text.length) {
      this.budget.spend(1)
      entry.next += 1
    }
    for (let index = entry.next; index < list.length; index++) {
      this.budget.spend(1)
      const source = list[index] as Segment
      if (source.free === source.text.length && !done.has(source)) return source
    }
    return null
  }

  private offsetIn(source: Segment, text: string, from: number): number {
    for (let start = from; ; ) {
      const offset = source.text.indexOf(text, start)
      this.budget.spend((offset < 0 ? source.text.length : offset + text.length) - start)
      if (offset < 0) return -1
      const taken = source.used.subarray(offset, offset + text.length).lastIndexOf(1)
      if (taken < 0) return offset
      start = offset + taken + 1
    }
  }
}
