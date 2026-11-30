import { cleanUrl } from '@viveeditor/core'
import { DEFAULT_FONT_FAMILIES, normalizeColor } from '@viveeditor/ext-format'
import {
  DEFAULT_SOURCE_POLICY,
  type ImageSourcePolicy,
  type ImageUploader,
  imageSize,
  normalizeImageSrc,
  sniffImageType,
} from '@viveeditor/ext-image'
import { DocxError, throwIfAborted } from './errors.js'
import { child, children, descendant, is, NS, onOff, parseXml, wAttr } from './xml.js'
import { readZip } from './zip.js'

export interface ImportLimits {
  fileBytes: number
  totalBytes: number
  documentBytes: number
  partBytes: number
  imageBytes: number
  images: number
  imagePixels: number
  elements: number
  cells: number
}

export interface ImportOptions {
  upload?: ImageUploader | null
  allowBase64?: boolean
  imagePolicy?: Partial<ImageSourcePolicy>
  signal?: AbortSignal
  limits?: Partial<ImportLimits>
  fontFamilies?: readonly string[]
  comments?: boolean
  trackedChanges?: 'accept' | 'keep'
}

export type ImportWarningCode =
  | 'HIDDEN_TEXT'
  | 'IMAGE_DROPPED'
  | 'LINK_DROPPED'
  | 'OBJECT_DROPPED'
  | 'NESTING_FLATTENED'

export interface ImportWarning {
  code: ImportWarningCode
  count: number
}

export interface ImportedComment {
  id: string
  author: { id: string; name: string }
  body: string
  created: string
}

export interface ImportedThread {
  id: string
  resolved: boolean
  comments: ImportedComment[]
}

export interface DocxImport {
  html: string
  warnings: ImportWarning[]
  threads: ImportedThread[]
}

export const DEFAULT_IMPORT_LIMITS: Readonly<ImportLimits> = Object.freeze({
  fileBytes: 20 * 1024 * 1024,
  totalBytes: 100 * 1024 * 1024,
  documentBytes: 30 * 1024 * 1024,
  partBytes: 5 * 1024 * 1024,
  imageBytes: 10 * 1024 * 1024,
  images: 200,
  imagePixels: 50_000_000,
  elements: 100_000,
  cells: 10_000,
})

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const REL_OFFICE_DOCUMENT = `${REL}/officeDocument`
const REL_HYPERLINK = `${REL}/hyperlink`
const REL_IMAGE = `${REL}/image`
function cellStyleOf(tcPr: Element | null): string {
  const fill = wAttr(child(tcPr, NS.w, 'shd'), 'fill') ?? ''
  const vertical = wAttr(child(tcPr, NS.w, 'vAlign'), 'val')
  return [
    /^[0-9a-f]{6}$/i.test(fill) && !/^f{6}$/i.test(fill) ? `background-color: #${fill}` : '',
    vertical === 'center' || vertical === 'bottom'
      ? `vertical-align: ${vertical === 'center' ? 'middle' : vertical}`
      : '',
  ]
    .filter(Boolean)
    .join('; ')
}
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const WORD_ID = /^\d{1,9}$/
const WORD_DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z?$/
const MAX_COMMENT_BODY = 5000
const MAX_COMMENT_AUTHOR = 100
const MAX_THREADS = 1000
const MAX_THREAD_COMMENTS = 200
const MAX_OPEN_COMMENTS = 16
const MAX_DEPTH = 64
const MAX_TABLE_DEPTH = 3
const MAX_COLUMNS = 100
const MAX_DIMENSION = 10_000
const MAX_TEXT = 1000
const MAX_LINK = 2048
const EMU_PER_PIXEL = 9525
const MIN_ROW_HEIGHT = 24
const MAX_ROW_HEIGHT = 2000
const isControl = (code: number): boolean =>
  (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f
const isInvisible = (code: number): boolean =>
  code <= 0x20 ||
  (code >= 0x7f && code <= 0xa0) ||
  code === 0xad ||
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x2028 && code <= 0x202e) ||
  (code >= 0x2060 && code <= 0x206f) ||
  code === 0xfeff

function without(value: string, drop: (code: number) => boolean): string {
  let result = ''
  for (const character of value) if (!drop(character.codePointAt(0) ?? 0)) result += character
  return result
}
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])
const HIGHLIGHTS: Record<string, string> = {
  yellow: '#ffff00',
  green: '#00ff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  blue: '#0000ff',
  red: '#ff0000',
  darkBlue: '#000080',
  darkCyan: '#008080',
  darkGreen: '#008000',
  darkMagenta: '#800080',
  darkRed: '#800000',
  darkYellow: '#808000',
  darkGray: '#808080',
  lightGray: '#c0c0c0',
  black: '#000000',
}
const CODE_CHARACTER_STYLES = new Set(['code char', 'html code', 'verbatim char', 'source text'])
const MIN_HALF_POINTS = 12
const MAX_HALF_POINTS = 192
const INDENT_TWIPS = 720
const MAX_INDENT = 8
const ALIGNMENTS: Record<string, string> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
  distribute: 'justify',
}
const STRIPE_FILL = 'F2F2F2'
const LINE_HEIGHTS = new Map([
  ['240', '1'],
  ['276', '1.15'],
  ['360', '1.5'],
  ['480', '2'],
])
const GENERIC_FAMILIES = new Map([
  ['times new roman', 'serif'],
  ['arial', 'sans-serif'],
  ['courier new', 'monospace'],
])
const NUMBER_FORMATS = new Map([
  ['lowerLetter', 'a'],
  ['upperLetter', 'A'],
  ['lowerRoman', 'i'],
  ['upperRoman', 'I'],
])
const BULLET_STYLES = new Map([
  ['\u2022', 'disc'],
  ['◦', 'circle'],
  ['▪', 'square'],
])
const BORDER_EDGES: ReadonlyArray<readonly string[]> = [
  ['top'],
  ['left', 'start'],
  ['bottom'],
  ['right', 'end'],
  ['insideH'],
  ['insideV'],
]

interface Relationship {
  type: string
  target: string
  external: boolean
}

interface ParagraphStyle {
  heading: number | null
  quote: boolean
  code: boolean
  caption: boolean
  listParagraph: boolean
  numId: string | null
  ilvl: number
  size: number | null
  basedOn: string | null
}

interface RunFormat {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  color: string | null
  highlight: string | null
  code: boolean
  hidden: boolean
  script: 'sub' | 'sup' | null
  size: number | null
  font: string | null
}

interface ListLevel {
  ordered: boolean
  start: number
  type: string | null
  bullet: string | null
}

type FontLookup = (font: string | null | undefined) => string | null

interface ImageJob {
  element: HTMLImageElement
  bytes: Uint8Array
}

interface OpenList {
  ilvl: number
  numId: string
  ordered: boolean
  element: HTMLElement
  lastItem: HTMLElement | null
}

function cleanLimits(input: Partial<ImportLimits> | undefined): ImportLimits {
  const limits = { ...DEFAULT_IMPORT_LIMITS }
  for (const key of Object.keys(limits) as (keyof ImportLimits)[]) {
    const value = input?.[key]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) limits[key] = value
  }
  return limits
}

function rowHeightOf(trHeight: Element | null): number | null {
  if (!trHeight || wAttr(trHeight, 'hRule') === 'auto') return null
  const twips = clampInt(wAttr(trHeight, 'val'), 0, 100_000, 0)
  return twips > 0
    ? Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, Math.round(twips / 15)))
    : null
}

function clampInt(value: string | null, min: number, max: number, fallback: number): number {
  const number = Number.parseInt(value ?? '', 10)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

export function cleanText(value: string | null | undefined, max: number = MAX_TEXT): string {
  return without(value ?? '', isControl)
    .trim()
    .slice(0, max)
}

export function cleanLink(target: string): string | null {
  const value = without(target, isInvisible)
  if (value === '' || value.length > MAX_LINK) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (!LINK_PROTOCOLS.has(url.protocol)) return null
  return cleanUrl(url.href)
}

function resolvePart(base: string, target: string): string | null {
  const segments = (target.startsWith('/') ? target.slice(1) : base + target).split('/')
  const resolved: string[] = []
  for (const segment of segments) {
    if (segment === '..') {
      if (resolved.length === 0) return null
      resolved.pop()
    } else if (segment !== '.' && segment !== '') resolved.push(segment)
  }
  return resolved.join('/')
}

function readRelationships(doc: Document | null): Map<string, Relationship> {
  const relationships = new Map<string, Relationship>()
  if (!doc) return relationships
  for (const element of children(doc.documentElement, NS.rel, 'Relationship')) {
    const id = element.getAttribute('Id')
    if (!id || relationships.has(id)) continue
    relationships.set(id, {
      type: element.getAttribute('Type') ?? '',
      target: element.getAttribute('Target') ?? '',
      external: element.getAttribute('TargetMode') === 'External',
    })
  }
  return relationships
}

interface StyleSheet {
  paragraphs: Map<string, ParagraphStyle>
  runs: Map<string, Partial<RunFormat>>
  defaultParagraph: string | null
  defaultSize: number | null
  defaultFont: string | null
}

function readSize(rPr: Element | null): number | null {
  const complex = onOff(child(rPr, NS.w, 'rtl')) || onOff(child(rPr, NS.w, 'cs'))
  const value =
    wAttr(child(rPr, NS.w, 'sz'), 'val') ??
    (complex ? wAttr(child(rPr, NS.w, 'szCs'), 'val') : null)
  return value !== null && /^[0-9]{1,4}$/.test(value) ? Number(value) : null
}

function readStyles(doc: Document | null): StyleSheet {
  const paragraphs = new Map<string, ParagraphStyle>()
  const runs = new Map<string, Partial<RunFormat>>()
  const sheet: StyleSheet = {
    paragraphs,
    runs,
    defaultParagraph: null,
    defaultSize: null,
    defaultFont: null,
  }
  if (!doc) return sheet
  const defaults = descendant(doc.documentElement, [
    [NS.w, 'docDefaults'],
    [NS.w, 'rPrDefault'],
    [NS.w, 'rPr'],
  ])
  sheet.defaultSize = readSize(defaults)
  sheet.defaultFont = wAttr(child(defaults, NS.w, 'rFonts'), 'ascii')
  for (const style of children(doc.documentElement, NS.w, 'style')) {
    const id = wAttr(style, 'styleId')
    if (!id) continue
    const type = wAttr(style, 'type')
    const name = (wAttr(child(style, NS.w, 'name'), 'val') ?? '').toLowerCase()
    if (type === 'character') {
      runs.set(
        id,
        name === 'hyperlink'
          ? {}
          : CODE_CHARACTER_STYLES.has(name)
            ? { code: true }
            : readRunFormat(child(style, NS.w, 'rPr')),
      )
      continue
    }
    if (type !== 'paragraph') continue
    if (
      sheet.defaultParagraph === null &&
      ['1', 'true', 'on'].includes(wAttr(style, 'default') ?? '')
    ) {
      sheet.defaultParagraph = id
    }
    const pPr = child(style, NS.w, 'pPr')
    const numPr = child(pPr, NS.w, 'numPr')
    const outline = wAttr(child(pPr, NS.w, 'outlineLvl'), 'val')
    const headingMatch = /^heading ([1-9])$/.exec(name)
    const heading =
      name === 'title'
        ? 1
        : headingMatch
          ? Math.min(6, Number(headingMatch[1]))
          : outline !== null && /^[0-5]$/.test(outline)
            ? Number(outline) + 1
            : null
    paragraphs.set(id, {
      heading,
      quote: name === 'quote' || name === 'intense quote',
      code: name === 'html preformatted' || name === 'code' || name.includes('source code'),
      caption: name === 'caption',
      listParagraph: name === 'list paragraph',
      numId: wAttr(child(numPr, NS.w, 'numId'), 'val'),
      ilvl: clampInt(wAttr(child(numPr, NS.w, 'ilvl'), 'val'), 0, 8, 0),
      size: readSize(child(style, NS.w, 'rPr')),
      basedOn: wAttr(child(style, NS.w, 'basedOn'), 'val'),
    })
  }
  return sheet
}

function resolveStyle(
  styles: Map<string, ParagraphStyle>,
  id: string | null,
): ParagraphStyle | null {
  let current = id ? styles.get(id) : undefined
  const result: ParagraphStyle | null = current ? { ...current } : null
  for (let step = 0; current?.basedOn && result && step < 10; step++) {
    current = styles.get(current.basedOn)
    if (!current) break
    result.heading ??= current.heading
    result.quote ||= current.quote
    result.code ||= current.code
    result.caption ||= current.caption
    result.listParagraph ||= current.listParagraph
    result.size ??= current.size
    if (result.numId === null) {
      result.numId = current.numId
      result.ilvl = current.ilvl
    }
  }
  return result
}

function readNumbering(doc: Document | null): (numId: string, ilvl: number) => ListLevel {
  const abstracts = new Map<string, Map<number, ListLevel>>()
  const instances = new Map<string, { abstractId: string; starts: Map<number, number> }>()
  if (doc) {
    for (const abstract of children(doc.documentElement, NS.w, 'abstractNum')) {
      const levels = new Map<number, ListLevel>()
      const texts = new Set<string>()
      for (const level of children(abstract, NS.w, 'lvl')) {
        const format = wAttr(child(level, NS.w, 'numFmt'), 'val') ?? 'decimal'
        const text = wAttr(child(level, NS.w, 'lvlText'), 'val') ?? ''
        texts.add(text)
        const ordered = format !== 'bullet' && format !== 'none'
        levels.set(clampInt(wAttr(level, 'ilvl'), 0, 8, 0), {
          ordered,
          start: clampInt(wAttr(child(level, NS.w, 'start'), 'val'), 0, 9999, 1),
          type: ordered ? (NUMBER_FORMATS.get(format) ?? null) : null,
          bullet: ordered ? null : (BULLET_STYLES.get(text) ?? null),
        })
      }
      if (texts.size > 1) for (const level of levels.values()) level.bullet = null
      const id = wAttr(abstract, 'abstractNumId')
      if (id !== null) abstracts.set(id, levels)
    }
    for (const num of children(doc.documentElement, NS.w, 'num')) {
      const id = wAttr(num, 'numId')
      const abstractId = wAttr(child(num, NS.w, 'abstractNumId'), 'val')
      if (id === null || abstractId === null) continue
      const starts = new Map<number, number>()
      for (const override of children(num, NS.w, 'lvlOverride')) {
        const start = wAttr(child(override, NS.w, 'startOverride'), 'val')
        if (start !== null) {
          starts.set(clampInt(wAttr(override, 'ilvl'), 0, 8, 0), clampInt(start, 0, 9999, 1))
        }
      }
      instances.set(id, { abstractId, starts })
    }
  }
  return (numId, ilvl) => {
    const instance = instances.get(numId)
    const level = instance ? abstracts.get(instance.abstractId)?.get(ilvl) : undefined
    return {
      ordered: level?.ordered ?? false,
      start: instance?.starts.get(ilvl) ?? level?.start ?? 1,
      type: level?.type ?? null,
      bullet: level?.bullet ?? null,
    }
  }
}

const firstFamily = (entry: string): string =>
  (entry.split(',')[0] ?? '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .toLowerCase()

function fontLookup(list: readonly string[]): FontLookup {
  const named = new Map<string, string>()
  for (const entry of list) {
    if (typeof entry !== 'string') continue
    const key = firstFamily(entry)
    if (key && !named.has(key)) named.set(key, entry)
  }
  return (font) => {
    const key = (font ?? '').trim().toLowerCase()
    if (!key) return null
    const generic = GENERIC_FAMILIES.get(key)
    return named.get(key) ?? (generic ? named.get(generic) : undefined) ?? null
  }
}

function readBorders(borders: Element | null): { border: string | null; color: string | null } {
  if (!borders) return { border: null, color: null }
  const edges = BORDER_EDGES.map((names) =>
    names.reduce<Element | null>((found, name) => found ?? child(borders, NS.w, name), null),
  )
  const off = (edge: Element | null | undefined): boolean =>
    !!edge && ['nil', 'none'].includes(wAttr(edge, 'val') ?? '')
  const on = (edge: Element | null | undefined): boolean => !!edge && !off(edge)
  const [top, left, bottom, right, insideH, insideV] = edges
  const border = edges.every(off)
    ? 'none'
    : off(left) && off(right) && off(insideV) && on(top) && on(bottom) && on(insideH)
      ? 'rows'
      : null
  const colors = new Set(
    edges.filter(on).map((edge) => (wAttr(edge, 'color') ?? 'auto').toLowerCase()),
  )
  const [only] = colors
  const color =
    colors.size === 1 && only && /^[0-9a-f]{6}$/.test(only) ? normalizeColor(`#${only}`) : null
  return { border, color }
}

function pointsOf(size: number | null | undefined, base: number | null): string | null {
  if (size === null || size === undefined || size === base) return null
  if (size < MIN_HALF_POINTS || size > MAX_HALF_POINTS) return null
  return `${Math.floor(size / 2)}${size % 2 === 1 ? '.5' : ''}pt`
}

function readRunFormat(rPr: Element | null): Partial<RunFormat> {
  if (!rPr) return {}
  const format: Partial<RunFormat> = {}
  const flag = (name: string, key: 'bold' | 'italic' | 'strike'): void => {
    const element = child(rPr, NS.w, name)
    if (element) format[key] = onOff(element)
  }
  flag('b', 'bold')
  flag('i', 'italic')
  flag('strike', 'strike')
  if (child(rPr, NS.w, 'dstrike')) format.strike = onOff(child(rPr, NS.w, 'dstrike'))
  const underline = child(rPr, NS.w, 'u')
  if (underline) format.underline = (wAttr(underline, 'val') ?? 'single') !== 'none'
  const color = wAttr(child(rPr, NS.w, 'color'), 'val')
  if (color && /^[0-9A-Fa-f]{6}$/.test(color)) format.color = normalizeColor(`#${color}`)
  const highlight = wAttr(child(rPr, NS.w, 'highlight'), 'val')
  if (highlight && Object.hasOwn(HIGHLIGHTS, highlight)) {
    format.highlight = HIGHLIGHTS[highlight] ?? null
  }
  if (['vanish', 'specVanish', 'webHidden'].some((name) => child(rPr, NS.w, name))) {
    format.hidden = ['vanish', 'specVanish', 'webHidden'].some((name) =>
      onOff(child(rPr, NS.w, name)),
    )
  }
  const vertical = wAttr(child(rPr, NS.w, 'vertAlign'), 'val')
  if (vertical) {
    format.script = vertical === 'superscript' ? 'sup' : vertical === 'subscript' ? 'sub' : null
  }
  const size = readSize(rPr)
  if (size !== null) format.size = size
  const font = wAttr(child(rPr, NS.w, 'rFonts'), 'ascii')
  if (font) format.font = font
  const fill = wAttr(child(rPr, NS.w, 'shd'), 'fill')
  if (
    !format.highlight &&
    fill &&
    /^[0-9A-Fa-f]{6}$/.test(fill) &&
    fill.toLowerCase() !== 'ffffff'
  ) {
    format.highlight = normalizeColor(`#${fill}`)
  }
  return format
}

interface WordComments {
  readonly comments: Map<string, ImportedComment>
  readonly parentOf: Map<string, string>
  readonly resolved: Set<string>
}

const NO_COMMENTS: WordComments = {
  comments: new Map(),
  parentOf: new Map(),
  resolved: new Set(),
}

function codePointSlice(value: string, max: number): string {
  return [...value].slice(0, max).join('')
}

function wordAuthor(value: string | null): string {
  return (
    codePointSlice(
      cleanText(value)
        .replace(/[\t\n\r]+/g, ' ')
        .replace(/[\u202A-\u202E\u2066-\u2069]/g, ''),
      MAX_COMMENT_AUTHOR,
    ).trim() || 'Word'
  )
}

function randomPrefix(): string {
  return [...crypto.getRandomValues(new Uint8Array(6))]
    .map((byte) => (byte % 36).toString(36))
    .join('')
}

function wordTime(value: string | null, fallback: string): string {
  const match = value ? WORD_DATE.exec(value) : null
  if (!match) return fallback
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as number[]
  const date = new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0, second ?? 0),
  )
  const valid =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 0) - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  return valid ? date.toISOString() : fallback
}

function commentBody(comment: Element): string {
  const lines: string[] = []
  for (const paragraph of children(comment, NS.w, 'p')) {
    let line = ''
    for (const node of paragraph.getElementsByTagNameNS(NS.w, '*')) {
      if (node.localName === 't') line += node.textContent ?? ''
      else if (node.localName === 'tab') line += '\t'
      else if (node.localName === 'br' || node.localName === 'cr') line += '\n'
    }
    lines.push(without(line, isControl).replace(/\r\n?/g, '\n'))
  }
  return codePointSlice(lines.join('\n').replace(/^\n+|\n+$/g, ''), MAX_COMMENT_BODY)
}

function readComments(comments: Document | null, extended: Document | null): WordComments {
  if (!comments) return NO_COMMENTS
  const now = new Date().toISOString()
  const prefix = randomPrefix()
  const result = new Map<string, ImportedComment>()
  const byParagraph = new Map<string, string>()
  for (const comment of children(comments.documentElement, NS.w, 'comment')) {
    if (result.size >= MAX_THREADS * MAX_THREAD_COMMENTS) break
    const id = wAttr(comment, 'id') ?? ''
    if (!WORD_ID.test(id) || result.has(id)) continue
    const body = commentBody(comment)
    if (!body.trim()) continue
    const name = wordAuthor(wAttr(comment, 'author'))
    result.set(id, {
      id: `word-${prefix}-${id}`,
      author: { id: codePointSlice(`word:${name}`, 128), name },
      body,
      created: wordTime(wAttr(comment, 'date'), now),
    })
    const paragraphs = children(comment, NS.w, 'p')
    const last = paragraphs.at(-1)?.getAttributeNS(W14, 'paraId')
    if (last) byParagraph.set(last.toUpperCase(), id)
  }
  const parentOf = new Map<string, string>()
  const resolved = new Set<string>()
  for (const entry of children(extended?.documentElement, W15, 'commentEx')) {
    const id = byParagraph.get((entry.getAttributeNS(W15, 'paraId') ?? '').toUpperCase())
    if (!id) continue
    const parent = byParagraph.get((entry.getAttributeNS(W15, 'paraIdParent') ?? '').toUpperCase())
    if (parent && parent !== id) parentOf.set(id, parent)
    if (onOffValue(entry.getAttributeNS(W15, 'done'))) resolved.add(id)
  }
  return { comments: result, parentOf, resolved }
}

const onOffValue = (value: string | null): boolean => value === '1' || value === 'true'

interface WordChange {
  id: string
  author: string
  name: string
  time: string
}

interface WordBreak extends WordChange {
  kind: 'insert' | 'delete'
}

function revisionKind(node: Element | null): 'insert' | 'delete' | null {
  if (is(node, NS.w, 'ins') || is(node, NS.w, 'moveTo')) return 'insert'
  if (is(node, NS.w, 'del') || is(node, NS.w, 'moveFrom')) return 'delete'
  return null
}

function setChange(element: Element, change: WordChange): void {
  element.setAttribute('data-vive-change', change.id)
  element.setAttribute('data-author', change.author)
  element.setAttribute('data-name', change.name)
  element.setAttribute('data-time', change.time)
}

class Reader {
  readonly doc: Document = document.implementation.createHTMLDocument('')
  readonly images: ImageJob[] = []
  private readonly warnings = new Map<ImportWarningCode, number>()
  private elements = 0
  private cells = 0
  private fieldStack: ('instruction' | 'result')[] = []
  private instructions = 0
  private paragraphSize: number | null = null
  private readonly paragraphStyles: Map<string, ParagraphStyle>
  private readonly runStyles: Map<string, Partial<RunFormat>>
  private readonly openComments = new Set<string>()
  private readonly anchored = new Set<string>()
  private readonly changePrefix = randomPrefix()
  private readonly now = new Date().toISOString()
  private changeCount = 0
  private insertion: WordChange | null = null
  private deletion: WordChange | null = null
  private pendingBreak: WordBreak | null = null

  constructor(
    private readonly limits: ImportLimits,
    private readonly relationships: Map<string, Relationship>,
    private readonly media: Map<string, Uint8Array>,
    private readonly styles: StyleSheet,
    private readonly listLevel: (numId: string, ilvl: number) => ListLevel,
    private readonly fonts: FontLookup,
    private readonly wordComments: WordComments = NO_COMMENTS,
    private readonly keepChanges = false,
  ) {
    this.paragraphStyles = styles.paragraphs
    this.runStyles = styles.runs
  }

  warn(code: ImportWarningCode): void {
    this.warnings.set(code, (this.warnings.get(code) ?? 0) + 1)
  }

  private rootComment(id: string | null): string | null {
    if (!id || !this.wordComments.comments.has(id)) return null
    let root = id
    for (let step = 0; step < MAX_THREAD_COMMENTS; step++) {
      const parent = this.wordComments.parentOf.get(root)
      if (!parent || !this.wordComments.comments.has(parent)) break
      root = parent
    }
    return root
  }

  private commentRange(node: Element): boolean {
    const start = is(node, NS.w, 'commentRangeStart')
    if (!start && !is(node, NS.w, 'commentRangeEnd')) return false
    const id = wAttr(node, 'id')
    const root = this.rootComment(id)
    if (!root || root !== id) return true
    if (!start) this.openComments.delete(root)
    else if (this.openComments.size < MAX_OPEN_COMMENTS) this.openComments.add(root)
    else this.warn('NESTING_FLATTENED')
    return true
  }

  threads(): ImportedThread[] {
    const { comments, resolved } = this.wordComments
    const threads = new Map<string, ImportedThread>()
    for (const root of this.anchored) {
      const comment = comments.get(root)
      if (comment && threads.size < MAX_THREADS) {
        threads.set(root, { id: comment.id, resolved: resolved.has(root), comments: [comment] })
      }
    }
    for (const [id, comment] of comments) {
      const root = this.rootComment(id)
      const thread = root && root !== id ? threads.get(root) : undefined
      if (thread && thread.comments.length < MAX_THREAD_COMMENTS) thread.comments.push(comment)
    }
    return [...threads.values()]
  }

  warningList(): ImportWarning[] {
    return [...this.warnings].slice(0, 100).map(([code, count]) => ({ code, count }))
  }

  private change(element: Element): WordChange {
    this.changeCount += 1
    const name = wordAuthor(wAttr(element, 'author'))
    return {
      id: `word-${this.changePrefix}-${this.changeCount}`,
      author: codePointSlice(`word:${name}`, 128),
      name,
      time: wordTime(wAttr(element, 'date'), this.now),
    }
  }

  private revision(node: Element, walk: () => void): boolean {
    const kind = revisionKind(node)
    if (!kind) return false
    if (!this.keepChanges) {
      if (kind === 'insert') walk()
      return true
    }
    const key = kind === 'insert' ? 'insertion' : 'deletion'
    const saved = this[key]
    this[key] = this.change(node)
    walk()
    this[key] = saved
    return true
  }

  private paragraphBreak(pPr: Element | null): WordBreak | null {
    if (!this.keepChanges) return null
    for (const node of child(pPr, NS.w, 'rPr')?.children ?? []) {
      const kind = revisionKind(node)
      if (kind) return { kind, ...this.change(node) }
    }
    return null
  }

  private tracked(node: Node): Node {
    let result = node
    for (const [tag, change] of [
      ['del', this.deletion],
      ['ins', this.insertion],
    ] as const) {
      if (!change) continue
      this.visit(0)
      const element = this.doc.createElement(tag)
      setChange(element, change)
      element.append(result)
      result = element
    }
    return result
  }

  private visit(depth: number): boolean {
    this.elements += 1
    if (this.elements > this.limits.elements) {
      throw new DocxError('TOO_COMPLEX', 'The Word document has too many elements.')
    }
    return depth <= MAX_DEPTH
  }

  blocks(container: Element, target: BlockWriter, depth: number, tableDepth: number): void {
    for (const node of container.children) {
      if (!this.visit(depth)) return
      if (this.commentRange(node)) continue
      if (is(node, NS.w, 'p')) this.paragraph(node, target, depth + 1)
      else if (is(node, NS.w, 'tbl')) this.table(node, target, depth + 1, tableDepth + 1)
      else if (is(node, NS.w, 'sdt')) {
        const content = child(node, NS.w, 'sdtContent')
        if (content) this.blocks(content, target, depth + 1, tableDepth)
      } else if (this.revision(node, () => this.blocks(node, target, depth + 1, tableDepth))) {
      } else if (is(node, NS.w, 'customXml')) {
        this.blocks(node, target, depth + 1, tableDepth)
      } else if (is(node, NS.mc, 'AlternateContent')) {
        const fallback = child(node, NS.mc, 'Fallback')
        if (fallback) this.blocks(fallback, target, depth + 1, tableDepth)
      } else if (is(node, NS.w, 'altChunk')) this.warn('OBJECT_DROPPED')
    }
  }

  private paragraph(paragraph: Element, target: BlockWriter, depth: number): void {
    const pPr = child(paragraph, NS.w, 'pPr')
    const style = resolveStyle(this.paragraphStyles, wAttr(child(pPr, NS.w, 'pStyle'), 'val'))
    const numPr = child(pPr, NS.w, 'numPr')
    const numId = numPr ? wAttr(child(numPr, NS.w, 'numId'), 'val') : (style?.numId ?? null)
    const ilvl = numPr
      ? clampInt(wAttr(child(numPr, NS.w, 'ilvl'), 'val'), 0, 8, 0)
      : (style?.ilvl ?? 0)
    const incoming = this.pendingBreak
    this.pendingBreak = this.paragraphBreak(pPr)
    const content = this.doc.createElement('span')
    const sized = style ?? resolveStyle(this.paragraphStyles, this.styles.defaultParagraph)
    this.paragraphSize = sized?.size ?? this.styles.defaultSize
    this.inline(paragraph, content, {}, depth)

    if (style?.code) {
      target.code(content.textContent ?? '')
      return
    }
    if (style?.caption && !incoming && !content.querySelector('img')) {
      const caption = (content.textContent ?? '').trim()
      if (caption && target.caption(caption)) return
    }
    const heading = style?.heading ?? null
    const jc = wAttr(child(pPr, NS.w, 'jc'), 'val') ?? ''
    const align = Object.hasOwn(ALIGNMENTS, jc) ? ALIGNMENTS[jc] : undefined
    const spacing = child(pPr, NS.w, 'spacing')
    const rule = wAttr(spacing, 'lineRule')
    const lineHeight =
      rule === null || rule === 'auto' ? LINE_HEIGHTS.get(wAttr(spacing, 'line') ?? '') : undefined
    const ind = child(pPr, NS.w, 'ind')
    const twips = Number(wAttr(ind, 'start') ?? wAttr(ind, 'left'))
    const listed = numId && numId !== '0' && !heading
    const indent =
      listed || style?.listParagraph || !(twips > 0)
        ? 0
        : Math.min(MAX_INDENT, Math.round(twips / INDENT_TWIPS))
    let change = incoming
    const text = (): HTMLElement => {
      const block = this.doc.createElement(heading ? `h${heading}` : 'p')
      if (align) block.style.setProperty('text-align', align)
      if (lineHeight) block.style.setProperty('line-height', lineHeight)
      if (indent) block.style.setProperty('margin-inline-start', `${indent * 2}em`)
      if (change) {
        block.setAttribute('data-vive-break', change.kind)
        setChange(block, change)
        change = null
      }
      return block
    }
    if (listed) {
      const block = text()
      block.append(...content.childNodes)
      target.listItem(block, numId, ilvl, this.listLevel(numId, ilvl))
      return
    }
    let blocks: HTMLElement[] = []
    let open: HTMLElement | null = null
    for (const node of [...content.childNodes]) {
      if (isImage(node)) {
        const figure = this.doc.createElement('figure')
        if (align === 'center' || align === 'right') figure.setAttribute('data-align', align)
        figure.append(node)
        blocks.push(figure)
        open = null
      } else {
        if (!open) {
          open = text()
          blocks.push(open)
        }
        open.append(node)
      }
    }
    if (blocks.length === 0) blocks.push(text())
    else if (blocks.some((block) => block.localName === 'figure')) {
      blocks = blocks.filter(
        (block) => block.localName === 'figure' || (block.textContent ?? '').trim(),
      )
    }
    for (const block of blocks) {
      if (style?.listParagraph && !heading && target.continueItem(block)) continue
      if (style?.quote) target.quote(block)
      else target.block(block)
    }
  }

  private inline(
    container: Element,
    target: Element,
    inherited: Partial<RunFormat>,
    depth: number,
  ): void {
    for (const node of container.children) {
      if (!this.visit(depth)) return
      if (this.commentRange(node)) continue
      if (is(node, NS.w, 'r')) this.run(node, target, inherited, depth + 1)
      else if (is(node, NS.w, 'hyperlink')) this.hyperlink(node, target, inherited, depth + 1)
      else if (this.revision(node, () => this.inline(node, target, inherited, depth + 1))) {
      } else if (
        is(node, NS.w, 'smartTag') ||
        is(node, NS.w, 'customXml') ||
        is(node, NS.w, 'fldSimple')
      ) {
        this.inline(node, target, inherited, depth + 1)
      } else if (is(node, NS.w, 'sdt')) {
        const content = child(node, NS.w, 'sdtContent')
        if (content) this.inline(content, target, inherited, depth + 1)
      } else if (is(node, NS.mc, 'AlternateContent')) {
        const fallback = child(node, NS.mc, 'Fallback')
        if (fallback) this.inline(fallback, target, inherited, depth + 1)
      } else if (
        node.namespaceURI === 'http://schemas.openxmlformats.org/officeDocument/2006/math'
      ) {
        this.warn('OBJECT_DROPPED')
      }
    }
  }

  private hyperlink(
    link: Element,
    target: Element,
    inherited: Partial<RunFormat>,
    depth: number,
  ): void {
    const id = link.getAttributeNS(NS.r, 'id')
    const relationship = id ? this.relationships.get(id) : undefined
    const href =
      relationship?.type === REL_HYPERLINK && relationship.external
        ? cleanLink(relationship.target)
        : null
    if (id && !href) this.warn('LINK_DROPPED')
    if (!href) {
      this.inline(link, target, inherited, depth)
      return
    }
    const anchor = this.doc.createElement('a')
    anchor.setAttribute('href', href)
    if ((wAttr(link, 'tgtFrame') ?? '').toLowerCase() === '_blank') {
      anchor.setAttribute('target', '_blank')
    }
    this.inline(link, anchor, inherited, depth)
    target.append(anchor)
  }

  private run(run: Element, target: Element, inherited: Partial<RunFormat>, depth: number): void {
    const rPr = child(run, NS.w, 'rPr')
    const style = this.runStyles.get(wAttr(child(rPr, NS.w, 'rStyle'), 'val') ?? '') ?? {}
    const format: Partial<RunFormat> = { ...inherited, ...style, ...readRunFormat(rPr) }
    if (format.hidden) {
      if (run.textContent) this.warn('HIDDEN_TEXT')
      return
    }
    for (const node of run.children) {
      if (!this.visit(depth)) return
      if (is(node, NS.w, 'fldChar')) {
        const type = wAttr(node, 'fldCharType')
        if (type === 'begin') {
          this.fieldStack.push('instruction')
          this.instructions += 1
        } else if (type === 'separate' && this.fieldStack.at(-1) === 'instruction') {
          this.fieldStack[this.fieldStack.length - 1] = 'result'
          this.instructions -= 1
        } else if (type === 'end' && this.fieldStack.pop() === 'instruction') {
          this.instructions -= 1
        }
        continue
      }
      if (this.instructions > 0) continue
      if (is(node, NS.w, 't') || (this.deletion && is(node, NS.w, 'delText'))) {
        this.text(node.textContent ?? '', format, target)
      } else if (is(node, NS.w, 'drawing') && this.deletion) this.warn('OBJECT_DROPPED')
      else if (is(node, NS.w, 'tab')) this.text(' ', format, target)
      else if (is(node, NS.w, 'noBreakHyphen')) this.text('\u2011', format, target)
      else if (is(node, NS.w, 'br') || is(node, NS.w, 'cr')) {
        const type = wAttr(node, 'type')
        if (type !== 'page' && type !== 'column') {
          target.append(this.tracked(this.doc.createElement('br')))
        }
      } else if (is(node, NS.w, 'drawing')) this.drawing(node, target)
      else if (is(node, NS.w, 'pict') || is(node, NS.w, 'object')) this.warn('OBJECT_DROPPED')
      else if (is(node, NS.mc, 'AlternateContent')) {
        const fallback = child(node, NS.mc, 'Fallback')
        if (fallback && child(fallback, NS.w, 'drawing'))
          this.drawing(child(fallback, NS.w, 'drawing') as Element, target)
        else this.warn('OBJECT_DROPPED')
      }
    }
  }

  private text(value: string, format: Partial<RunFormat>, target: Element): void {
    const text = without(value, isControl)
    if (!text) return
    let node: Node = this.doc.createTextNode(text)
    const wrap = (tag: string, style?: [string, string]): void => {
      const element = this.doc.createElement(tag)
      if (style) element.style.setProperty(style[0], style[1])
      element.append(node)
      node = element
    }
    if (format.highlight) wrap('mark', ['background-color', format.highlight])
    if (format.color) wrap('span', ['color', format.color])
    const points = pointsOf(format.size, this.paragraphSize)
    if (points) wrap('span', ['font-size', points])
    const sameAsDefault =
      !!format.font && format.font.toLowerCase() === this.styles.defaultFont?.toLowerCase()
    const family = sameAsDefault ? null : this.fonts(format.font)
    if (family) wrap('span', ['font-family', family])
    if (format.strike) wrap('s')
    if (format.underline) wrap('u')
    if (format.italic) wrap('em')
    if (format.script) wrap(format.script)
    if (format.code) wrap('code')
    if (format.bold) wrap('strong')
    node = this.tracked(node)
    for (const root of this.openComments) {
      const comment = this.wordComments.comments.get(root)
      if (!comment) continue
      this.visit(0)
      const span = this.doc.createElement('span')
      span.setAttribute('data-vive-comment', comment.id)
      span.append(node)
      node = span
      this.anchored.add(root)
    }
    target.append(node)
  }

  private drawing(drawing: Element, target: Element): void {
    const frame = child(drawing, NS.wp, 'inline') ?? child(drawing, NS.wp, 'anchor')
    const blip = descendant(frame, [
      [NS.a, 'graphic'],
      [NS.a, 'graphicData'],
      [NS.pic, 'pic'],
      [NS.pic, 'blipFill'],
      [NS.a, 'blip'],
    ])
    const id = blip?.getAttributeNS(NS.r, 'embed')
    const relationship = id ? this.relationships.get(id) : undefined
    const path =
      relationship && relationship.type === REL_IMAGE && !relationship.external
        ? resolvePart('word/', relationship.target)
        : null
    const bytes = path ? this.media.get(path) : undefined
    if (!bytes || this.images.length >= this.limits.images) {
      this.warn('IMAGE_DROPPED')
      return
    }
    const image = this.doc.createElement('img')
    const docPr = child(frame, NS.wp, 'docPr')
    const alt = cleanText(docPr?.getAttribute('descr') || docPr?.getAttribute('title'))
    if (alt) image.setAttribute('alt', alt)
    const extent = child(frame, NS.wp, 'extent')
    const width = Math.round(Number(extent?.getAttribute('cx')) / EMU_PER_PIXEL)
    const height = Math.round(Number(extent?.getAttribute('cy')) / EMU_PER_PIXEL)
    if (width >= 1 && height >= 1 && width <= MAX_DIMENSION && height <= MAX_DIMENSION) {
      image.setAttribute('width', String(width))
      image.setAttribute('height', String(height))
    }
    this.images.push({ element: image, bytes })
    target.append(image)
  }

  private table(table: Element, target: BlockWriter, depth: number, tableDepth: number): void {
    if (tableDepth > MAX_TABLE_DEPTH) {
      this.warn('NESTING_FLATTENED')
      this.flatten(table, target, depth)
      return
    }
    const widths = children(child(table, NS.w, 'tblGrid'), NS.w, 'gridCol').map((column) =>
      Math.max(0, Math.round(clampInt(wAttr(column, 'w'), 0, 100_000, 0) / 15)),
    )
    const element = this.doc.createElement('table')
    const tblPr = child(table, NS.w, 'tblPr')
    const tableWidth = child(tblPr, NS.w, 'tblW')
    if (
      wAttr(tableWidth, 'type') === 'pct' &&
      ['5000', '100%'].includes(wAttr(tableWidth, 'w') ?? '')
    ) {
      element.setAttribute('data-width', 'full')
    }
    if (wAttr(child(tblPr, NS.w, 'jc'), 'val') === 'center')
      element.setAttribute('data-align', 'center')
    const borders = readBorders(child(tblPr, NS.w, 'tblBorders'))
    if (borders.border) element.setAttribute('data-border', borders.border)
    if (borders.color) element.setAttribute('style', `--vive-table-border-color: ${borders.color}`)
    const body = this.doc.createElement('tbody')
    element.append(body)
    const origins = new Map<number, HTMLTableCellElement>()
    const rows = children(table, NS.w, 'tr').filter((row) => child(row, NS.w, 'tc'))
    let widest = 0
    const stripes: { cell: HTMLTableCellElement; even: boolean; fill: string }[] = []
    rows.forEach((row, rowIndex) => {
      if (!this.visit(depth)) return
      const trPr = child(row, NS.w, 'trPr')
      const header = onOff(child(trPr, NS.w, 'tblHeader'))
      const tableRow = this.doc.createElement('tr')
      const height = rowHeightOf(child(trPr, NS.w, 'trHeight'))
      if (height) tableRow.setAttribute('style', `height: ${height}px`)
      let column = 0
      for (const cell of children(row, NS.w, 'tc')) {
        const tcPr = child(cell, NS.w, 'tcPr')
        const span = clampInt(wAttr(child(tcPr, NS.w, 'gridSpan'), 'val'), 1, 63, 1)
        const merge = child(tcPr, NS.w, 'vMerge')
        const continues = merge !== null && wAttr(merge, 'val') !== 'restart'
        if (column + span > MAX_COLUMNS) {
          throw new DocxError('TOO_COMPLEX', 'The Word document has a table that is too wide.')
        }
        const origin = origins.get(column)
        if (continues && origin) {
          const rowspan = Math.min(rows.length - rowIndex + 1, (origin.rowSpan || 1) + 1)
          origin.setAttribute('rowspan', String(rowspan))
          column += span
          continue
        }
        this.cells += 1
        if (this.cells > this.limits.cells) {
          throw new DocxError('TOO_COMPLEX', 'The Word document has too many table cells.')
        }
        const tableCell = this.doc.createElement(header ? 'th' : 'td')
        if (span > 1) tableCell.setAttribute('colspan', String(span))
        const cellWidths = widths.slice(column, column + span)
        const sized = clampInt(wAttr(child(tcPr, NS.w, 'tcW'), 'w'), 0, 100_000, 0) > 0
        if (sized && cellWidths.length === span && cellWidths.every((width) => width > 0)) {
          tableCell.setAttribute('data-colwidth', cellWidths.join(','))
        }
        const cellStyle = cellStyleOf(tcPr)
        stripes.push({
          cell: tableCell,
          even: rowIndex % 2 === 1 && !header,
          fill: (wAttr(child(tcPr, NS.w, 'shd'), 'fill') ?? '').toUpperCase(),
        })
        if (cellStyle) tableCell.setAttribute('style', cellStyle)
        for (let offset = 0; offset < span; offset++) {
          if (merge) origins.set(column + offset, tableCell)
          else origins.delete(column + offset)
        }
        this.pendingBreak = null
        this.blocks(cell, new BlockWriter(this.doc, tableCell), depth + 1, tableDepth)
        if (!tableCell.firstChild) tableCell.append(this.doc.createElement('p'))
        tableRow.append(tableCell)
        column += span
      }
      widest = Math.max(widest, column)
      if (widest * (rowIndex + 1) > this.limits.cells) {
        throw new DocxError('TOO_COMPLEX', 'The Word document has too many table cells.')
      }
      body.append(tableRow)
    })
    this.pendingBreak = null
    this.stripes(element, stripes)
    target.block(element)
  }

  private stripes(
    table: HTMLTableElement,
    cells: { cell: HTMLTableCellElement; even: boolean; fill: string }[],
  ): void {
    const even = cells.filter((entry) => entry.even)
    const stripe = (entry: { fill: string }): boolean => entry.fill === STRIPE_FILL
    if (
      !even.some(stripe) ||
      !even.every((entry) => entry.fill !== '' && entry.fill !== 'AUTO') ||
      cells.some((entry) => !entry.even && stripe(entry))
    ) {
      return
    }
    table.setAttribute('data-striped', 'true')
    for (const { cell } of even.filter(stripe)) {
      cell.style.removeProperty('background-color')
      if (!cell.getAttribute('style')) cell.removeAttribute('style')
    }
  }

  private flatten(container: Element, target: BlockWriter, depth: number): void {
    for (const node of container.children) {
      if (!this.visit(depth)) return
      if (is(node, NS.w, 'p')) this.paragraph(node, target, depth + 1)
      else if (
        ['tbl', 'tr', 'tc', 'sdt', 'sdtContent', 'ins', 'moveTo', 'customXml'].some((name) =>
          is(node, NS.w, name),
        )
      ) {
        this.flatten(node, target, depth + 1)
      } else if (is(node, NS.mc, 'AlternateContent')) {
        const fallback = child(node, NS.mc, 'Fallback')
        if (fallback) this.flatten(fallback, target, depth + 1)
      }
    }
  }
}

class BlockWriter {
  private lists: OpenList[] = []
  private quoteElement: HTMLElement | null = null
  private codeElement: HTMLElement | null = null

  constructor(
    private readonly doc: Document,
    private readonly parent: Element,
  ) {}

  private reset(keep: 'list' | 'quote' | 'code' | null): void {
    if (keep !== 'list') this.lists = []
    if (keep !== 'quote') this.quoteElement = null
    if (keep !== 'code') this.codeElement = null
  }

  block(element: Element): void {
    this.reset(null)
    this.parent.append(element)
  }

  quote(element: Element): void {
    this.reset('quote')
    if (!this.quoteElement) {
      this.quoteElement = this.doc.createElement('blockquote')
      this.parent.append(this.quoteElement)
    }
    this.quoteElement.append(element)
  }

  caption(text: string): boolean {
    const figure = this.parent.lastElementChild
    if (figure?.localName !== 'figure' || figure.querySelector('figcaption')) return false
    const caption = this.doc.createElement('figcaption')
    caption.append(text)
    figure.append(caption)
    this.reset(null)
    return true
  }

  code(text: string): void {
    this.reset('code')
    if (this.codeElement) {
      this.codeElement.append(`\n${text}`)
      return
    }
    const pre = this.doc.createElement('pre')
    this.codeElement = this.doc.createElement('code')
    this.codeElement.append(text)
    pre.append(this.codeElement)
    this.parent.append(pre)
  }

  continueItem(element: Element): boolean {
    const item = this.lists.at(-1)?.lastItem
    if (!item) return false
    item.append(element)
    return true
  }

  listItem(element: Element, numId: string, ilvl: number, level: ListLevel): void {
    this.reset('list')
    while (this.lists.length > 0 && (this.lists.at(-1)?.ilvl ?? 0) > ilvl) this.lists.pop()
    let top = this.lists.at(-1)
    if (top && top.ilvl === ilvl && (top.numId !== numId || top.ordered !== level.ordered)) {
      this.lists.pop()
      top = this.lists.at(-1)
    }
    if (!top || top.ilvl < ilvl) {
      const list = this.doc.createElement(level.ordered ? 'ol' : 'ul')
      if (level.ordered && level.start !== 1) list.setAttribute('start', String(level.start))
      if (level.ordered && level.type) list.setAttribute('type', level.type)
      if (!level.ordered && level.bullet) list.style.setProperty('list-style-type', level.bullet)
      ;(top?.lastItem ?? this.parent).append(list)
      top = { ilvl, numId, ordered: level.ordered, element: list, lastItem: null }
      this.lists.push(top)
    }
    const item = this.doc.createElement('li')
    item.append(element)
    top.element.append(item)
    top.lastItem = item
  }
}

function isImage(node: Node): node is Element {
  if (!(node instanceof Element)) return false
  if (node.localName === 'img') return true
  return (
    node.localName === 'a' &&
    node.childElementCount === 1 &&
    node.firstElementChild?.localName === 'img' &&
    !(node.textContent ?? '').trim()
  )
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

async function resolveImages(
  reader: Reader,
  options: ImportOptions,
  limits: ImportLimits,
): Promise<void> {
  const policy: ImageSourcePolicy = {
    ...DEFAULT_SOURCE_POLICY,
    ...options.imagePolicy,
    allowBase64: options.allowBase64 === true,
  }
  let index = 0
  for (const { element, bytes } of reader.images) {
    throwIfAborted(options.signal)
    if (!reader.doc.body.contains(element)) continue
    index += 1
    const type = sniffImageType(bytes)
    const size = imageSize(bytes)
    const tooBig =
      bytes.length > limits.imageBytes ||
      size === null ||
      size.width * size.height > limits.imagePixels
    let src: string | null = null
    if (type && !tooBig && options.upload) {
      try {
        const file = new File([bytes as BlobPart], `image-${index}.${EXTENSIONS[type] ?? 'bin'}`, {
          type,
        })
        const result = await options.upload(file, {
          signal: options.signal ?? new AbortController().signal,
          onProgress: () => undefined,
        })
        src = normalizeImageSrc(typeof result === 'string' ? result : result.src, policy)
        const width = typeof result === 'string' ? 0 : Math.round(Number(result.width))
        const height = typeof result === 'string' ? 0 : Math.round(Number(result.height))
        if (src && width >= 1 && height >= 1 && width <= MAX_DIMENSION && height <= MAX_DIMENSION) {
          element.setAttribute('width', String(width))
          element.setAttribute('height', String(height))
        }
      } catch {
        throwIfAborted(options.signal)
      }
    } else if (type && !tooBig && policy.allowBase64) {
      src = normalizeImageSrc(`data:${type};base64,${base64(bytes)}`, policy)
    }
    if (src) element.setAttribute('src', src)
    else {
      ;(element.closest('figure') ?? element).remove()
      reader.warn('IMAGE_DROPPED')
    }
  }
}

const COMMENT_PARTS = ['word/comments.xml', 'word/commentsExtended.xml']

export async function importDocx(file: Blob, options: ImportOptions = {}): Promise<DocxImport> {
  const limits = cleanLimits(options.limits)
  if (file.size > limits.fileBytes) {
    throw new DocxError('TOO_LARGE', 'The Word document is too large.')
  }
  throwIfAborted(options.signal)
  const bytes = new Uint8Array(await file.arrayBuffer())
  throwIfAborted(options.signal)
  const zipLimits = { totalBytes: limits.totalBytes, partBytes: () => limits.partBytes }
  const root = readZip(bytes, (name) => name === '_rels/.rels', zipLimits).get('_rels/.rels')
  const office = [...readRelationships(root ? parseXml(root) : null).values()].find(
    (relationship) => relationship.type === REL_OFFICE_DOCUMENT,
  )
  const documentPath = office ? resolvePart('', office.target) : null
  if (!documentPath || !/^word\/[^/]+\.xml$/.test(documentPath)) {
    throw new DocxError('NOT_DOCX', 'The file is not a Word document.')
  }
  const relsPath = documentPath.replace(/^word\/(.+)$/, 'word/_rels/$1.rels')
  let mediaCount = 0
  const parts = readZip(
    bytes,
    (name) => {
      if ([documentPath, relsPath, 'word/styles.xml', 'word/numbering.xml'].includes(name)) {
        return true
      }
      if (options.comments !== false && COMMENT_PARTS.includes(name)) {
        return true
      }
      if (!/^word\/media\/[^/]+$/.test(name) || mediaCount >= limits.images) return false
      mediaCount += 1
      return true
    },
    {
      totalBytes: limits.totalBytes,
      partBytes: (name) =>
        name === documentPath
          ? limits.documentBytes
          : name.startsWith('word/media/')
            ? limits.imageBytes
            : limits.partBytes,
    },
  )
  const part = (name: string): Document | null => {
    const data = parts.get(name)
    return data ? parseXml(data) : null
  }
  const main = part(documentPath)
  const body = child(main?.documentElement, NS.w, 'body')
  if (!body) throw new DocxError('UNSUPPORTED', 'This kind of Word document is not supported.')
  const styles = readStyles(part('word/styles.xml'))
  const media = new Map([...parts].filter(([name]) => name.startsWith('word/media/')))
  const reader = new Reader(
    limits,
    readRelationships(part(relsPath)),
    media,
    styles,
    readNumbering(part('word/numbering.xml')),
    fontLookup(options.fontFamilies ?? DEFAULT_FONT_FAMILIES),
    options.comments === false
      ? NO_COMMENTS
      : readComments(part('word/comments.xml'), part('word/commentsExtended.xml')),
    options.trackedChanges === 'keep',
  )
  reader.blocks(body, new BlockWriter(reader.doc, reader.doc.body), 0, 0)
  await resolveImages(reader, options, limits)
  throwIfAborted(options.signal)
  return {
    html: reader.doc.body.innerHTML,
    warnings: reader.warningList(),
    threads: reader.threads(),
  }
}
