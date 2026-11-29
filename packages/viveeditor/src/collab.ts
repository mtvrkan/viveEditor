import type { CollabProvider } from '@viveeditor/collab'
import type { SharedThreads } from '@viveeditor/collab/threads'
import type { Editor, Extension } from '@viveeditor/core'
import type { UiPlugin } from '@viveeditor/ui'
import type { CollabKit } from './addons.js'

export interface TextareaCollab {
  readonly provider: CollabProvider
  readonly extension: Extension
  readonly presence: UiPlugin
  sharedThreads(): SharedThreads
  follow(editor: Editor): void
  destroy(): void
}

export type CollabSetup = TextareaCollab | 'failed' | null

interface Grant {
  url: string
  token: string
}

const TOKEN = /^[A-Za-z0-9._~+/=-]{1,4096}$/
const DENIED = new Set([401, 403])

class TokenError extends Error {
  readonly denied: boolean

  constructor(message: string, denied = false) {
    super(message)
    this.name = 'TokenError'
    this.denied = denied
  }
}

function serverAddress(value: unknown): string {
  if (typeof value !== 'string') throw new TokenError('The token answer has no server address')
  const address = new URL(value)
  if (address.protocol !== 'wss:' && address.protocol !== 'ws:') {
    throw new TokenError('The server address must use wss://')
  }
  if (address.username || address.password) {
    throw new TokenError('The server address must not carry credentials')
  }
  return address.href
}

function readGrant(value: unknown): Grant {
  if (typeof value !== 'object' || value === null) {
    throw new TokenError('The token answer is not a JSON object')
  }
  const token: unknown = Reflect.get(value, 'token')
  if (typeof token !== 'string' || !TOKEN.test(token)) {
    throw new TokenError('The token answer has no valid token')
  }
  return { url: serverAddress(Reflect.get(value, 'url')), token }
}

function tokenSource(page: Document, address: string, document: string): () => Promise<Grant> {
  const target = new URL(address, page.baseURI)
  if (target.origin !== new URL(page.baseURI).origin) {
    throw new TypeError('data-collab-token-url must be on the same origin as the page')
  }
  return async () => {
    const response = await fetch(target.href, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ document }),
    })
    if (response.type !== 'basic') throw new TokenError('The token answer is not same-origin')
    if (!response.ok) {
      throw new TokenError(
        `The token request failed with ${response.status}`,
        DENIED.has(response.status),
      )
    }
    const type = response.headers.get('Content-Type') ?? ''
    if (!/^application\/json(\s*;|$)/i.test(type)) {
      throw new TokenError('The token answer is not JSON')
    }
    return readGrant(await response.json())
  }
}

function sameServer(first: string) {
  return (grant: Grant): string => {
    if (grant.url !== first) throw new TokenError('The token answer changed the server address')
    return grant.token
  }
}

export async function prepareCollab(
  textarea: HTMLTextAreaElement,
  load: (() => Promise<CollabKit>) | undefined,
): Promise<CollabSetup> {
  const { collabDocument, collabTokenUrl } = textarea.dataset
  if (collabDocument === undefined && collabTokenUrl === undefined) return null
  if (!collabDocument || !collabTokenUrl) {
    console.error(
      '[viveEditor] Collaboration needs data-collab-document and data-collab-token-url; the editor stays read-only.',
    )
    return 'failed'
  }
  if (!load) {
    console.error('[viveEditor] Collaboration needs the CDN script; the editor stays read-only.')
    return 'failed'
  }
  let provider: CollabProvider | null = null
  try {
    const ask = tokenSource(textarea.ownerDocument, collabTokenUrl, collabDocument)
    const [kit, first] = await Promise.all([load(), ask()])
    const check = sameServer(first.url)
    let pending: string | null = first.token
    const created = kit.createCollabProvider({
      url: first.url,
      document: collabDocument,
      getToken: async () => {
        const token = pending
        pending = null
        return token ?? check(await ask())
      },
    })
    provider = created
    let shared: SharedThreads | null = null
    let stopFollowing: (() => void) | null = null
    return {
      provider: created,
      extension: kit.collaboration(created),
      presence: kit.collabPresence({ provider: created }),
      sharedThreads: () => {
        shared ??= kit.createSharedThreads(created)
        return shared
      },
      follow: (editor) => {
        stopFollowing = kit.followCollabUser(editor, created)
      },
      destroy: () => {
        stopFollowing?.()
        shared?.destroy()
        created.destroy()
      },
    }
  } catch (error) {
    provider?.destroy()
    console.error('[viveEditor] Collaboration could not start; the editor stays read-only.', error)
    return 'failed'
  }
}
