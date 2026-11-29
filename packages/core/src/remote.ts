import type { Transaction } from 'prosemirror-state'

export const REMOTE_META = 'viveRemote'

type RemoteCheck = (transaction: Transaction) => boolean

const checks = new Set<RemoteCheck>()

export function addRemoteCheck(check: RemoteCheck): void {
  checks.add(check)
}

export function isRemote(transaction: Transaction): boolean {
  if (transaction.getMeta(REMOTE_META) === true) return true
  for (const check of checks) {
    if (check(transaction)) return true
  }
  return false
}
