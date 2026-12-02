import { Editor as TiptapEditor, type JSONContent as TiptapJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Editor, type Extension, type JSONContent, SCHEMA_VERSION } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { afterEach, describe, expect, it } from 'vitest'
import { classicPreset } from '../src/presets.js'

const BASIC_HTML =
  '<h2>Başlık</h2><p><strong>a</strong> <em>b</em> <u>c</u> <s>d</s> <code>e</code> <a href="https://example.com" target="_blank">f</a><br>g</p><ul><li><p>x</p><ul><li><p>y</p></li></ul></li></ul><ol start="3"><li><p>z</p></li></ol><blockquote><p>q</p></blockquote><hr>'
const CODE_HTML = '<pre><code class="language-js">let a</code></pre>'
const TIPTAP_ONLY_LINK_ATTRS = ['rel', 'class']

const minimal: readonly Extension[] = [...basicExtensions, ...listExtensions]
const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function tiptapJson(content: TiptapJSON | string): TiptapJSON {
  const tiptap = new TiptapEditor({ extensions: [StarterKit], content })
  cleanups.push(() => tiptap.destroy())
  return tiptap.getJSON()
}

async function viveJson(
  extensions: readonly Extension[],
  content: TiptapJSON,
): Promise<JSONContent> {
  const editor = await Editor.create(document.createElement('div'), {
    extensions,
    content: content as JSONContent,
  })
  cleanups.push(() => editor.destroy())
  return editor.getJSON()
}

function comparable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(comparable)
  if (typeof node !== 'object' || node === null) return node
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (key === 'schemaVersion') continue
    if (key === 'attrs' && typeof value === 'object' && value !== null) {
      const kept = Object.entries(value).filter(
        ([name, attr]) =>
          attr !== null &&
          !((node as { type?: string }).type === 'link' && TIPTAP_ONLY_LINK_ATTRS.includes(name)),
      )
      if (kept.length > 0) result.attrs = Object.fromEntries(kept)
      continue
    }
    result[key] = comparable(value)
  }
  return result
}

describe('TipTap JSON compatibility', () => {
  it('loads TipTap StarterKit JSON with only core, basic and lists, same content', async () => {
    const source = tiptapJson(BASIC_HTML)

    const loaded = await viveJson(minimal, source)

    expect(comparable(loaded)).toEqual(comparable(source))
  })

  it('loads TipTap StarterKit JSON with code blocks into the classic preset, same content', async () => {
    const source = tiptapJson(BASIC_HTML + CODE_HTML)

    const loaded = await viveJson(classicPreset('tr'), source)

    expect(comparable(loaded)).toEqual(comparable(source))
  })

  it('gives JSON that TipTap loads back to the same TipTap JSON', async () => {
    const source = tiptapJson(BASIC_HTML + CODE_HTML)
    const ours = await viveJson(classicPreset('tr'), source)

    const back = tiptapJson(ours as TiptapJSON)

    expect(back).toEqual(source)
  })

  it('keeps the documented differences: schemaVersion, null extra attributes, no rel or class', async () => {
    const source = tiptapJson(
      '<ul><li><p><a href="https://example.com" target="_blank">a</a></p></li></ul>',
    )

    const loaded = await viveJson(minimal, source)

    const list = loaded.content?.[0]
    const link = list?.content?.[0]?.content?.[0]?.content?.[0]?.marks?.[0]
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION)
    expect(list?.attrs).toEqual({ bulletStyle: null })
    expect(link?.attrs).toEqual({ href: 'https://example.com', title: null, target: '_blank' })
  })

  it('refuses a TipTap node the chosen extensions do not know', async () => {
    const source = tiptapJson(CODE_HTML)

    const loading = viveJson(minimal, source)

    await expect(loading).rejects.toMatchObject({ code: 'INVALID_CONTENT' })
  })
})
