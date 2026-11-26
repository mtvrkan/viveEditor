import { Editor } from '@viveeditor/core'
import { exportDocx } from '@viveeditor/docx'
import { createThreadStore, type Thread } from '@viveeditor/ext-comments/threads'
import { toMarkdown } from '@viveeditor/markdown'
import { createUI } from '@viveeditor/ui'
import { commentsPanel } from '@viveeditor/ui/review'
import { classicPreset } from 'viveeditor'
import 'viveeditor/style.css'
import './ui-page.css'

interface PerfWindow {
  perfContent?: string
  perfThreads?: Thread[]
}

const host = document.querySelector<HTMLElement>('#article')
if (!host) throw new Error('Playground markup is incomplete.')

const nextPaint = (): Promise<number> =>
  new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(() => resolve(performance.now()), 0)),
  )

const timed = async (task: () => unknown): Promise<number> => {
  const started = performance.now()
  await task()
  return (await nextPaint()) - started
}

const content = (window as PerfWindow).perfContent ?? ''
const reviewThreads = (window as PerfWindow).perfThreads
const reviewer = { id: 'u_ayse', name: 'Ayşe Yılmaz' }
const started = performance.now()
const editor = await Editor.create(host, {
  extensions: classicPreset('tr', reviewThreads ? { suggestions: { user: reviewer } } : {}),
  label: 'Makale metni',
  content,
})
const ui = createUI(editor, {
  locale: 'tr',
  plugins: reviewThreads
    ? [commentsPanel({ threads: createThreadStore(reviewThreads), user: reviewer })]
    : [],
})
const loadMs = (await nextPaint()) - started

const toolbarButton = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name,
  )

const paste = (html: string): Promise<number> =>
  timed(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', html)
    transfer.setData('text/plain', 'yedek')
    editor.dom.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    )
  })

const documentSize = (): number => {
  editor.commands.selectAll()
  return editor.getSelection().to
}

const refreshTimes = (samples: number): number[] => {
  const size = documentSize()
  return Array.from({ length: samples }, (_, index) => {
    editor.commands.setTextSelection(Math.max(1, Math.floor((size * index) / samples)))
    const begin = performance.now()
    ui.refresh()
    return performance.now() - begin
  })
}

Object.assign(window, {
  viveEditor: editor,
  perf: {
    loadMs,
    documentSize,
    paste,
    refreshTimes,
    changeCount: () => editor.query.changes().length,
    openPanelMs: () => timed(() => toolbarButton('Yorumlar')?.click()),
    acceptAllMs: () => timed(() => editor.commands.acceptAllChanges()),
    markdownMs: () => timed(() => toMarkdown(editor)),
    docxMs: () => timed(() => exportDocx(editor)),
  },
})
document.body.dataset.ready = 'true'
