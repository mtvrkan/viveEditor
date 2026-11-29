import {
  type DefaultTreeAdapterMap,
  html,
  Parser,
  serialize,
  defaultTreeAdapter as tree,
} from 'parse5'
import { cleanEmbed, embedWatchUrl, iframeAttributes, wrapperAttributes } from './embed.js'
import { guardedTreeAdapter, hasCrowdedTag } from './guard.js'
import { VIVE_PROFILE } from './profile.js'
import {
  byteLength,
  cleanColWidth,
  cleanHref,
  cleanImageSrc,
  cleanInteger,
  cleanLanguage,
  cleanLatex,
  cleanMentionLabel,
  cleanStyle,
  cleanText,
  DEFAULT_FONT_FAMILIES,
  type FontFamilies,
  fontFamilyMap,
  type ImagePolicy,
  isAuthorId,
  isAuthorName,
  isChangeId,
  isChangeTime,
  isCommentId,
  isMentionId,
  lowerAscii,
  takeCodePoints,
  trimAscii,
} from './values.js'

type Element = DefaultTreeAdapterMap['element']
type ParentNode = DefaultTreeAdapterMap['parentNode']

export interface SanitizeOptions {
  embeds?: boolean
  allowBase64?: boolean
  allowRelativeImages?: boolean
  maxBytes?: number
  maxTags?: number
  fontFamilies?: readonly string[]
  comments?: 'strip' | 'keep'
  suggestions?: 'reject' | 'accept' | 'keep'
}

export type SanitizeErrorCode = 'TOO_LARGE' | 'TOO_COMPLEX'

export class SanitizeError extends Error {
  readonly code: SanitizeErrorCode

  constructor(code: SanitizeErrorCode, message: string) {
    super(message)
    this.name = 'SanitizeError'
    this.code = code
  }
}

interface Context {
  parent: string
  taskList: boolean
  taskItem: boolean
  inLink: boolean
  inScript: boolean
  inFontSize: boolean
  footnote: { left: number } | null
}

interface Settings {
  embeds: boolean
  comments: boolean
  suggestions: 'reject' | 'accept' | 'keep'
  image: ImagePolicy
  fonts: FontFamilies
}

const { limits } = VIVE_PROFILE
const DROP = new Set(VIVE_PROFILE.dropWithContent)
const FOOTNOTE_ELEMENTS = new Set(VIVE_PROFILE.footnoteElements)
const BREAK_BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const ROOT: Context = {
  parent: '',
  taskList: false,
  taskItem: false,
  inLink: false,
  inScript: false,
  inFontSize: false,
  footnote: null,
}
const BODY = tree.createElement('body', html.NS.HTML, [])

function attributesOf(element: Element): Map<string, string> {
  const result = new Map<string, string>()
  for (const attribute of element.attrs) {
    const max =
      element.tagName === 'img' && attribute.name === 'src'
        ? limits.maxImageSrcLength
        : limits.maxAttributeLength
    if (attribute.namespace || byteLength(attribute.value) > max) continue
    if (!result.has(attribute.name)) result.set(attribute.name, attribute.value)
  }
  return result
}

function append(target: ParentNode, tag: string, attributes: [string, string][]): Element {
  const element = tree.createElement(
    tag,
    html.NS.HTML,
    attributes.map(([name, value]) => ({ name, value })),
  )
  tree.appendChild(target, element)
  return element
}

function styleOf(
  tag: string,
  source: Map<string, string>,
  fonts: FontFamilies,
  without: string | null = null,
): [string, string][] {
  const allowed = VIVE_PROFILE.elements[tag]?.styles?.filter((style) => style !== without)
  const style = source.get('style')
  if (!allowed || style === undefined) return []
  const clean = cleanStyle(style, allowed, fonts)
  return clean === null ? [] : [['style', clean]]
}

function hasStyle(attributes: [string, string][] | null, property: string): boolean {
  return (
    attributes?.some(([name, value]) => name === 'style' && value.includes(`${property}:`)) ?? false
  )
}

function textAttribute(source: Map<string, string>, name: string): [string, string][] {
  const value = source.get(name)
  return value === undefined ? [] : [[name, cleanText(value)]]
}

function linkAttributes(source: Map<string, string>): [string, string][] {
  const result: [string, string][] = [['rel', VIVE_PROFILE.linkRel]]
  const href = source.get('href')
  const clean = href === undefined ? null : cleanHref(href)
  if (clean !== null) result.push(['href', clean])
  result.push(...textAttribute(source, 'title'))
  if (source.get('target') === '_blank') result.push(['target', '_blank'])
  return result
}

function imageAttributes(
  source: Map<string, string>,
  policy: ImagePolicy,
): [string, string][] | null {
  const raw = source.get('src')
  const src = raw === undefined ? null : cleanImageSrc(raw, policy)
  if (src === null) return null
  const result: [string, string][] = [['src', src]]
  result.push(...textAttribute(source, 'alt'), ...textAttribute(source, 'title'))
  for (const name of ['width', 'height']) {
    const size = cleanInteger(source.get(name), 1, limits.maxImageSize)
    if (size !== null) result.push([name, String(size)])
  }
  const { loading, decoding, referrerpolicy } = VIVE_PROFILE.image
  result.push(['loading', loading], ['decoding', decoding], ['referrerpolicy', referrerpolicy])
  return result
}

function cellAttributes(
  tag: string,
  source: Map<string, string>,
  fonts: FontFamilies,
): [string, string][] {
  const result: [string, string][] = []
  for (const name of ['colspan', 'rowspan']) {
    const span = cleanInteger(source.get(name), 2, limits.maxSpan)
    if (span !== null) result.push([name, String(span)])
  }
  const widths = cleanColWidth(source.get('data-colwidth'))
  if (widths !== null) result.push(['data-colwidth', widths])
  result.push(...styleOf(tag, source, fonts))
  return result
}

function enumAttribute(
  source: Map<string, string>,
  name: string,
  allowed: readonly string[],
): [string, string][] {
  const value = lowerAscii(trimAscii(source.get(name) ?? ''))
  return allowed.includes(value) ? [[name, value]] : []
}

function tableAttributes(source: Map<string, string>, fonts: FontFamilies): [string, string][] {
  const width = enumAttribute(source, 'data-width', VIVE_PROFILE.tableWidths)
  const striped = lowerAscii(trimAscii(source.get('data-striped') ?? '')) === 'true'
  return [
    ...width,
    ...enumAttribute(source, 'data-align', VIVE_PROFILE.tableAlign),
    ...enumAttribute(source, 'data-border', VIVE_PROFILE.tableBorders),
    ...(striped ? ([['data-striped', 'true']] as [string, string][]) : []),
    ...styleOf('table', source, fonts, width.length > 0 ? 'width' : null),
  ]
}

function embed(source: Map<string, string>, node: Element, target: ParentNode): void {
  const data = cleanEmbed(source)
  if (!data) return
  const wrapper = append(target, 'div', wrapperAttributes(data))
  const facade = node.childNodes.some((child) => tree.isElementNode(child) && child.tagName === 'a')
  if (facade) {
    const link = append(wrapper, 'a', [
      ['href', embedWatchUrl(data)],
      ['rel', 'noopener noreferrer'],
    ])
    tree.insertText(link, data.title ?? data.rule.label)
  } else {
    append(wrapper, 'iframe', iframeAttributes(data))
  }
}

function insertText(target: ParentNode, value: string, context: Context): void {
  const text = context.footnote ? takeCodePoints(value, context.footnote) : value
  if (text) tree.insertText(target, text)
}

function textOf(node: ParentNode, depth: number): string {
  let text = ''
  for (const child of node.childNodes) {
    if (tree.isTextNode(child)) text += child.value
    else if (
      tree.isElementNode(child) &&
      depth < limits.maxDepth &&
      child.namespaceURI === html.NS.HTML &&
      !DROP.has(child.tagName)
    ) {
      text += textOf(child, depth + 1)
    }
  }
  return text
}

function mention(
  id: string,
  node: Element,
  target: ParentNode,
  depth: number,
  context: Context,
): void {
  const text = textOf(node, depth)
  if (context.inLink || context.footnote || !isMentionId(id)) {
    insertText(target, text, context)
    return
  }
  const created = append(target, 'span', [
    ['class', VIVE_PROFILE.mentionClass],
    ['data-mention', id],
  ])
  tree.insertText(created, `@${cleanMentionLabel(text) || id}`)
}

function math(
  tag: 'span' | 'div',
  node: Element,
  target: ParentNode,
  depth: number,
  context: Context,
): void {
  const text = textOf(node, depth)
  const latex = context.inLink || context.footnote ? null : cleanLatex(text)
  if (latex === null) {
    insertText(target, text, context)
    return
  }
  const created = append(target, tag, [['data-math', tag === 'span' ? 'inline' : 'block']])
  tree.insertText(created, latex)
}

function footnote(
  node: Element,
  target: ParentNode,
  depth: number,
  context: Context,
  settings: Settings,
): void {
  if (context.inLink || context.footnote) {
    walk(node, target, depth, context, settings)
    return
  }
  const created = append(target, 'sup', [['data-footnote', '']])
  const inner: Context = {
    ...ROOT,
    parent: 'sup',
    footnote: { left: limits.maxFootnoteLength },
  }
  walk(node, created, depth, inner, settings)
}

function changeAttributes(source: Map<string, string>): [string, string][] | null {
  const id = source.get('data-vive-change') ?? ''
  const author = source.get('data-author') ?? ''
  const name = source.get('data-name') ?? ''
  const time = source.get('data-time') ?? ''
  return isChangeId(id) && isAuthorId(author) && isAuthorName(name) && isChangeTime(time)
    ? [
        ['data-vive-change', id],
        ['data-author', author],
        ['data-name', name],
        ['data-time', time],
      ]
    : null
}

function breakAttributes(source: Map<string, string>): [string, string][] {
  const kind = source.get('data-vive-break')
  const change = kind === 'insert' || kind === 'delete' ? changeAttributes(source) : null
  return change ? [['data-vive-break', kind as string], ...change] : []
}

function suggestion(
  tag: string,
  source: Map<string, string>,
  node: Element,
  target: ParentNode,
  depth: number,
  context: Context,
  settings: Settings,
): void {
  const change =
    settings.suggestions === 'keep' && !context.footnote ? changeAttributes(source) : null
  if (change) {
    const created = append(target, tag, change)
    walk(
      node,
      created,
      depth,
      { ...context, parent: tag, taskList: false, taskItem: false },
      settings,
    )
    return
  }
  if ((tag === 'ins') === (settings.suggestions === 'accept' && !context.footnote)) {
    walk(node, target, depth, context, settings)
  }
}

function walk(
  source: ParentNode,
  target: ParentNode,
  depth: number,
  context: Context,
  settings: Settings,
): void {
  for (const child of source.childNodes) {
    if (tree.isTextNode(child)) insertText(target, child.value, context)
    else if (tree.isElementNode(child)) element(child, target, depth + 1, context, settings)
  }
}

function element(
  node: Element,
  target: ParentNode,
  depth: number,
  context: Context,
  settings: Settings,
): void {
  if (depth > limits.maxDepth || node.namespaceURI !== html.NS.HTML) return
  const tag = node.tagName
  if (DROP.has(tag)) return
  const source = attributesOf(node)
  if ((tag === 'ins' || tag === 'del') && source.has('data-vive-change')) {
    suggestion(tag, source, node, target, depth, context, settings)
    return
  }
  if (context.footnote && !FOOTNOTE_ELEMENTS.has(tag)) {
    walk(node, target, depth, context, settings)
    return
  }
  const mentionId = source.get('data-mention')
  if (
    tag === 'span' &&
    mentionId !== undefined &&
    source.get('class') === VIVE_PROFILE.mentionClass
  ) {
    mention(mentionId, node, target, depth, context)
    return
  }
  const mathType = source.get('data-math')
  if ((tag === 'span' && mathType === 'inline') || (tag === 'div' && mathType === 'block')) {
    math(tag, node, target, depth, context)
    return
  }
  if (tag === 'sup' && source.has('data-footnote')) {
    footnote(node, target, depth, context, settings)
    return
  }
  const next: Context = {
    parent: tag,
    taskList: false,
    taskItem: false,
    inLink: context.inLink || tag === 'a',
    inScript: context.inScript,
    inFontSize: context.inFontSize,
    footnote: context.footnote,
  }
  let attributes: [string, string][] | null = null

  switch (tag) {
    case 'div':
      if (source.get('class') === 'vive-embed' && source.has('data-embed')) {
        if (settings.embeds) embed(source, node, target)
        return
      }
      if (source.has('data-embed-invalid')) return
      attributes = context.taskItem ? [] : null
      break
    case 'input':
      if (!context.taskItem || source.get('type') !== 'checkbox') return
      append(target, 'input', [
        ['type', 'checkbox'],
        ['disabled', ''],
        ...(source.has('checked') ? ([['checked', '']] as [string, string][]) : []),
      ])
      return
    case 'ul':
      next.taskList = source.get('data-type') === 'taskList'
      attributes = next.taskList
        ? [['data-type', 'taskList']]
        : styleOf('ul', source, settings.fonts)
      break
    case 'li':
      next.taskItem = context.taskList && source.get('data-type') === 'taskItem'
      attributes = next.taskItem
        ? [
            ['data-type', 'taskItem'],
            ['data-checked', source.get('data-checked') === 'true' ? 'true' : 'false'],
          ]
        : []
      break
    case 'ol': {
      const start = cleanInteger(source.get('start'), 0, limits.maxListStart)
      const type = trimAscii(source.get('type') ?? '')
      attributes = [
        ...(start !== null && start !== 1
          ? ([['start', String(start)]] as [string, string][])
          : []),
        ...(VIVE_PROFILE.orderedListTypes.includes(type)
          ? ([['type', type]] as [string, string][])
          : []),
      ]
      break
    }
    case 'pre': {
      const language = cleanLanguage(source.get('data-language'))
      attributes = language ? [['data-language', language]] : []
      break
    }
    case 'code': {
      const match = /^language-(.+)$/.exec(source.get('class') ?? '')
      const language = context.parent === 'pre' ? cleanLanguage(match?.[1]) : null
      attributes = language ? [['class', `language-${language}`]] : []
      break
    }
    case 'a':
      attributes = context.inLink ? null : linkAttributes(source)
      break
    case 'sup':
    case 'sub':
      attributes = context.inScript ? null : []
      next.inScript = true
      break
    case 'img': {
      const image = imageAttributes(source, settings.image)
      if (image) append(target, 'img', image)
      return
    }
    case 'td':
    case 'th':
      attributes = cellAttributes(tag, source, settings.fonts)
      break
    case 'table':
      attributes = tableAttributes(source, settings.fonts)
      break
    case 'ins':
    case 'del':
      break
    case 'figure': {
      const align = lowerAscii(source.get('data-align') ?? '')
      attributes = VIVE_PROFILE.imageAlign.includes(align) ? [['data-align', align]] : []
      break
    }
    default:
      attributes = Object.hasOwn(VIVE_PROFILE.elements, tag)
        ? styleOf(tag, source, settings.fonts, context.inFontSize ? 'font-size' : null)
        : null
      next.inFontSize ||= tag === 'span' && hasStyle(attributes, 'font-size')
      if (BREAK_BLOCKS.has(tag) && attributes !== null && settings.suggestions === 'keep') {
        attributes = [...breakAttributes(source), ...attributes]
      }
      if (tag === 'span' && attributes !== null && settings.comments) {
        const comment = source.get('data-vive-comment')
        if (comment !== undefined && isCommentId(comment)) {
          attributes = [['data-vive-comment', comment], ...attributes]
        }
      }
  }

  if (attributes === null) {
    walk(node, target, depth, context, settings)
    return
  }
  const created = append(target, tag, attributes)
  walk(node, created, depth, next, settings)
}

const MAX_ROUNDS = 3

function scrub(input: string): string {
  return input.toWellFormed().replaceAll('\0', '')
}

function tooComplex(): never {
  throw new SanitizeError(
    'TOO_COMPLEX',
    'HTML has too many attributes, elements or nesting levels.',
  )
}

function tagCount(input: string): number {
  let count = 0
  for (let index = input.indexOf('<'); index !== -1; index = input.indexOf('<', index + 1)) count++
  return count
}

const TEMPLATE = /<template(?:[\t\n\f\r />]|$)/i
const START_TAG = /<[A-Za-z]/g

function startTagCount(input: string): number {
  return input.match(START_TAG)?.length ?? 0
}

const PARSE_WORK_PER_TAG = 50

type FragmentParser = Parser<DefaultTreeAdapterMap>

function countParseWork(parser: FragmentParser, budget: number): void {
  let work = 0
  const charge = (): void => {
    work += parser.openElements.stackTop + 1
    if (work > budget) tooComplex()
  }
  const onStartTag = parser.onStartTag.bind(parser)
  const onEndTag = parser.onEndTag.bind(parser)
  parser.onStartTag = (token) => {
    charge()
    onStartTag(token)
  }
  parser.onEndTag = (token) => {
    charge()
    onEndTag(token)
  }
}

function cleanOnce(input: string, settings: Settings, maxTags: number): string {
  if (hasCrowdedTag(input, limits.maxAttributes)) tooComplex()
  const treeAdapter = guardedTreeAdapter(
    Math.min(tagCount(input), maxTags) + limits.maxExtraElements,
    limits.maxNesting,
    tooComplex,
  )
  const parser = Parser.getFragmentParser(BODY, { scriptingEnabled: false, treeAdapter })
  countParseWork(parser, Math.max(maxTags, limits.maxTags) * PARSE_WORK_PER_TAG)
  parser.tokenizer.write(input, true)
  const root = treeAdapter.getFirstChild(parser.document)
  const output = tree.createDocumentFragment()
  if (root && tree.isElementNode(root)) walk(root, output, 0, ROOT, settings)
  return serialize(output)
}

export function sanitizeHtml(input: string, options: SanitizeOptions = {}): string {
  if (typeof input !== 'string') return ''
  const maxBytes = options.maxBytes ?? limits.maxBytes
  if (byteLength(input) > maxBytes) {
    throw new SanitizeError('TOO_LARGE', `HTML is larger than ${maxBytes} bytes.`)
  }
  const settings: Settings = {
    embeds: options.embeds === true,
    comments: options.comments === 'keep',
    suggestions:
      options.suggestions === 'accept' || options.suggestions === 'keep'
        ? options.suggestions
        : 'reject',
    image: {
      allowBase64: options.allowBase64 === true,
      allowRelative: options.allowRelativeImages === true,
    },
    fonts:
      options.fontFamilies === undefined
        ? DEFAULT_FONT_FAMILIES
        : fontFamilyMap(options.fontFamilies),
  }
  const html = scrub(input)
  const maxTags = options.maxTags ?? limits.maxTags
  if (TEMPLATE.test(html)) tooComplex()
  if (startTagCount(html) > maxTags) {
    throw new SanitizeError('TOO_COMPLEX', `HTML has more than ${maxTags} tags.`)
  }
  let clean = cleanOnce(html, settings, maxTags)
  for (let round = 1; round < MAX_ROUNDS; round++) {
    const again = cleanOnce(clean, settings, maxTags)
    if (again === clean) break
    clean = again
  }
  return clean
}
