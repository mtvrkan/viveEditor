import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import { createThreadStore, type Thread } from '@viveeditor/ext-comments/threads'
import { listExtensions } from '@viveeditor/ext-list'
import { TrackChanges } from '@viveeditor/ext-track-changes'
import { createUI } from '@viveeditor/ui'
import { commentsPanel } from '@viveeditor/ui/review'
import '@viveeditor/core/style.css'
import '@viveeditor/ext-comments/style.css'
import '@viveeditor/ext-track-changes/style.css'
import '@viveeditor/ui/style.css'
import './ui-page.css'

const host = document.querySelector<HTMLElement>('#article')
const output = document.querySelector<HTMLElement>('[data-testid="threads"]')

if (!host || !output) {
  throw new Error('Playground markup is incomplete.')
}

const params = new URLSearchParams(window.location.search)
const hour = 3_600_000
const ago = (hours: number): string => new Date(Date.now() - hours * hour).toISOString()

const change = (id: string, author: { id: string; name: string }, time: string): string =>
  `data-vive-change="${id}" data-author="${author.id}" data-name="${author.name}" data-time="${time}"`
const burak = { id: 'u_burak', name: 'Burak Demir' }
const cem = { id: 'u_cem', name: 'Cem Kaya' }

const content = `
<h2>Kentin yeni kütüphanesi</h2>
<p>Belediye, <span data-vive-comment="thread_budget">eski un fabrikasını</span> halk kütüphanesine dönüştürmek için çalışmalara başladı.</p>
<p>Proje kapsamında <span data-vive-comment="thread_hours">çalışma salonları gece yarısına kadar</span> açık kalacak ve çocuk bölümü ayrı bir katta yer alacak.</p>
<p>Açılışın <del ${change('change_when', burak, ago(4))}>gelecek yılın ilk aylarında</del><ins ${change('change_when', burak, ago(4))}>önümüzdeki bahar</ins> yapılması bekleniyor. Metni seçip yorum ekleyebilirsiniz.</p>
<p>Kütüphanede <ins ${change('change_cafe', cem, ago(2))}>bir kafe ve </ins>açık hava okuma bahçesi de olacak<del ${change('change_note', cem, ago(30))}>, ancak bütçe henüz netleşmedi</del>.</p>
`

const initial: readonly Thread[] = [
  {
    id: 'thread_budget',
    resolved: false,
    comments: [
      {
        id: 'comment_budget_1',
        author: { id: 'u_burak', name: 'Burak Demir' },
        body: 'Binanın yapım yılını da ekleyelim.\nArşivde 1932 yazıyor.',
        created: ago(26),
      },
      {
        id: 'comment_budget_2',
        author: { id: 'u_ayse', name: 'Ayşe Yılmaz' },
        body: 'Belediyeden teyit alıyorum.',
        created: ago(3),
      },
    ],
  },
  {
    id: 'thread_hours',
    resolved: false,
    comments: [
      {
        id: 'comment_hours_1',
        author: { id: 'u_ayse', name: 'Ayşe Yılmaz' },
        body: 'Hafta sonu saatleri farklı mı?',
        created: ago(1),
      },
    ],
  },
  {
    id: 'thread_title',
    resolved: true,
    comments: [
      {
        id: 'comment_title_1',
        author: { id: 'u_cem', name: 'Cem Kaya' },
        body: 'Başlık kısaltıldı.',
        created: ago(48),
      },
    ],
  },
  {
    id: 'thread_removed',
    resolved: false,
    comments: [
      {
        id: 'comment_removed_1',
        author: { id: 'u_burak', name: 'Burak Demir' },
        body: 'Bu paragraf çıkarıldı mı?',
        created: ago(5),
      },
    ],
  },
]

const threads = createThreadStore(params.has('empty') ? [] : initial)
const viewer = params.has('viewer') ? null : { id: 'u_ayse', name: 'Ayşe Yılmaz' }

const editor = await Editor.create(host, {
  extensions: [
    ...basicExtensions,
    ...listExtensions,
    Comments,
    TrackChanges.configure({
      user: viewer,
      suggesting: params.has('suggest'),
      locked: params.has('locked'),
    }),
  ],
  label: 'Makale metni',
  editable: !params.has('readonly'),
  content: params.has('empty') ? '<p>Yorum için bir metin seçin.</p>' : content,
})

const ui = createUI(editor, {
  locale: 'tr',
  theme: params.get('theme') === 'dark' ? 'dark' : 'light',
  plugins: [commentsPanel({ threads, user: viewer, open: params.has('open') })],
})

const render = (): void => {
  output.textContent = JSON.stringify(threads.toJSON(), null, 2)
}
threads.subscribe(render)
render()

Object.assign(window, { viveEditor: editor, viveThreads: threads, viveUi: ui })
