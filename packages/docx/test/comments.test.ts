import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineExtension, Editor, type Extension } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { type ExportThread, exportDocx, importDocx } from '../src/index.js'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'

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
    extensions: [...basicExtensions, CommentMark],
    content,
  })
  editors.push(editor)
  return editor
}

async function partsOf(file: Blob): Promise<Record<string, string>> {
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()))
  return Object.fromEntries(
    Object.entries(parts).map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]),
  )
}

const comment = (body: string, name = 'Ada', created = '2026-11-23T10:00:00.000Z') => ({
  id: `c-${body.length}`,
  author: { id: 'u1', name },
  body,
  created,
})

const THREADS: ExportThread[] = [
  {
    id: 'a',
    resolved: true,
    comments: [comment('Kontrol et\nikinci satır'), comment('Tamam', 'Bora')],
  },
  { id: 'detached', comments: [comment('Metinde yok')] },
]

function wordFile(body: string, comments: string, extended = ''): Blob {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    '_rels/.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`,
    ),
    'word/comments.xml': strToU8(
      `<w:comments xmlns:w="${W}" xmlns:w14="${W14}">${comments}</w:comments>`,
    ),
  }
  if (extended) {
    files['word/commentsExtended.xml'] = strToU8(
      `<w15:commentsEx xmlns:w15="${W15}">${extended}</w15:commentsEx>`,
    )
  }
  return new Blob([zipSync(files) as BlobPart])
}

const run = (text: string): string => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`

const wordComment = (id: string, author: string, date: string, body: string, paraId: string) =>
  `<w:comment w:id="${id}" w:author="${author}" w:date="${date}"><w:p w14:paraId="${paraId}"><w:r><w:annotationRef/></w:r>${run(body)}</w:p></w:comment>`

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

describe('Word comments', () => {
  it('export anchored threads with replies and the resolved state', async () => {
    const editor = await editorWith(
      '<p>önce <span data-vive-comment="a">bir</span></p><p><span data-vive-comment="a">iki</span> sonra</p>',
    )

    const parts = await partsOf(await exportDocx(editor, { threads: THREADS }))

    const document = parts['word/document.xml'] ?? ''
    expect(document).toContain(
      '<w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/><w:r><w:t xml:space="preserve">bir</w:t></w:r></w:p>',
    )
    expect(document).toContain(
      '<w:t xml:space="preserve">iki</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>',
    )
    const comments = parts['word/comments.xml'] ?? ''
    expect(comments).toContain(
      'w:id="0" w:author="Ada" w:date="2026-11-23T10:00:00Z" w:initials="A"',
    )
    expect(comments).toContain('ikinci satır')
    expect(comments).toContain('w:id="1" w:author="Bora"')
    expect(comments).not.toContain('Metinde yok')
    expect(parts['word/commentsExtended.xml']).toContain(
      '<w15:commentEx w15:paraId="00000001" w15:done="1"/><w15:commentEx w15:paraId="00000002" w15:paraIdParent="00000001" w15:done="1"/>',
    )
    expect(parts['[Content_Types].xml']).toContain('/word/comments.xml')
    expect(parts['word/_rels/document.xml.rels']).toContain('Target="comments.xml"')
  })

  it('leave comment parts out when no anchor has a thread', async () => {
    const editor = await editorWith('<p><span data-vive-comment="lost">metin</span></p>')

    const parts = await partsOf(await exportDocx(editor, { threads: THREADS }))

    expect(parts['word/comments.xml']).toBeUndefined()
    expect(parts['word/document.xml']).not.toContain('commentRange')
    expect(parts['[Content_Types].xml']).not.toContain('comments')
  })

  it('import Word comments as anchors and threads with replies', async () => {
    const file = wordFile(
      `<w:p>${run('önce ')}<w:commentRangeStart w:id="5"/><w:commentRangeStart w:id="6"/>${run('not')}<w:commentRangeEnd w:id="5"/><w:commentRangeEnd w:id="6"/>${run(' sonra')}</w:p>`,
      wordComment('5', 'Ada Yılmaz', '2026-11-23T10:00:00Z', 'Bak', '0000000A') +
        wordComment('6', 'Bora', '2026-02-30T10:00:00Z', 'Baktım', '0000000B'),
      '<w15:commentEx w15:paraId="0000000A" w15:done="1"/><w15:commentEx w15:paraId="0000000B" w15:paraIdParent="0000000A"/>',
    )

    const result = await importDocx(file)

    const id = result.threads[0]?.id ?? ''
    expect(id).toMatch(/^word-[a-z0-9]{6}-5$/)
    expect(result.html).toBe(`<p>önce <span data-vive-comment="${id}">not</span> sonra</p>`)
    expect(result.threads).toHaveLength(1)
    expect(result.threads[0]?.resolved).toBe(true)
    expect(result.threads[0]?.comments.map((item) => [item.author.name, item.body])).toEqual([
      ['Ada Yılmaz', 'Bak'],
      ['Bora', 'Baktım'],
    ])
    expect(result.threads[0]?.comments[0]?.created).toBe('2026-11-23T10:00:00.000Z')
    expect(Number.isNaN(Date.parse(result.threads[0]?.comments[1]?.created ?? ''))).toBe(false)
  })

  it('skip comments when asked and ignore broken comment ids', async () => {
    const body = `<w:p><w:commentRangeStart w:id="x1"/>${run('a')}<w:commentRangeEnd w:id="x1"/><w:commentRangeStart w:id="1"/>${run('b')}<w:commentRangeEnd w:id="1"/></w:p>`
    const comments =
      wordComment('x1', 'Ada', '2026-11-23T10:00:00Z', 'kötü', '00000001') +
      wordComment('1', 'Ada', '2026-11-23T10:00:00Z', '   ', '00000002')

    const skipped = await importDocx(wordFile(body, comments), { comments: false })
    const broken = await importDocx(wordFile(body, comments))

    expect(skipped).toMatchObject({ html: '<p>ab</p>', threads: [] })
    expect(broken).toMatchObject({ html: '<p>ab</p>', threads: [] })
  })

  it('read the comments of a file saved by Microsoft Word', async () => {
    const bytes = readFileSync(
      resolve(process.cwd(), '../../tests/fixtures/docx/word-comments.docx'),
    )

    const result = await importDocx(new Blob([bytes]))

    const [first, second] = result.threads
    expect(result.html).toBe(
      `<p>Önce <span data-vive-comment="${first?.id}">birinci yorum &amp; &lt;özel&gt;</span> metin.</p><p><span data-vive-comment="${second?.id}">iki paragrafa</span></p><p><span data-vive-comment="${second?.id}">yayılan</span> yorum.</p>`,
    )
    expect(result.threads.map((thread) => thread.resolved)).toEqual([false, true])
    expect(first?.comments.map((item) => [item.author.name, item.body])).toEqual([
      ['Ada Yılmaz', 'Kontrol et <b>&</b>\nikinci satır'],
      ['Bora', 'Tamam'],
    ])
    expect(second?.comments.map((item) => item.body)).toEqual(['Çözüldü'])
    expect(result.warnings).toEqual([])
  })

  it('cap how many Word comments can be open at once', async () => {
    const ids = Array.from({ length: 40 }, (_, index) => String(index))
    const file = wordFile(
      `<w:p>${ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join('')}${run('a').repeat(50)}</w:p>`,
      ids
        .map((id) =>
          wordComment(id, 'Ada', '2026-11-23T10:00:00Z', `Not ${id}`, `0000${id.padStart(4, '0')}`),
        )
        .join(''),
    )

    const result = await importDocx(file)

    expect(result.threads).toHaveLength(16)
    expect(result.html.match(/<span/g)).toHaveLength(16 * 50)
    expect(result.warnings).toContainEqual({ code: 'NESTING_FLATTENED', count: 24 })
  })

  it('survive a round trip through Word', async () => {
    const editor = await editorWith('<p>önce <span data-vive-comment="a">bir</span> sonra</p>')
    const file = await exportDocx(editor, { threads: THREADS })

    const result = await importDocx(file)

    const id = result.threads[0]?.id ?? ''
    expect(result.html).toBe(`<p>önce <span data-vive-comment="${id}">bir</span> sonra</p>`)
    expect(result.threads[0]).toMatchObject({ resolved: true })
    expect(result.threads[0]?.comments.map((item) => item.body)).toEqual([
      'Kontrol et\nikinci satır',
      'Tamam',
    ])
  })
})
