import { Footnote } from '@viveeditor/ext-footnote'
import { MathExtension } from '@viveeditor/ext-math'
import { Mention } from '@viveeditor/ext-mention'
import { afterEach, describe, expect, it } from 'vitest'
import { classicPreset, Editor, type JSONContent } from '../src/index.js'

type Schema = Editor['schema']
type NodeType = Schema['nodes'][string]
type MarkType = Schema['marks'][string]
interface AttributeSpec {
  validate?: unknown
  clean?: (value: unknown) => unknown
}

const HOSTILE: readonly unknown[] = [
  'javascript:alert(1)',
  ' JaVaScRiPt:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  '"><img src=x onerror=alert(1)>',
  'red;background:url(//evil.test)',
  'expression(alert(1))',
  '__proto__',
  'constructor',
  '../../etc/passwd',
  '‮evil',
  'x'.repeat(5000),
  -1,
  0,
  1e9,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  true,
  {},
  [],
  { toString: () => 'javascript:alert(1)' },
  '\n\n<img src=x onerror=alert(1)>',
  'https://a.example/x\n\n<img src=x onerror=alert(1)>',
  'Arial, x; background:url(//evil.test)',
]

const UNCLEAN: readonly unknown[] = [
  ...HOSTILE,
  ' https://a.example/x ',
  'http://a.example/x.png',
  'https://a.example/a\\b',
  ' CENTER ',
  '#FFFFFF',
  '#ffffff',
  'RED',
  '00012',
  '12',
  ' 12 ',
  -5,
  1.5,
  1e300,
  101,
  [1e9],
  Array.from({ length: 200 }, () => 10),
  'Arial',
  'arial, helvetica, sans-serif',
  '16PT',
  'Python',
  '@ali\u202e',
  'a'.repeat(150),
  'line\nbreak',
]

const FORBIDDEN = /javascript:|vbscript:|onerror|evil\.test|expression\(|<script|text\/html|‮/i

let editors: Editor[] = []

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors = []
  document.body.innerHTML = ''
})

async function mount(content?: JSONContent): Promise<Editor> {
  const host = document.createElement('div')
  document.body.append(host)
  const editor = await Editor.create(host, {
    extensions: [...classicPreset('tr'), Mention, MathExtension, Footnote],
    ...(content ? { content } : {}),
  })
  editors.push(editor)
  return editor
}

function attributesOf(type: NodeType | MarkType): [string, AttributeSpec][] {
  return Object.entries((type.spec.attrs ?? {}) as Record<string, AttributeSpec>)
}

function refuses(validate: unknown, value: unknown): boolean {
  if (typeof validate === 'string') {
    return !validate.split('|').includes(value === null ? 'null' : typeof value)
  }
  if (typeof validate !== 'function') return false
  try {
    validate(value)
    return false
  } catch {
    return true
  }
}

describe('schema attributes', () => {
  it('give every attribute of the full preset a validator', async () => {
    const editor = await mount()
    const types = [
      ...Object.values(editor.schema.nodes),
      ...Object.values(editor.schema.marks),
    ] as (NodeType | MarkType)[]

    const missing = types.flatMap((type) =>
      attributesOf(type)
        .filter(([, spec]) => spec.validate === undefined)
        .map(([name]) => `${type.name}.${name}`),
    )

    expect(missing).toEqual([])
  })

  it('refuse hostile values that the HTML output would drop', async () => {
    const editor = await mount()
    const types = [
      ...Object.values(editor.schema.nodes),
      ...Object.values(editor.schema.marks),
    ] as (NodeType | MarkType)[]
    const leaks: string[] = []

    for (const type of types) {
      for (const [name, spec] of attributesOf(type)) {
        for (const value of HOSTILE) {
          if (refuses(spec.validate, value)) continue
          if (isLeak(name, value)) leaks.push(`${type.name}.${name}=${String(value).slice(0, 40)}`)
        }
      }
    }

    expect(leaks).toEqual([])
  })

  it('accept only values that their cleaner leaves unchanged', async () => {
    const editor = await mount()
    const types = [
      ...Object.values(editor.schema.nodes),
      ...Object.values(editor.schema.marks),
    ] as (NodeType | MarkType)[]
    const loose: string[] = []
    const unstable: string[] = []

    for (const type of types) {
      for (const [name, spec] of attributesOf(type)) {
        const { clean } = spec
        if (typeof clean !== 'function') continue
        for (const value of UNCLEAN) {
          const label = `${type.name}.${name}=${JSON.stringify(value)?.slice(0, 40)}`
          if (!refuses(spec.validate, value) && !Object.is(clean(value), value)) loose.push(label)
          const cleaned = clean(value)
          if (cleaned === null || cleaned === undefined) continue
          if (refuses(spec.validate, cleaned) || !Object.is(clean(cleaned), cleaned)) {
            unstable.push(label)
          }
        }
      }
    }

    expect(loose).toEqual([])
    expect(unstable).toEqual([])
  })

  it('repair cleanable JSON values when content loads', async () => {
    const editor = await mount({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'a',
              marks: [{ type: 'link', attrs: { href: ' https://a.example/x\n' } }],
            },
            {
              type: 'text',
              text: 'b',
              marks: [
                { type: 'fontFamily', attrs: { family: 'Arial, x; background:url(//evil.test)' } },
              ],
            },
          ],
        },
        { type: 'image', attrs: { src: 'http://a.example/x.png', width: '12' } },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  attrs: { colspan: 1e9, rowspan: 1e9, colwidth: [1e9] },
                  content: [{ type: 'paragraph' }],
                },
              ],
            },
          ],
        },
      ],
    })

    const json = JSON.stringify(editor.getJSON())

    expect(json).not.toMatch(FORBIDDEN)
    expect(json).toContain('"href":"https://a.example/x"')
    expect(json).toContain('"src":"https://a.example/x.png"')
    expect(json).toContain('"width":12')
    expect(json).toContain('"colspan":1,"rowspan":1,"colwidth":null')
  })

  it('never let a hostile JSON value reach the HTML output', async () => {
    const hostile = 'javascript:alert(1)'
    const content: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { textAlign: 'red;background:url(//evil.test)' },
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href: hostile } }] },
            {
              type: 'text',
              text: 'b',
              marks: [{ type: 'textColor', attrs: { color: 'red;background:url(//evil.test)' } }],
            },
          ],
        },
        { type: 'image', attrs: { src: hostile, href: hostile, alt: 'x' } },
        { type: 'embed', attrs: { provider: 'youtube', id: '"><img src=x onerror=alert(1)>' } },
      ],
    }
    const editor = await mount(content)

    const html = editor.getHTML()

    expect(html).not.toMatch(FORBIDDEN)
    expect(editor.getText()).toContain('ab')
  })

  it('refuse a transaction that writes a hostile attribute', async () => {
    const editor = await mount({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
    })
    const view = (editor as unknown as { view: { state: { tr: TransactionLike } } }).view

    const attempt = () => view.state.tr.setNodeAttribute(0, 'textAlign', 'javascript:alert(1)')

    expect(attempt).toThrow(RangeError)
    expect(editor.getHTML()).toBe('<p>a</p>')
  })
})

interface TransactionLike {
  setNodeAttribute(pos: number, name: string, value: unknown): unknown
}

const TEXT_ATTRIBUTES = new Set(['alt', 'title', 'caption', 'label', 'latex', 'name', 'author'])
const URL_ATTRIBUTES = new Set(['href', 'src'])
const DANGEROUS_SCHEME = /^(?:javascript|vbscript|data:text)/i
const INJECTION = /[;<>"'()\u202E]|url|expression/i

function isLeak(name: string, value: unknown): boolean {
  if (typeof value !== 'string' || TEXT_ATTRIBUTES.has(name)) return false
  if (URL_ATTRIBUTES.has(name)) {
    const visible = [...value].filter((character) => character.charCodeAt(0) > 32).join('')
    return DANGEROUS_SCHEME.test(visible)
  }
  return INJECTION.test(value)
}
