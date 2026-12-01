import {
  cleanContent,
  createSchema,
  type JSONContent,
  SCHEMA_VERSION,
  ViveEditorError,
} from '@viveeditor/core'
import { Bold, Heading, Italic, Link } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { describe, expect, it } from 'vitest'
import { classicPreset } from '../src/presets.js'

function cleanDoc(target: Parameters<typeof cleanContent>[0], input: unknown): JSONContent {
  const clean = cleanContent(target, input)
  if (clean === null) throw new Error('Expected a document')
  return clean
}

const schema = createSchema([Heading, Bold, Italic, Link, ...listExtensions])

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const text = (value: string, marks?: unknown[]) =>
  marks === undefined ? { type: 'text', text: value } : { type: 'text', text: value, marks }
const doc = (...content: unknown[]) => ({ type: 'doc', content })

function codeOf(run: () => unknown): string | null {
  try {
    run()
    return null
  } catch (error) {
    return error instanceof ViveEditorError ? error.code : 'OTHER'
  }
}

describe('cleanContent on a server without a DOM', () => {
  it('runs where document is not defined', () => {
    expect(typeof document).toBe('undefined')
  })

  it('returns the same document with the schema version written by getJSON', () => {
    const input = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Duyuru')] },
      paragraph(
        text('kalın', [{ type: 'bold' }]),
        text(' ve '),
        text('italik', [{ type: 'italic' }]),
      ),
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [paragraph(text('madde'))] }],
      },
    )

    const clean = cleanDoc(schema, input)

    expect(Object.keys(clean).slice(0, 2)).toEqual(['type', 'schemaVersion'])
    expect(clean.schemaVersion).toBe(SCHEMA_VERSION)
    expect(cleanDoc(schema, clean)).toEqual(clean)
    expect(clean.content).toEqual(cleanDoc(schema, { ...input, schemaVersion: 1 }).content)
  })

  it('drops a link whose address is not allowed and keeps its text', () => {
    const input = doc(
      paragraph(
        text('tıkla', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]),
        text(' güvenli', [{ type: 'link', attrs: { href: 'https://example.org' } }]),
      ),
    )

    const clean = cleanDoc(schema, input)
    const [first, second] = (clean.content?.[0]?.content ?? []) as Array<{ marks?: unknown[] }>

    expect(first).toEqual(text('tıkla'))
    expect(second?.marks).toEqual([
      {
        type: 'link',
        attrs: { href: 'https://example.org', title: null, target: null },
      },
    ])
  })

  it('refuses nodes and marks the schema does not have', () => {
    expect(codeOf(() => cleanDoc(schema, doc({ type: 'table', content: [] })))).toBe(
      'INVALID_CONTENT',
    )
    expect(codeOf(() => cleanDoc(schema, doc(paragraph(text('a', [{ type: 'underline' }])))))).toBe(
      'INVALID_CONTENT',
    )
    expect(codeOf(() => cleanDoc(schema, doc({ type: 'script' })))).toBe('INVALID_CONTENT')
  })

  it('refuses content that is not a whole document', () => {
    expect(codeOf(() => cleanDoc(schema, paragraph(text('a'))))).toBe('INVALID_CONTENT')
    expect(codeOf(() => cleanDoc(schema, '<p>a</p>'))).toBe('INVALID_CONTENT')
    expect(codeOf(() => cleanDoc(schema, [doc()]))).toBe('INVALID_CONTENT')
    expect(codeOf(() => cleanDoc(schema, doc(paragraph({ type: 'text', text: '' }))))).toBe(
      'INVALID_CONTENT',
    )
    expect(codeOf(() => cleanDoc(schema, doc()))).toBe('INVALID_CONTENT')
  })

  it('refuses a newer or broken schema version and very deep nesting', () => {
    expect(codeOf(() => cleanDoc(schema, { ...doc(), schemaVersion: SCHEMA_VERSION + 1 }))).toBe(
      'SCHEMA_TOO_NEW',
    )
    expect(codeOf(() => cleanDoc(schema, { ...doc(), schemaVersion: '1' }))).toBe('INVALID_CONTENT')
    let deep: unknown = paragraph(text('a'))
    for (let level = 0; level < 300; level += 1) {
      deep = { type: 'bulletList', content: [{ type: 'listItem', content: [deep] }] }
    }
    expect(codeOf(() => cleanDoc(schema, doc(deep)))).toBe('INVALID_CONTENT')
  })

  it('gives null for null and for a document with nothing in it', () => {
    const empties = [null, doc(paragraph()), doc(paragraph(text('\u0000')))]

    const cleaned = empties.map((input) => cleanContent(schema, input))

    expect(cleaned).toEqual([null, null, null])
  })

  it('removes NUL characters and lone surrogates that databases refuse', () => {
    const input = doc(
      paragraph(text('a\u0000b'), text('\uD800', [{ type: 'bold' }])),
      paragraph(text('\u0000')),
      paragraph(text('😀')),
    )

    const clean = cleanDoc(schema, input)

    expect(clean?.content).toEqual([
      paragraph(text('ab'), text('\uFFFD', [{ type: 'bold' }])),
      { type: 'paragraph' },
      paragraph(text('😀')),
    ])
  })

  it('keeps prototype keys from turning into prototypes', () => {
    const input = JSON.parse(
      '{"type":"doc","__proto__":{"polluted":true},"content":[{"type":"paragraph","content":[{"type":"text","text":"a","__proto__":{"x":1}}]}]}',
    )

    const clean = cleanDoc(schema, input)

    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(clean)).toBe(Object.prototype)
    expect(JSON.stringify(clean)).not.toContain('__proto__')
  })

  it('builds the classic preset schema without a DOM', () => {
    const classic = createSchema(classicPreset('tr'))
    const clean = cleanDoc(classic, doc(paragraph(text('a', [{ type: 'underline' }]))))

    expect(clean.content?.[0]?.content).toEqual([text('a', [{ type: 'underline' }])])
  })
})
