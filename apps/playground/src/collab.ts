import {
  Collaboration,
  type CollabProvider,
  createCollabProvider,
  followCollabUser,
} from '@viveeditor/collab'
import { createSharedThreads, type SharedThreads } from '@viveeditor/collab/threads'
import { ViveEditor, type ViveEditorProps } from '@viveeditor/react'
import { collabPresence } from '@viveeditor/ui/collab'
import { commentsPanel } from '@viveeditor/ui/review'
import { createElement, StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { classicPreset, type Editor } from 'viveeditor'
import 'viveeditor/style.css'
import './ui-page.css'

const params = new URLSearchParams(window.location.search)
const requested = params.get('doc') ?? ''
const DOCUMENT = /^[a-z0-9-]{1,64}$/.test(requested) ? requested : 'playground-demo'
const person = params.get('as') ?? 'ada'
const offline = params.has('offline') ? { offline: { userId: person } } : {}
const host = document.querySelector<HTMLElement>('[data-testid="collab-editor"]')
const status = document.querySelector<HTMLElement>('[data-testid="collab-status"]')

if (!host || !status) throw new Error('Playground markup is incomplete.')

interface Grant {
  url: string
  token: string
}

async function askGrant(): Promise<Grant> {
  const response = await fetch(`/collab-token?as=${encodeURIComponent(person)}`, {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ document: DOCUMENT }),
  })
  if (!response.ok) {
    throw Object.assign(new Error(`Token request failed: ${response.status}`), {
      denied: response.status === 401 || response.status === 403,
    })
  }
  return (await response.json()) as Grant
}

interface Session {
  provider: CollabProvider
  threads: SharedThreads
}

function useCollabSession(): Session | null {
  const [session, setSession] = useState<Session | null>(null)
  useEffect(() => {
    let created: Session | null = null
    let cancelled = false
    void askGrant().then(
      (first) => {
        if (cancelled) return
        let pending: string | null = first.token
        const provider = createCollabProvider({
          url: first.url,
          document: DOCUMENT,
          ...offline,
          getToken: async () => {
            const token = pending
            pending = null
            return token ?? (await askGrant()).token
          },
        })
        created = { provider, threads: createSharedThreads(provider) }
        Object.assign(window, { viveCollab: provider, viveThreads: created.threads })
        setSession(created)
      },
      (error: unknown) => {
        if (status) status.textContent = String(error)
      },
    )
    return () => {
      cancelled = true
      created?.threads.destroy()
      created?.provider.destroy()
      setSession(null)
    }
  }, [])
  return session
}

function SharedEditor({ provider, threads }: Session) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const options = useMemo<ViveEditorProps>(
    () => ({
      extensions: [...classicPreset('tr'), Collaboration.configure({ provider })],
      ui: {
        plugins: [
          collabPresence({ provider }),
          commentsPanel({ threads, user: () => threads.author }),
        ],
      },
    }),
    [provider, threads],
  )

  useEffect(() => (editor ? followCollabUser(editor, provider) : undefined), [editor, provider])

  useEffect(() => {
    if (editor) Object.assign(window, { viveEditor: editor })
  }, [editor])

  useEffect(
    () =>
      provider.on('status', ({ status: next }) => {
        if (status) status.textContent = `${next} · ${provider.access ?? '—'}`
      }),
    [provider],
  )

  return createElement(ViveEditor, {
    ...options,
    locale: 'tr',
    label: 'Ortak metin',
    onReady: setEditor,
  })
}

function App() {
  const session = useCollabSession()
  return session ? createElement(SharedEditor, session) : null
}

createRoot(host).render(createElement(StrictMode, null, createElement(App)))
