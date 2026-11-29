import { repairContent } from '@viveeditor/core'
import { imageSize, sniffImageType } from '@viveeditor/ext-image'
import { type Zippable, zipSync } from 'fflate'
import type { Mark, Node as ProseMirrorNode, Schema } from 'prosemirror-model'
import { cleanLink } from './read.js'

export interface ExportSource {
  readonly schema: Schema
  getJSON(): unknown
}

export interface ExportComment {
  readonly author: { readonly name: string }
  readonly body: string
  readonly created: string
}

export interface ExportThread {
  readonly id: string
  readonly resolved?: boolean
  readonly comments: readonly ExportComment[]
}

export interface ExportOptions {
  title?: string
  threads?: readonly ExportThread[]
  fetchImages?: boolean
  signal?: AbortSignal
  limits?: Partial<ExportLimits>
}

export interface ExportLimits {
  imageBytes: number
  images: number
  timeout: number
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const DEFAULT_EXPORT_LIMITS: Readonly<ExportLimits> = Object.freeze({
  imageBytes: 10 * 1024 * 1024,
  images: 200,
  timeout: 15_000,
})

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const PAGE_WIDTH_TWIPS = 9360
const MAX_IMAGE_PIXELS = 624
const EMU_PER_PIXEL = 9525
const TWIPS_PER_PIXEL = 15
const MAX_ROW_HEIGHT = 2000
const MAX_LEVEL = 8
const STEP_HALF_POINTS: Readonly<Record<string, number>> = {
  tiny: 16,
  small: 19,
  big: 28,
  huge: 33,
}
const POINT_SIZE = /^([0-9]{1,2})(?:\.([05]))?pt$/
const INDENT_TWIPS = 720
const MAX_INDENT = 8

function halfPoints(size: unknown): number | null {
  if (typeof size !== 'string') return null
  if (Object.hasOwn(STEP_HALF_POINTS, size)) return STEP_HALF_POINTS[size] ?? null
  const match = POINT_SIZE.exec(size)
  if (!match) return null
  const halves = Number(match[1]) * 2 + (match[2] === '5' ? 1 : 0)
  return halves >= 12 && halves <= 192 ? halves : null
}
const WATCH_URLS: Record<string, (id: string) => string> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${id}`,
  vimeo: (id) => `https://vimeo.com/${id}`,
  spotify: (id) => `https://open.spotify.com/${id.replace(':', '/')}`,
}
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
}
const MAX_DIMENSION = 10_000
const ALIGNMENTS: Record<string, string> = { center: 'center', right: 'right', justify: 'both' }
const LINE_TWIPS: Record<string, number> = { '1': 240, '1.15': 276, '1.5': 360, '2': 480 }
const GENERIC_FONTS: Record<string, string> = {
  serif: 'Times New Roman',
  'sans-serif': 'Arial',
  monospace: 'Courier New',
}
const FONT_NAME = /^[A-Za-z][A-Za-z0-9 -]{0,63}$/
const ORDERED_FORMATS: Record<string, string> = {
  a: 'lowerLetter',
  A: 'upperLetter',
  i: 'lowerRoman',
  I: 'upperRoman',
}
const BULLET_TEXTS: Record<string, string> = { disc: '\u2022', circle: '◦', square: '▪' }
const DEFAULT_BULLETS = ['\u2022', '◦', '▪']
const STRIPE_FILL = 'F2F2F2'
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'
const COMMENTS_EXTENDED = 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended'
const COMMENT_ID = /^[A-Za-z0-9_-]{1,64}$/
const WORD_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{3})?Z$/
const MAX_WORD_COMMENTS = 10_000

interface WordComment {
  id: number
  paraId: string
  parent: string | null
  done: boolean
  comment: ExportComment
}
const MAX_CONVERT_PIXELS = 50_000_000
const EMBEDDABLE = new Set(Object.keys(IMAGE_EXTENSIONS))
const CONVERTIBLE = new Set(['image/webp', 'image/avif'])

interface EmbeddedImage {
  bytes: Uint8Array
  type: string
  width: number
  height: number
}

function validXmlCharacter(code: number): boolean {
  return (
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    code >= 0x10000
  )
}

export function escapeXml(value: unknown): string {
  let result = ''
  for (const character of String(value ?? '')) {
    if (!validXmlCharacter(character.codePointAt(0) ?? 0)) continue
    if (character === '&') result += '&amp;'
    else if (character === '<') result += '&lt;'
    else if (character === '>') result += '&gt;'
    else if (character === '"') result += '&quot;'
    else if (character === "'") result += '&apos;'
    else result += character
  }
  return result
}

function cleanLimits(input: Partial<ExportLimits> | undefined): ExportLimits {
  const limits = { ...DEFAULT_EXPORT_LIMITS }
  for (const key of Object.keys(limits) as (keyof ExportLimits)[]) {
    const value = input?.[key]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) limits[key] = value
  }
  return limits
}

const hexColor = (value: unknown): string | null => {
  const match = typeof value === 'string' ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(value) : null
  return match?.[1] ? match[1].toUpperCase() : null
}

function wordFont(family: unknown): string | null {
  if (typeof family !== 'string') return null
  const first = (family.split(',')[0] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2')
  const generic = first.toLowerCase()
  if (Object.hasOwn(GENERIC_FONTS, generic)) return GENERIC_FONTS[generic] ?? null
  return FONT_NAME.test(first) ? first : null
}

function tableBorders(border: unknown, color: string | null): string {
  if (border !== 'rows' && border !== 'none' && !color) return ''
  const edge = (name: string, shown: boolean): string =>
    shown
      ? `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="${color ?? 'auto'}"/>`
      : `<w:${name} w:val="nil"/>`
  const lines = border !== 'none'
  const grid = lines && border !== 'rows'
  return `<w:tblBorders>${edge('top', lines)}${edge('left', grid)}${edge('bottom', lines)}${edge('right', grid)}${edge('insideH', lines)}${edge('insideV', grid)}</w:tblBorders>`
}

const positiveInt = (value: unknown): number | null => {
  const number = Number(value)
  return Number.isFinite(number) && number >= 1 ? Math.min(MAX_DIMENSION, Math.round(number)) : null
}

function combinedSignal(signal: AbortSignal | undefined, timeout: number): AbortSignal {
  const timer = AbortSignal.timeout(timeout)
  if (!signal) return timer
  const controller = new AbortController()
  const abort = (): void => controller.abort()
  if (signal.aborted || timer.aborted) abort()
  signal.addEventListener('abort', abort, { once: true })
  timer.addEventListener('abort', abort, { once: true })
  return controller.signal
}

function decodeDataUrl(src: string): Uint8Array | null {
  const match = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=\s]+)$/i.exec(src)
  if (!match?.[1]) return null
  try {
    const binary = atob(match[1].replace(/\s+/g, ''))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return bytes
  } catch {
    return null
  }
}

async function readLimited(response: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return null
  const reader = response.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

async function toPng(bytes: Uint8Array, type: string): Promise<Uint8Array | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    return null
  }
}

class Writer {
  private readonly relationships: string[] = []
  private readonly numbering: string[] = []
  readonly media: Zippable = {}
  private relationshipCount = 2
  private numCount = 0
  private imageCount = 0
  private imageAttempts = 0
  private drawingCount = 0
  private readonly notes: ProseMirrorNode[] = []
  private readonly abstracts = new Map<string, number>()
  private cellAlign: string | null = null
  private readonly threads = new Map<string, ExportThread>()
  private readonly wordIds = new Map<string, number[]>()
  private readonly wordComments: WordComment[] = []
  private readonly remaining = new Map<string, number>()
  private readonly openComments = new Set<string>()
  private readonly breaks = new Map<ProseMirrorNode, Record<string, unknown>>()
  private revisionCount = MAX_WORD_COMMENTS

  constructor(
    private readonly options: ExportOptions,
    private readonly limits: ExportLimits,
  ) {
    for (const thread of options.threads ?? []) {
      if (COMMENT_ID.test(String(thread?.id)) && Array.isArray(thread.comments)) {
        if (thread.comments.length > 0) this.threads.set(thread.id, thread)
      }
    }
  }

  get hasComments(): boolean {
    return this.wordComments.length > 0
  }

  private commentIdsOf(node: ProseMirrorNode): string[] {
    if (this.threads.size === 0) return []
    return node.marks
      .filter((mark) => mark.type.name === 'comment' && this.threads.has(String(mark.attrs.id)))
      .map((mark) => String(mark.attrs.id))
  }

  countComments(doc: ProseMirrorNode): void {
    if (this.threads.size === 0) return
    doc.descendants((node) => {
      if (!node.isTextblock) return true
      if (node.type.spec.code) return false
      node.forEach((child) => {
        for (const id of this.commentIdsOf(child)) {
          this.remaining.set(id, (this.remaining.get(id) ?? 0) + 1)
        }
      })
      return false
    })
  }

  countBreaks(doc: ProseMirrorNode): void {
    let previous: ProseMirrorNode | null = null
    doc.descendants((node) => {
      if (!node.isTextblock && !node.isLeaf) return true
      const change = node.attrs.change as Record<string, unknown> | null | undefined
      if (previous && (change?.kind === 'insert' || change?.kind === 'delete')) {
        this.breaks.set(previous, change)
      }
      previous = node
      return false
    })
  }

  private revision(tag: string, change: Record<string, unknown>, content?: string): string {
    this.revisionCount += 1
    const time = WORD_TIME.exec(String(change.time))
    const open = `<w:${tag} w:id="${this.revisionCount}" w:author="${escapeXml(cleanAuthor(change.name))}"${time ? ` w:date="${time[1]}Z"` : ''}`
    return content === undefined ? `${open}/>` : `${open}>${content}</w:${tag}>`
  }

  private startComment(threadId: string): string {
    this.openComments.add(threadId)
    let ids = this.wordIds.get(threadId)
    if (!ids) {
      const thread = this.threads.get(threadId) as ExportThread
      ids = []
      let parent: string | null = null
      for (const comment of thread.comments) {
        if (this.wordComments.length >= MAX_WORD_COMMENTS) break
        const id = this.wordComments.length
        const paraId = (id + 1).toString(16).toUpperCase().padStart(8, '0')
        this.wordComments.push({ id, paraId, parent, done: thread.resolved === true, comment })
        parent ??= paraId
        ids.push(id)
      }
      this.wordIds.set(threadId, ids)
    }
    return ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join('')
  }

  private endComment(threadId: string): string {
    this.openComments.delete(threadId)
    return (this.wordIds.get(threadId) ?? [])
      .map((id) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`)
      .join('')
  }

  closeComments(): string {
    if (this.openComments.size === 0) return ''
    return `<w:p>${[...this.openComments].map((id) => this.endComment(id)).join('')}</w:p>`
  }

  commentsXml(): string {
    const comments = this.wordComments.map(({ id, paraId, comment }) => {
      const author = cleanAuthor(comment.author?.name)
      const time = WORD_TIME.exec(String(comment.created))
      const lines = String(comment.body ?? '').split('\n')
      const paragraphs = lines
        .map((line, index) => {
          const last = index === lines.length - 1
          const reference = index === 0 ? '<w:r><w:annotationRef/></w:r>' : ''
          return `<w:p${last ? ` w14:paraId="${paraId}" w14:textId="77777777"` : ''}>${reference}${this.textRun(line, '')}</w:p>`
        })
        .join('')
      return `<w:comment w:id="${id}" w:author="${escapeXml(author)}"${time ? ` w:date="${time[1]}Z"` : ''} w:initials="${escapeXml(initials(author))}">${paragraphs}</w:comment>`
    })
    return `${DECLARATION}<w:comments xmlns:w="${W}" xmlns:w14="${W14}">${comments.join('')}</w:comments>`
  }

  commentsExtendedXml(): string {
    const entries = this.wordComments.map(
      ({ paraId, parent, done }) =>
        `<w15:commentEx w15:paraId="${paraId}"${parent ? ` w15:paraIdParent="${parent}"` : ''} w15:done="${done ? 1 : 0}"/>`,
    )
    return `${DECLARATION}<w15:commentsEx xmlns:w15="${W15}">${entries.join('')}</w15:commentsEx>`
  }

  private relationship(type: string, target: string, external = false): string {
    this.relationshipCount += 1
    const id = `rId${this.relationshipCount}`
    this.relationships.push(
      `<Relationship Id="${id}" Type="${R}/${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ''}/>`,
    )
    return id
  }

  relationshipsXml(): string {
    const comments = this.hasComments
      ? `<Relationship Id="rIdComments" Type="${R}/comments" Target="comments.xml"/><Relationship Id="rIdCommentsExtended" Type="${COMMENTS_EXTENDED}" Target="commentsExtended.xml"/>`
      : ''
    return `${DECLARATION}<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/numbering" Target="numbering.xml"/>${comments}${this.relationships.join('')}</Relationships>`
  }

  notesXml(): string {
    if (this.notes.length === 0) return ''
    const rule =
      '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>'
    return (
      rule +
      this.notes
        .map(
          (note, index) => `<w:p>${this.textRun(`${index + 1}. `, '')}${this.inline(note)}</w:p>`,
        )
        .join('')
    )
  }

  numberingXml(): string {
    const abstract = (id: number, format: string, text: (level: number) => string): string =>
      `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from(
        { length: MAX_LEVEL + 1 },
        (_, level) =>
          `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text(level)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`,
      ).join('')}</w:abstractNum>`
    const numbered = (level: number): string => `%${level + 1}.`
    let abstracts =
      abstract(0, 'bullet', (level) => DEFAULT_BULLETS[level % 3] ?? '') +
      abstract(1, 'decimal', numbered)
    for (const [key, id] of this.abstracts) {
      const value = key.slice(1)
      abstracts += key.startsWith('o')
        ? abstract(id, ORDERED_FORMATS[value] ?? 'decimal', numbered)
        : abstract(id, 'bullet', () => BULLET_TEXTS[value] ?? '')
    }
    return `${DECLARATION}<w:numbering xmlns:w="${W}">${abstracts}${this.numbering.join('')}</w:numbering>`
  }

  private abstractFor(node: ProseMirrorNode, ordered: boolean): number {
    const value = String(ordered ? node.attrs.type : node.attrs.bulletStyle)
    if (!Object.hasOwn(ordered ? ORDERED_FORMATS : BULLET_TEXTS, value)) return ordered ? 1 : 0
    const key = `${ordered ? 'o' : 'b'}${value}`
    let id = this.abstracts.get(key)
    if (id === undefined) {
      id = this.abstracts.size + 2
      this.abstracts.set(key, id)
    }
    return id
  }

  private newList(node: ProseMirrorNode, ordered: boolean, level: number): number {
    this.numCount += 1
    const start = Number(node.attrs.start)
    const first = Number.isInteger(start) ? Math.min(9999, Math.max(0, start)) : 1
    const override = ordered
      ? `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${first}"/></w:lvlOverride>`
      : ''
    this.numbering.push(
      `<w:num w:numId="${this.numCount}"><w:abstractNumId w:val="${this.abstractFor(node, ordered)}"/>${override}</w:num>`,
    )
    return this.numCount
  }

  async blocks(parent: ProseMirrorNode, level: number, quote: boolean): Promise<string> {
    let xml = ''
    for (let index = 0; index < parent.childCount; index++) {
      const node = parent.child(index)
      xml += await this.block(node, level, quote)
      const next = index + 1 < parent.childCount ? parent.child(index + 1) : null
      if (node.type.name === 'table' && (!next || next.type.name === 'table')) xml += '<w:p/>'
    }
    return xml
  }

  private async block(node: ProseMirrorNode, level: number, quote: boolean): Promise<string> {
    switch (node.type.name) {
      case 'paragraph':
        return this.paragraph(node, quote ? 'Quote' : null)
      case 'heading':
        return this.paragraph(
          node,
          `Heading${Math.min(6, Math.max(1, Number(node.attrs.level) || 1))}`,
        )
      case 'blockquote':
        return this.blocks(node, level, true)
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return this.list(node, level)
      case 'codeBlock':
        return node.textContent
          .split('\n')
          .map(
            (line) => `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>${this.textRun(line, '')}</w:p>`,
          )
          .join('')
      case 'horizontalRule':
        return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>'
      case 'table':
        return this.table(node)
      case 'image':
        return this.figure(node)
      case 'embed':
        return `<w:p>${this.embed(node)}</w:p>`
      case 'mathBlock':
        return String(node.attrs.latex ?? '')
          .split('\n')
          .map(
            (line) => `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>${this.textRun(line, '')}</w:p>`,
          )
          .join('')
      default:
        return node.isTextblock
          ? this.paragraph(node, null)
          : node.childCount > 0
            ? this.blocks(node, level, quote)
            : ''
    }
  }

  private paragraphProperties(
    node: ProseMirrorNode,
    style: string | null,
    list?: [number, number],
  ): string {
    let properties = style ? `<w:pStyle w:val="${style}"/>` : ''
    if (list)
      properties += `<w:numPr><w:ilvl w:val="${list[1]}"/><w:numId w:val="${list[0]}"/></w:numPr>`
    const lineHeight = String(node.attrs.lineHeight)
    const line = Object.hasOwn(LINE_TWIPS, lineHeight) ? LINE_TWIPS[lineHeight] : undefined
    if (line) properties += `<w:spacing w:line="${line}" w:lineRule="auto"/>`
    const indent = node.attrs.indent
    if (!list && Number.isInteger(indent) && indent >= 1) {
      properties += `<w:ind w:left="${Math.min(MAX_INDENT, indent) * INDENT_TWIPS}"/>`
    }
    const textAlign = String(node.attrs.textAlign)
    const align = Object.hasOwn(ALIGNMENTS, textAlign) ? ALIGNMENTS[textAlign] : this.cellAlign
    if (align) properties += `<w:jc w:val="${align}"/>`
    const change = this.breaks.get(node)
    if (change) {
      properties += `<w:rPr>${this.revision(change.kind === 'insert' ? 'ins' : 'del', change)}</w:rPr>`
    }
    return properties ? `<w:pPr>${properties}</w:pPr>` : ''
  }

  private paragraph(
    node: ProseMirrorNode,
    style: string | null,
    list?: [number, number],
    prefix = '',
  ): string {
    return `<w:p>${this.paragraphProperties(node, style, list)}${prefix ? this.textRun(prefix, '') : ''}${this.inline(node)}</w:p>`
  }

  private async list(node: ProseMirrorNode, level: number): Promise<string> {
    const ordered = node.type.name === 'orderedList'
    const depth = Math.min(MAX_LEVEL, level)
    const numId = this.newList(node, ordered, depth)
    let xml = ''
    for (let index = 0; index < node.childCount; index++) {
      const item = node.child(index)
      const prefix = item.type.name === 'taskItem' ? (item.attrs.checked ? '☑ ' : '☐ ') : ''
      let first = true
      for (let offset = 0; offset < item.childCount; offset++) {
        const content = item.child(offset)
        if (first && content.isTextblock && content.type.name !== 'codeBlock') {
          xml += this.paragraph(content, null, [numId, depth], prefix)
        } else if (content.isTextblock && content.type.name === 'paragraph') {
          xml += this.paragraph(content, 'ListParagraph')
        } else {
          xml += await this.block(content, level + 1, false)
        }
        first = false
      }
      if (first) xml += this.paragraph(item, null, [numId, depth], prefix)
    }
    return xml
  }

  private inline(node: ProseMirrorNode): string {
    let xml = ''
    let link: { key: string; id: string; blank: boolean } | null = null
    let linkRuns = ''
    const flush = (): void => {
      if (link) {
        xml += `<w:hyperlink r:id="${link.id}"${link.blank ? ' w:tgtFrame="_blank"' : ''}>${linkRuns}</w:hyperlink>`
      }
      link = null
      linkRuns = ''
    }
    node.forEach((child) => {
      const linkMark = child.marks.find((mark) => mark.type.name === 'link')
      const href = linkMark ? cleanLink(String(linkMark.attrs.href ?? '')) : null
      const blank = linkMark?.attrs.target === '_blank'
      const key = href ? `${blank ? 'blank' : 'self'} ${href}` : null
      if ((link?.key ?? null) !== key) {
        flush()
        if (href && key) link = { key, id: this.relationship('hyperlink', href, true), blank }
      }
      const properties = this.runProperties(child.marks, href !== null)
      const comments = this.commentIdsOf(child)
      let run = comments
        .filter((id) => !this.openComments.has(id))
        .map((id) => this.startComment(id))
        .join('')
      const insertion = child.marks.find((mark) => mark.type.name === 'insertion')
      const deletion = child.marks.find((mark) => mark.type.name === 'deletion')
      let content = child.isText
        ? this.textRun(child.text ?? '', properties, !!deletion)
        : this.inlineNode(child, properties, !!deletion)
      if (deletion && content) content = this.revision('del', deletion.attrs, content)
      if (insertion && content) content = this.revision('ins', insertion.attrs, content)
      run += content
      for (const id of comments) {
        const left = (this.remaining.get(id) ?? 1) - 1
        this.remaining.set(id, left)
        if (left <= 0 && this.openComments.has(id)) run += this.endComment(id)
      }
      if (link) linkRuns += run
      else xml += run
    })
    flush()
    return xml
  }

  private inlineNode(node: ProseMirrorNode, properties: string, deleted: boolean): string {
    switch (node.type.name) {
      case 'hardBreak':
        return '<w:r><w:br/></w:r>'
      case 'mention':
        return this.textRun(String(node.type.spec.leafText?.(node) ?? ''), properties, deleted)
      case 'mathInline':
        return this.textRun(String(node.attrs.latex ?? ''), '<w:rStyle w:val="CodeChar"/>', deleted)
      case 'footnote':
        this.notes.push(node)
        return this.textRun(
          String(this.notes.length),
          '<w:vertAlign w:val="superscript"/>',
          deleted,
        )
      default:
        return ''
    }
  }

  private runProperties(marks: readonly Mark[], linked: boolean): string {
    let properties = linked ? '<w:rStyle w:val="Hyperlink"/>' : ''
    const names = new Set(marks.map((mark) => mark.type.name))
    if (names.has('code') && !linked) properties += '<w:rStyle w:val="CodeChar"/>'
    const font = wordFont(marks.find((mark) => mark.type.name === 'fontFamily')?.attrs.family)
    if (font) properties += `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`
    if (names.has('bold')) properties += '<w:b/>'
    if (names.has('italic')) properties += '<w:i/>'
    if (names.has('strike')) properties += '<w:strike/>'
    const color = hexColor(marks.find((mark) => mark.type.name === 'textColor')?.attrs.color)
    if (color) properties += `<w:color w:val="${color}"/>`
    const size = halfPoints(marks.find((mark) => mark.type.name === 'fontSize')?.attrs.size)
    if (size !== null) properties += `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`
    if (names.has('underline')) properties += '<w:u w:val="single"/>'
    const fill = hexColor(marks.find((mark) => mark.type.name === 'highlight')?.attrs.color)
    if (names.has('highlight')) {
      properties += `<w:shd w:val="clear" w:color="auto" w:fill="${fill ?? 'FFFF00'}"/>`
    }
    if (names.has('superscript')) properties += '<w:vertAlign w:val="superscript"/>'
    else if (names.has('subscript')) properties += '<w:vertAlign w:val="subscript"/>'
    return properties
  }

  private textRun(text: string, properties: string, deleted = false): string {
    const tag = deleted ? 'w:delText' : 'w:t'
    const parts = text.split('\t')
    const body = parts
      .map((part) => (part ? `<${tag} xml:space="preserve">${escapeXml(part)}</${tag}>` : ''))
      .join('<w:tab/>')
    return body ? `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}${body}</w:r>` : ''
  }

  private linkParagraphContent(href: string | null, text: string): string {
    const label = text || href || ''
    if (!href) return this.textRun(label, '')
    const id = this.relationship('hyperlink', href, true)
    return `<w:hyperlink r:id="${id}">${this.textRun(label, '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`
  }

  private embed(node: ProseMirrorNode): string {
    const provider = String(node.attrs.provider)
    const watch = Object.hasOwn(WATCH_URLS, provider) ? WATCH_URLS[provider] : undefined
    const href = watch && typeof node.attrs.id === 'string' ? cleanLink(watch(node.attrs.id)) : null
    return this.linkParagraphContent(href, String(node.attrs.title ?? ''))
  }

  private async loadImage(src: string): Promise<Uint8Array | null> {
    if (src.startsWith('data:')) return decodeDataUrl(src)
    if (!this.options.fetchImages || !/^https:\/\//i.test(src)) return null
    const signal = combinedSignal(this.options.signal, this.limits.timeout)
    try {
      const response = await fetch(src, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
        redirect: 'follow',
        signal,
      })
      if (!response.ok || !/^https:\/\//i.test(response.url || src)) return null
      return await readLimited(response, this.limits.imageBytes)
    } catch {
      if (this.options.signal?.aborted) throw this.options.signal.reason
      return null
    }
  }

  private async embedImage(node: ProseMirrorNode): Promise<EmbeddedImage | null> {
    if (this.imageAttempts >= this.limits.images) return null
    this.imageAttempts += 1
    const src = typeof node.attrs.src === 'string' ? node.attrs.src : ''
    let bytes = await this.loadImage(src)
    if (!bytes || bytes.length > this.limits.imageBytes) return null
    let type = sniffImageType(bytes)
    const measured = imageSize(bytes)
    if (
      type &&
      CONVERTIBLE.has(type) &&
      measured &&
      measured.width * measured.height <= MAX_CONVERT_PIXELS
    ) {
      bytes = await toPng(bytes, type)
      type = bytes ? 'image/png' : null
    }
    if (!bytes || !type || !EMBEDDABLE.has(type)) return null
    const natural = imageSize(bytes)
    let width = positiveInt(node.attrs.width) ?? natural?.width ?? MAX_IMAGE_PIXELS
    let height =
      positiveInt(node.attrs.height) ??
      (natural ? Math.round((natural.height * width) / natural.width) : Math.round(width * 0.75))
    if (width > MAX_IMAGE_PIXELS) {
      height = Math.max(1, Math.round((height * MAX_IMAGE_PIXELS) / width))
      width = MAX_IMAGE_PIXELS
    }
    this.imageCount += 1
    return { bytes, type, width, height: Math.min(MAX_DIMENSION, Math.max(1, height)) }
  }

  private async image(node: ProseMirrorNode): Promise<string> {
    const image = await this.embedImage(node)
    const alt = String(node.attrs.alt ?? '')
    if (!image) {
      const src = typeof node.attrs.src === 'string' ? cleanLink(node.attrs.src) : null
      return this.linkParagraphContent(src, alt)
    }
    const name = `image${this.imageCount}.${IMAGE_EXTENSIONS[image.type]}`
    this.media[`word/media/${name}`] = [image.bytes, { level: 0 }]
    const id = this.relationship('image', `media/${name}`)
    this.drawingCount += 1
    const cx = image.width * EMU_PER_PIXEL
    const cy = image.height * EMU_PER_PIXEL
    const number = this.drawingCount
    const href = typeof node.attrs.href === 'string' ? cleanLink(node.attrs.href) : null
    const run = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${number}" name="Picture ${number}" descr="${escapeXml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${number}" name="${name}" descr="${escapeXml(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    if (!href) return run
    return `<w:hyperlink r:id="${this.relationship('hyperlink', href, true)}">${run}</w:hyperlink>`
  }

  private async figure(node: ProseMirrorNode): Promise<string> {
    const align = node.attrs.align
    const justify = align === 'center' || align === 'right' ? `<w:jc w:val="${align}"/>` : ''
    const image = `<w:p>${justify && `<w:pPr>${justify}</w:pPr>`}${await this.image(node)}</w:p>`
    const caption = this.textRun(String(node.attrs.caption ?? ''), '')
    if (!caption) return image
    return `${image}<w:p><w:pPr><w:pStyle w:val="Caption"/>${justify}</w:pPr>${caption}</w:p>`
  }

  private async table(node: ProseMirrorNode): Promise<string> {
    const rows: ProseMirrorNode[] = []
    node.forEach((row) => {
      rows.push(row)
    })
    const pending = new Map<number, { left: number; span: number }>()
    const firstWidths: (number | null)[] = []
    rows[0]?.forEach((cell) => {
      const span = positiveInt(cell.attrs.colspan) ?? 1
      const widths: unknown = cell.attrs.colwidth
      for (let index = 0; index < span; index++) {
        firstWidths.push(Array.isArray(widths) ? positiveInt(widths[index]) : null)
      }
    })
    let rowXml = ''
    let gridColumns = 0
    const outerAlign = this.cellAlign
    const striped = node.attrs.striped === true
    for (const [rowIndex, row] of rows.entries()) {
      let column = 0
      let cellIndex = 0
      let cells = ''
      let header = row.childCount > 0
      const continuation = (): boolean => {
        const merge = pending.get(column)
        if (!merge) return false
        cells += `<w:tc><w:tcPr>${merge.span > 1 ? `<w:gridSpan w:val="${merge.span}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`
        merge.left -= 1
        if (merge.left <= 0) pending.delete(column)
        column += merge.span
        return true
      }
      while (cellIndex < row.childCount) {
        if (continuation()) continue
        const cell = row.child(cellIndex)
        cellIndex += 1
        if (cell.type.name !== 'tableHeader') header = false
        const span = Math.min(63, positiveInt(cell.attrs.colspan) ?? 1)
        const rowspan = positiveInt(cell.attrs.rowspan) ?? 1
        const widths: unknown = cell.attrs.colwidth
        const width = Array.isArray(widths)
          ? widths.reduce((sum: number, value) => sum + (positiveInt(value) ?? 0), 0) *
            TWIPS_PER_PIXEL
          : 0
        let properties = width > 0 ? `<w:tcW w:w="${width}" w:type="dxa"/>` : ''
        if (span > 1) properties += `<w:gridSpan w:val="${span}"/>`
        if (rowspan > 1) {
          properties += '<w:vMerge w:val="restart"/>'
          pending.set(column, { left: rowspan - 1, span })
        }
        const shade = hexColor(cell.attrs.background)
        const stripe =
          striped && rowIndex % 2 === 1 && cell.type.name === 'tableCell' ? STRIPE_FILL : null
        const fill = shade ?? stripe
        if (fill) properties += `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`
        const vertical = cell.attrs.verticalAlign
        if (vertical === 'middle' || vertical === 'bottom') {
          properties += `<w:vAlign w:val="${vertical === 'middle' ? 'center' : vertical}"/>`
        }
        const cellAlign = String(cell.attrs.textAlign)
        this.cellAlign = Object.hasOwn(ALIGNMENTS, cellAlign)
          ? (ALIGNMENTS[cellAlign] ?? null)
          : null
        let content = await this.blocks(cell, 0, false)
        this.cellAlign = outerAlign
        if (!content.endsWith('</w:p>')) content += '<w:p/>'
        cells += `<w:tc>${properties ? `<w:tcPr>${properties}</w:tcPr>` : ''}${content}</w:tc>`
        column += span
      }
      while (pending.has(column)) continuation()
      gridColumns = Math.max(gridColumns, column)
      const rowHeight = positiveInt(row.attrs.height)
      const rowProperties = `${
        rowHeight
          ? `<w:trHeight w:val="${Math.min(MAX_ROW_HEIGHT, rowHeight) * TWIPS_PER_PIXEL}" w:hRule="atLeast"/>`
          : ''
      }${header ? '<w:tblHeader/>' : ''}`
      rowXml += `<w:tr>${rowProperties ? `<w:trPr>${rowProperties}</w:trPr>` : ''}${cells}</w:tr>`
    }
    gridColumns = Math.max(1, gridColumns)
    const fallback = Math.round(PAGE_WIDTH_TWIPS / gridColumns)
    const grid = Array.from({ length: gridColumns }, (_, index) => {
      const width = firstWidths[index]
      return `<w:gridCol w:w="${width ? width * TWIPS_PER_PIXEL : fallback}"/>`
    }).join('')
    const tableWidth =
      node.attrs.width === 'full'
        ? '<w:tblW w:w="5000" w:type="pct"/>'
        : '<w:tblW w:w="0" w:type="auto"/>'
    const tableAlign = node.attrs.align === 'center' ? '<w:jc w:val="center"/>' : ''
    const borders = tableBorders(node.attrs.border, hexColor(node.attrs.borderColor))
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/>${tableWidth}${tableAlign}${borders}<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowXml}</w:tbl>`
  }
}

function cleanAuthor(name: unknown): string {
  let author = ''
  for (const character of String(name ?? '')) {
    if (author.length >= 100) break
    const code = character.codePointAt(0) ?? 0
    author += code < 0x20 || code === 0x7f ? ' ' : character
  }
  return author.trim() || 'viveEditor'
}

function initials(author: string): string {
  return author
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toLocaleUpperCase() ?? '')
    .join('')
}

function stylesXml(): string {
  const heading = (level: number, size: number): string =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`
  return `${DECLARATION}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="56"/></w:rPr></w:style>${heading(1, 40)}${heading(2, 32)}${heading(3, 28)}${heading(4, 24)}${heading(5, 22)}${heading(6, 22)}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="BFBFBF"/></w:pBdr><w:ind w:left="567"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:sz w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="character" w:styleId="CodeChar"><w:name w:val="Code Char"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style></w:styles>`
}

const encoder = new TextEncoder()

export async function exportDocx(source: ExportSource, options: ExportOptions = {}): Promise<Blob> {
  const doc = source.schema.nodeFromJSON(repairContent(source.schema, source.getJSON()))
  doc.check()
  const writer = new Writer(options, cleanLimits(options.limits))
  writer.countComments(doc)
  writer.countBreaks(doc)
  const body = (await writer.blocks(doc, 0, false)) + writer.closeComments() + writer.notesXml()
  options.signal?.throwIfAborted()
  const title = escapeXml((options.title ?? '').trim().slice(0, 255))
  const files: Zippable = {
    '[Content_Types].xml': encoder.encode(
      `${DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${writer.hasComments ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/>' : ''}</Types>`,
    ),
    '_rels/.rels': encoder.encode(
      `${DECLARATION}<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ),
    'docProps/core.xml': encoder.encode(
      `${DECLARATION}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${title ? `<dc:title>${title}</dc:title>` : ''}</cp:coreProperties>`,
    ),
    'word/document.xml': encoder.encode(
      `${DECLARATION}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1273" w:bottom="1440" w:left="1273" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    ),
    'word/styles.xml': encoder.encode(stylesXml()),
    'word/numbering.xml': encoder.encode(writer.numberingXml()),
    'word/_rels/document.xml.rels': encoder.encode(writer.relationshipsXml()),
    ...writer.media,
  }
  if (writer.hasComments) {
    files['word/comments.xml'] = encoder.encode(writer.commentsXml())
    files['word/commentsExtended.xml'] = encoder.encode(writer.commentsExtendedXml())
  }
  return new Blob([zipSync(files) as BlobPart], { type: DOCX_MIME })
}
