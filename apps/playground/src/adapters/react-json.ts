import { Bold, Heading, Italic, Link } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { ViveEditor, type ViveEditorJsonProps } from '@viveeditor/react'
import { createElement, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { JSONContent } from 'viveeditor'
import { LABEL, pageParts } from './page.js'

const { host, output, sample } = pageParts()
const clear = document.querySelector<HTMLButtonElement>('[data-testid="clear-value"]')
const extensions = [Heading, Bold, Italic, Link, ...listExtensions]

const START: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'İlk metin' }] }],
}

const SAMPLE: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Örnek başlık' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Dışarıdan yüklenen metin.' }] },
  ],
}

function App() {
  const [value, setValue] = useState<JSONContent | null>(START)

  useEffect(() => {
    output.textContent = JSON.stringify(value)
  }, [value])

  useEffect(() => {
    const load = () => setValue(SAMPLE)
    const empty = () => setValue(null)
    sample.addEventListener('click', load)
    clear?.addEventListener('click', empty)
    return () => {
      sample.removeEventListener('click', load)
      clear?.removeEventListener('click', empty)
    }
  }, [])

  return createElement<ViveEditorJsonProps>(ViveEditor, {
    format: 'json',
    value,
    onChange: setValue,
    extensions,
    locale: 'tr',
    label: LABEL,
  })
}

createRoot(host).render(createElement(StrictMode, null, createElement(App)))
