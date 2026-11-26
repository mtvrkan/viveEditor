import { defineExtension, Editor, type Extension } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { strToU8, unzipSync, zipSync } from 'fflate'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { afterEach, describe, expect, it } from 'vitest'
import { exportDocx, importDocx } from '../src/index.js'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TIME = '2026-11-26T10:00:00.000Z'

const changeOf = (element: HTMLElement) => ({
  id: element.getAttribute('data-vive-change'),
  author: element.getAttribute('data-author'),
  name: element.getAttribute('data-name'),
  time: element.getAttribute('data-time'),
})

const changeAttrs = (attrs: Record<string, unknown>) => ({
  'data-vive-change': String(attrs.id),
  'data-author': String(attrs.author),
  'data-name': String(attrs.name),
  'data-time': String(attrs.time),
})

const changeMark = (tag: string) => ({
  attrs: { id: {}, author: {}, name: {}, time: {} },
  inclusive: false,
  group: 'annotation',
  parseDOM: [
    {
      tag: `${tag}[data-vive-change]`,
      priority: 60,
      getAttrs: (node: HTMLElement) => changeOf(node),
    },
  ],
  toDOM: (mark: { attrs: Record<string, unknown> }) => [tag, changeAttrs(mark.attrs), 0] as const,
})

const Suggestions: Extension = defineExtension({
  name: 'suggestions',
  defaultOptions: {},
  marks: () => ({ insertion: changeMark('ins'), deletion: changeMark('del') }),
  attributes: () => [
    {
      types: ['paragraph', 'heading'],
      attributes: {
        change: {
          default: null,
          parse: (element: HTMLElement) => {
            const kind = element.getAttribute('data-vive-break')
            return kind ? { kind, ...changeOf(element) } : null
          },
          render: (value: unknown) =>
            value
              ? {
                  'data-vive-break': String((value as Record<string, unknown>).kind),
                  ...changeAttrs(value as Record<string, unknown>),
                }
              : null,
        },
      },
    },
  ],
})

const CommentMark: Extension = defineExtension({
  name: 'comment-mark',
  defaultOptions: {},
  marks: () => ({
    comment: {
      attrs: { id: {} },
      excludes: '',
      inclusive: false,
      group: 'annotation',
      parseDOM: [
        {
          tag: 'span[data-vive-comment]',
          getAttrs: (node) => ({ id: (node as HTMLElement).getAttribute('data-vive-comment') }),
        },
      ],
      toDOM: (mark) => ['span', { 'data-vive-comment': String(mark.attrs.id) }, 0],
    },
  }),
})

let editors: Editor[] = []

async function editorWith(content: string): Promise<Editor> {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await Editor.create(root, {
    extensions: [...basicExtensions, Suggestions, CommentMark],
    content,
  })
  editors.push(editor)
  return editor
}

async function documentXml(file: Blob): Promise<string> {
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()))
  return new TextDecoder().decode(parts['word/document.xml'])
}

function wordFile(body: string): Blob {
  return new Blob([
    zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
      '_rels/.rels': strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      'word/document.xml': strToU8(
        `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`,
      ),
    }) as BlobPart,
  ])
}

const run = (text: string): string => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const deleted = (text: string): string =>
  `<w:r><w:delText xml:space="preserve">${text}</w:delText></w:r>`
const by = (id: number, author = 'Ada', date = '2026-11-26T10:00:00Z'): string =>
  `w:id="${id}" w:author="${author}" w:date="${date}"`

function changesIn(editor: Editor): string[][] {
  const doc: ProseMirrorNode = editor.schema.nodeFromJSON(editor.getJSON())
  const found: string[][] = []
  doc.descendants((node) => {
    const change = node.attrs.change as Record<string, unknown> | null | undefined
    if (change) found.push([`break-${change.kind}`, '', String(change.name)])
    for (const mark of node.marks) {
      if (mark.type.name === 'insertion' || mark.type.name === 'deletion') {
        found.push([mark.type.name, node.text ?? '', String(mark.attrs.name)])
      }
    }
    return true
  })
  return found
}

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

const change = (id: string, name = 'Ada', time = TIME): string =>
  `data-vive-change="${id}" data-author="u-${name}" data-name="${name}" data-time="${time}"`

describe('Word tracked changes export', () => {
  it('writes insertions as w:ins and deletions as w:del with deleted text', async () => {
    const editor = await editorWith(
      `<p>önce <ins ${change('a')}>yeni</ins> <del ${change('b', 'Bora', '2026-11-26T11:30:00.250Z')}>eski</del></p>`,
    )

    const xml = await documentXml(await exportDocx(editor))

    expect(xml).toContain(
      '<w:ins w:id="10001" w:author="Ada" w:date="2026-11-26T10:00:00Z"><w:r><w:t xml:space="preserve">yeni</w:t></w:r></w:ins>',
    )
    expect(xml).toContain(
      '<w:del w:id="10002" w:author="Bora" w:date="2026-11-26T11:30:00Z"><w:r><w:delText xml:space="preserve">eski</w:delText></w:r></w:del>',
    )
  })

  it('nests a deletion over an insertion and keeps revision ids apart from comment ids', async () => {
    const editor = await editorWith(
      `<p><span data-vive-comment="t"><ins ${change('a')}><del ${change('b', 'Bora')}>iki</del></ins></span></p>`,
    )
    const threads = [
      { id: 't', comments: [{ author: { name: 'Ada' }, body: 'Not', created: TIME }] },
    ]

    const xml = await documentXml(await exportDocx(editor, { threads }))

    expect(xml).toContain('<w:commentRangeStart w:id="0"/>')
    expect(xml).toContain(
      '<w:ins w:id="10002" w:author="Ada" w:date="2026-11-26T10:00:00Z"><w:del w:id="10001" w:author="Bora" w:date="2026-11-26T10:00:00Z"><w:r><w:delText xml:space="preserve">iki</w:delText></w:r></w:del></w:ins>',
    )
  })

  it('marks the paragraph mark of the previous paragraph for a break change', async () => {
    const editor = await editorWith(
      `<h2>Başlık</h2><p data-vive-break="insert" ${change('a')}>bir</p><p data-vive-break="delete" ${change('b', 'Bora')}>iki</p>`,
    )

    const xml = await documentXml(await exportDocx(editor))

    expect(xml).toContain(
      '<w:pPr><w:pStyle w:val="Heading2"/><w:rPr><w:ins w:id="10001" w:author="Ada" w:date="2026-11-26T10:00:00Z"/></w:rPr></w:pPr>',
    )
    expect(xml).toContain(
      '<w:p><w:pPr><w:rPr><w:del w:id="10002" w:author="Bora" w:date="2026-11-26T10:00:00Z"/></w:rPr></w:pPr><w:r><w:t xml:space="preserve">bir</w:t>',
    )
  })

  it('drops a break change that has no previous paragraph', async () => {
    const editor = await editorWith(`<p data-vive-break="insert" ${change('a')}>tek</p>`)

    const xml = await documentXml(await exportDocx(editor))

    expect(xml).not.toContain('<w:ins')
  })
})

describe('Word tracked changes import', () => {
  const body = `<w:p><w:pPr><w:rPr><w:ins ${by(3)}/></w:rPr></w:pPr>${run('önce ')}<w:ins ${by(1, 'Ada\u202E Yılmaz')}>${run('yeni')}</w:ins><w:del ${by(2, 'Bora', '2026-02-30T10:00:00Z')}>${deleted('eski')}</w:del></w:p><w:p>${run('sonra')}</w:p>`

  it('accepts tracked changes by default, as before', async () => {
    const result = await importDocx(wordFile(body))

    expect(result.html).toBe('<p>önce yeni</p><p>sonra</p>')
  })

  it('keeps insertions, deletions and paragraph marks as suggestions', async () => {
    const before = Date.now()

    const result = await importDocx(wordFile(body), { trackedChanges: 'keep' })

    const page = document.createElement('div')
    page.innerHTML = result.html
    const [insertion, deletion, next] = [
      page.querySelector('ins'),
      page.querySelector('del'),
      page.querySelector('[data-vive-break]'),
    ] as HTMLElement[]
    expect(insertion?.textContent).toBe('yeni')
    expect(changeOf(insertion as HTMLElement)).toMatchObject({
      author: 'word:Ada Yılmaz',
      name: 'Ada Yılmaz',
      time: TIME,
    })
    expect(insertion?.getAttribute('data-vive-change')).toMatch(/^word-[a-z0-9]{6}-2$/)
    expect(deletion?.textContent).toBe('eski')
    expect(Date.parse(deletion?.getAttribute('data-time') ?? '')).toBeGreaterThanOrEqual(
      before - 1000,
    )
    expect(next?.textContent).toBe('sonra')
    expect(next?.getAttribute('data-vive-break')).toBe('insert')
  })

  it('reads moved text as a deletion and an insertion only when keeping changes', async () => {
    const moved = `<w:p><w:moveFrom ${by(1)}>${run('git')}</w:moveFrom>${run(' kal ')}<w:moveTo ${by(2)}>${run('gel')}</w:moveTo></w:p>`

    const accepted = await importDocx(wordFile(moved))
    const kept = await importDocx(wordFile(moved), { trackedChanges: 'keep' })

    expect(accepted.html).toBe('<p> kal gel</p>')
    expect(kept.html).toMatch(/^<p><del [^>]+>git<\/del> kal <ins [^>]+>gel<\/ins><\/p>$/)
  })

  it('counts kept changes toward the element limit', async () => {
    const many = `<w:p>${`<w:ins ${by(1)}>${run('a')}</w:ins>`.repeat(50)}</w:p>`
    const limits = { elements: 160 }

    const accepted = await importDocx(wordFile(many), { limits })
    const kept = importDocx(wordFile(many), { limits, trackedChanges: 'keep' })

    expect(accepted.html).toBe(`<p>${'a'.repeat(50)}</p>`)
    await expect(kept).rejects.toMatchObject({ code: 'TOO_COMPLEX' })
  })

  it('round-trips suggestions through Word', async () => {
    const editor = await editorWith(
      `<p>bir <ins ${change('a')}>iki</ins> <del ${change('b', 'Bora')}>üç</del></p><p data-vive-break="delete" ${change('c', 'Can')}>dört</p>`,
    )
    const file = await exportDocx(editor)

    const result = await importDocx(file, { trackedChanges: 'keep' })

    const reopened = await editorWith(result.html)
    expect(changesIn(reopened)).toEqual(changesIn(editor))
    expect(changesIn(reopened)).toEqual([
      ['insertion', 'iki', 'Ada'],
      ['deletion', 'üç', 'Bora'],
      ['break-delete', '', 'Can'],
    ])
  })
})
