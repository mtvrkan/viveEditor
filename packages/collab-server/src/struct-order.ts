import type * as Y from 'yjs'

export type Struct = Y.Item | Y.GC | Y.Skip

export interface Range {
  clock: number
  len: number
}

export function search(list: readonly Struct[] | undefined, clock: number): Struct | null {
  if (!list) return null
  let low = 0
  let high = list.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const struct = list[middle] as Struct
    if (clock < struct.id.clock) high = middle - 1
    else if (clock >= struct.id.clock + struct.length) low = middle + 1
    else return struct
  }
  return null
}

export function deletedPart(
  ranges: readonly Range[] | undefined,
  clock: number,
  text: string,
): string {
  if (!ranges) return ''
  let part = ''
  for (const range of ranges) {
    const from = Math.max(clock, range.clock)
    const to = Math.min(clock + text.length, range.clock + range.len)
    if (from < to) part += text.slice(from - clock, to - clock)
  }
  return part
}

export function firstAt(list: readonly Struct[], clock: number): number {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    const struct = list[middle] as Struct
    if (struct.id.clock + struct.length <= clock) low = middle + 1
    else high = middle
  }
  return low
}

export function covers(
  ranges: readonly Range[] | undefined,
  clock: number,
  length: number,
): boolean {
  if (!ranges) return false
  let low = 0
  let high = ranges.length
  while (low < high) {
    const middle = (low + high) >> 1
    const range = ranges[middle] as Range
    if (range.clock + range.len <= clock) low = middle + 1
    else high = middle
  }
  let reached = clock
  for (let index = low; index < ranges.length; index++) {
    const range = ranges[index] as Range
    if (range.clock > reached) return false
    reached = Math.max(reached, range.clock + range.len)
    if (reached >= clock + length) return true
  }
  return false
}

export const idKey = (id: Y.ID): string => `${id.client}:${id.clock}`

export function ordered(children: readonly Y.Item[]): Y.Item[] {
  const byId = new Map(children.map((child) => [idKey(child.id), child]))
  const itemAt = (id: Y.ID): Y.Item | undefined => byId.get(idKey(id))
  const next = new Map<Y.Item | null, Y.Item | null>([[null, null]])
  const previous = new Map<Y.Item | null, Y.Item | null>([[null, null]])
  const link = (left: Y.Item | null, child: Y.Item): void => {
    const right = next.get(left) ?? null
    next.set(left, child)
    next.set(child, right)
    previous.set(child, left)
    previous.set(right, child)
  }
  for (const child of children) {
    const left = child.origin ? itemAt(child.origin) : undefined
    const right = child.rightOrigin ? itemAt(child.rightOrigin) : undefined
    if (left && next.has(left)) link(left, child)
    else if (right && next.has(right)) link(previous.get(right) ?? null, child)
    else if (child.origin === null) link(null, child)
    else link(previous.get(null) ?? null, child)
  }
  const list: Y.Item[] = []
  for (let current = next.get(null) ?? null; current; current = next.get(current) ?? null) {
    list.push(current)
  }
  return list
}
