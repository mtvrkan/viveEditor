import { MAX_EDIT_DEPTH } from '@viveeditor/core'

export interface CollabServerLimits {
  authTimeout: number
  authMessage: number
  authConcurrency: number
  failuresPerMinute: number
  connectsPerMinute: number
  longestGrant: number
  hookTimeout: number
  pending: number
  pendingPerAddress: number
  connections: number
  connectionsPerAddress: number
  connectionsPerUser: number
  connectionsPerDocument: number
  roomsPerUser: number
  rooms: number
  message: number
  messagesPerSecond: number
  awarenessMessage: number
  awarenessPerSecond: number
  roomAwarenessPerSecond: number
  clientIds: number
  bytesBurst: number
  bytesPerSecond: number
  roomBytesBurst: number
  roomBytesPerSecond: number
  bufferedAmount: number
  pingInterval: number
  syncInterval: number
  reauthInterval: number
  documentSize: number
  documentItems: number
  outgoingBytes: number
  updateStructs: number
  deleteRanges: number
  stringLength: number
  depth: number
  clockSkew: number
  measureInterval: number
  storeDelay: number
  storeMaxWait: number
  seedTimeout: number
  threadMessage: number
  threadsPerSecond: number
  threadsBurst: number
  threadsSize: number
  threadsPerUser: number
  threadQueue: number
  threadsPending: number
  resolveTimeout: number
}

export const DEFAULT_LIMITS: Readonly<CollabServerLimits> = Object.freeze({
  authTimeout: 5000,
  authMessage: 8192,
  authConcurrency: 100,
  failuresPerMinute: 10,
  connectsPerMinute: 30,
  longestGrant: 3_600_000,
  hookTimeout: 10_000,
  pending: 1000,
  pendingPerAddress: 10,
  connections: 10_000,
  connectionsPerAddress: 20,
  connectionsPerUser: 10,
  connectionsPerDocument: 50,
  roomsPerUser: 5,
  rooms: 1000,
  message: 10_551_296,
  messagesPerSecond: 60,
  awarenessMessage: 2048,
  awarenessPerSecond: 20,
  roomAwarenessPerSecond: 200,
  clientIds: 4,
  bytesBurst: 10_551_296,
  bytesPerSecond: 1_048_576,
  roomBytesBurst: 21_102_592,
  roomBytesPerSecond: 5_242_880,
  bufferedAmount: 14_680_064,
  pingInterval: 30_000,
  syncInterval: 10_000,
  reauthInterval: 10_000,
  documentSize: 10_485_760,
  documentItems: 600_000,
  outgoingBytes: 41_943_040,
  updateStructs: 500_000,
  deleteRanges: 500_000,
  stringLength: 1_048_576,
  depth: MAX_EDIT_DEPTH,
  clockSkew: 600_000,
  measureInterval: 1000,
  storeDelay: 2000,
  storeMaxWait: 30_000,
  seedTimeout: 30_000,
  threadMessage: 65_536,
  threadsPerSecond: 5,
  threadsBurst: 20,
  threadsSize: 2_097_152,
  threadsPerUser: 200,
  threadQueue: 1000,
  threadsPending: 20,
  resolveTimeout: 2000,
})

export function mergeLimits(overrides: Partial<CollabServerLimits> = {}): CollabServerLimits {
  const limits: CollabServerLimits = { ...DEFAULT_LIMITS }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(DEFAULT_LIMITS, key)) throw new TypeError(`Unknown limit "${key}".`)
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new TypeError(`The limit "${key}" must be a positive number.`)
    }
    limits[key as keyof CollabServerLimits] = value
  }
  if (limits.outgoingBytes < limits.documentSize) {
    throw new TypeError('The limit "outgoingBytes" must be at least "documentSize".')
  }
  return limits
}

export class Bucket {
  private tokens: number
  private updated: number

  constructor(
    readonly capacity: number,
    private readonly span: number,
    now: number = Date.now(),
  ) {
    this.tokens = capacity
    this.updated = now
  }

  take(amount: number, now: number = Date.now()): boolean {
    this.refill(now)
    if (this.tokens < amount) return false
    this.tokens -= amount
    return true
  }

  give(amount: number, now: number = Date.now()): void {
    this.refill(now)
    this.tokens = Math.min(this.capacity, this.tokens + amount)
  }

  drain(amount: number, now: number = Date.now()): void {
    this.refill(now)
    this.tokens = Math.max(0, this.tokens - amount)
  }

  used(now: number = Date.now()): number {
    this.refill(now)
    return this.capacity - this.tokens
  }

  full(now: number = Date.now()): boolean {
    this.refill(now)
    return this.tokens >= this.capacity
  }

  private refill(now: number): void {
    const elapsed = Math.max(0, now - this.updated)
    this.updated = now
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed * this.capacity) / this.span)
  }
}

export class Buckets {
  private readonly buckets = new Map<string, Bucket>()

  constructor(
    readonly capacity: number,
    private readonly span: number,
  ) {}

  get(key: string): Bucket {
    let bucket = this.buckets.get(key)
    if (!bucket) {
      bucket = new Bucket(this.capacity, this.span)
      this.buckets.set(key, bucket)
    }
    return bucket
  }

  sweep(now: number = Date.now()): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.full(now)) this.buckets.delete(key)
    }
  }
}

export class Counter {
  private readonly counts = new Map<string, number>()
  total = 0

  get(key: string): number {
    return this.counts.get(key) ?? 0
  }

  add(key: string): void {
    this.counts.set(key, this.get(key) + 1)
    this.total += 1
  }

  remove(key: string): void {
    const current = this.get(key)
    if (current === 0) return
    this.total -= 1
    if (current > 1) this.counts.set(key, current - 1)
    else this.counts.delete(key)
  }
}

export class UserRooms {
  private readonly open = new Counter()
  private readonly distinct = new Counter()

  private static key(userId: string, document: string): string {
    return JSON.stringify([userId, document])
  }

  fits(userId: string, document: string, most: number): boolean {
    return this.open.get(UserRooms.key(userId, document)) > 0 || this.distinct.get(userId) < most
  }

  add(userId: string, document: string): void {
    const key = UserRooms.key(userId, document)
    if (this.open.get(key) === 0) this.distinct.add(userId)
    this.open.add(key)
  }

  remove(userId: string, document: string): void {
    const key = UserRooms.key(userId, document)
    if (this.open.get(key) === 0) return
    this.open.remove(key)
    if (this.open.get(key) === 0) this.distinct.remove(userId)
  }
}

export const burstBucket = (burst: number, perSecond: number): Bucket =>
  new Bucket(burst, (burst / perSecond) * 1000)

export const burstBuckets = (burst: number, perSecond: number): Buckets =>
  new Buckets(burst, (burst / perSecond) * 1000)

export function withTimeout<T>(promise: Promise<T>, delay: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), delay)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const MAPPED_IPV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i

export function addressKey(address: string): string {
  const mapped = MAPPED_IPV4.exec(address)
  if (mapped) return mapped[1] as string
  if (!address.includes(':')) return address
  const [head = '', tail] = address.split('::', 2)
  const front = head === '' ? [] : head.split(':')
  const back = tail === undefined || tail === '' ? [] : tail.split(':')
  const groups =
    tail === undefined
      ? front
      : [...front, ...Array(8 - front.length - back.length).fill('0'), ...back]
  return `${groups
    .slice(0, 4)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}
