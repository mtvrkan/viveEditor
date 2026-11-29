import {
  attributeValidator,
  cleanAttribute,
  defineExtension,
  type Extension,
  limitDepth,
  normalizeColor,
  nullOr,
} from '@viveeditor/core'
import type { DOMOutputSpec, NodeSpec, Node as ProseMirrorNode, Schema } from 'prosemirror-model'
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from 'prosemirror-state'
import {
  addColumnAfter,
  addColumnBefore,
  addRow,
  addRowAfter,
  addRowBefore,
  CellSelection,
  columnResizing,
  columnResizingPluginKey,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  mergeCells,
  selectedRect,
  selectionCell,
  splitCell,
  TableMap,
  TableView,
  tableEditing,
  tableNodes,
  tableNodeTypes,
  toggleHeaderColumn,
  toggleHeaderRow,
  updateColumnsOnResize,
} from 'prosemirror-tables'
import {
  Decoration,
  DecorationSet,
  type EditorView,
  type ViewMutationRecord,
} from 'prosemirror-view'

export interface TableOptions {
  resizable: boolean
  cellMinWidth: number
  maxSize: number
}

export type CellVerticalAlign = 'middle' | 'bottom'

export type CellTextAlign = 'center' | 'right' | 'justify'

export interface CellStyle {
  background: string | null
  verticalAlign: CellVerticalAlign | null
  textAlign: CellTextAlign | null
}

export type TableWidth = 'full'

export type TableAlign = 'center'

export type TableBorder = 'rows' | 'none'

export interface TableStyle {
  width: TableWidth | null
  align: TableAlign | null
  border: TableBorder | null
  striped: boolean
  borderColor: string | null
}

export interface InsertTableOptions {
  rows?: number
  cols?: number
  headerRow?: boolean
}

declare module '@viveeditor/core' {
  interface CommandRegistry {
    insertTable: (options?: InsertTableOptions) => Command
    deleteTable: () => Command
    addRowBefore: () => Command
    addRowAfter: () => Command
    deleteRow: () => Command
    addColumnBefore: () => Command
    addColumnAfter: () => Command
    deleteColumn: () => Command
    mergeCells: () => Command
    splitCell: () => Command
    toggleHeaderRow: () => Command
    toggleHeaderColumn: () => Command
    resizeColumn: (delta: number) => Command
    setRowHeight: (height: number | null) => Command
    resizeRow: (delta: number) => Command
    setCellBackground: (color: string | null) => Command
    setCellVerticalAlign: (align: CellVerticalAlign | null) => Command
    setCellTextAlign: (align: CellTextAlign | null) => Command
    setTableWidth: (width: TableWidth | null) => Command
    setTableAlign: (align: TableAlign | null) => Command
    setTableBorder: (border: TableBorder | null) => Command
    setTableStriped: (striped: boolean) => Command
    setTableBorderColor: (color: string | null) => Command
    selectRow: () => Command
    selectColumn: () => Command
    selectTable: () => Command
    distributeColumns: () => Command
  }
  interface QueryRegistry {
    inTable: () => boolean
    cellStyle: () => CellStyle | null
    tableStyle: () => TableStyle | null
    rowHeight: () => number | null
  }
}

const FALLBACK_WIDTH = 120
const FALLBACK_HEIGHT = 32
const MIN_ROW_HEIGHT = 24
const MAX_ROW_HEIGHT = 2000
const MAX_SPAN = 100
const MAX_COLUMN_WIDTH = 99999
const ROW_HANDLE = 4
const COLUMN_HANDLE = 5
const PIXELS = /^(\d+(?:\.\d+)?)px$/
const VERTICAL: readonly unknown[] = ['middle', 'bottom']
const TEXT_ALIGN: readonly unknown[] = ['center', 'right', 'justify']
const BORDERS: readonly unknown[] = ['rows', 'none']
const PLAIN = new Set(['#ffffff', 'white'])
const BORDER_COLOR = '--vive-table-border-color'
const BORDER_COLOR_DECLARATION = /--vive-table-border-color\s*:\s*([^;]*)/i

function cellBackground(value: unknown): string | null {
  const color = normalizeColor(value)
  return color && !PLAIN.has(color) ? color : null
}

function cellVertical(value: unknown): CellVerticalAlign | null {
  return VERTICAL.includes(value) ? (value as CellVerticalAlign) : null
}

function cellTextAlign(value: unknown): CellTextAlign | null {
  const align = typeof value === 'string' ? value.trim().toLowerCase() : value
  return TEXT_ALIGN.includes(align) ? (align as CellTextAlign) : null
}

function rowHeightOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, Math.round(value)))
}

function parseRowHeight(dom: HTMLElement): number | null {
  const pixels = PIXELS.exec(dom.style.height.trim())
  return pixels ? rowHeightOf(Number(pixels[1])) : null
}

function renderRow(node: ProseMirrorNode): DOMOutputSpec {
  const height = rowHeightOf(node.attrs.height)
  return height ? ['tr', { style: `height: ${height}px` }, 0] : ['tr', 0]
}

function tableBorder(value: unknown): TableBorder | null {
  return BORDERS.includes(value) ? (value as TableBorder) : null
}

function tableStyleOf(node: ProseMirrorNode): TableStyle {
  return {
    width: node.attrs.width === 'full' ? 'full' : null,
    align: node.attrs.align === 'center' ? 'center' : null,
    border: tableBorder(node.attrs.border),
    striped: node.attrs.striped === true,
    borderColor: normalizeColor(node.attrs.borderColor),
  }
}

function addStyle(attrs: Record<string, unknown>, declaration: string): void {
  attrs.style = typeof attrs.style === 'string' ? `${attrs.style}; ${declaration}` : declaration
}

const valid = (accepts: (value: unknown) => boolean, what: string) =>
  attributeValidator(nullOr(accepts), `table ${what}`)

function spanOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_SPAN
    ? value
    : null
}

const isColumnWidth = (width: unknown): boolean =>
  typeof width === 'number' && Number.isFinite(width) && width >= 0 && width <= MAX_COLUMN_WIDTH

function columnWidthsOf(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_SPAN) return null
  return value.every(isColumnWidth) ? value : null
}

const CELL_ATTRIBUTES = {
  textAlign: {
    ...cleanAttribute(cellTextAlign, 'table cell alignment', null),
    getFromDOM: (dom: HTMLElement) =>
      cellTextAlign(dom.style.textAlign || dom.getAttribute('align')),
    setDOMAttr: (value: unknown, attrs: Record<string, unknown>) => {
      const align = cellTextAlign(value)
      if (align) addStyle(attrs, `text-align: ${align}`)
    },
  },
  background: {
    ...cleanAttribute(cellBackground, 'table cell background', null),
    getFromDOM: (dom: HTMLElement) => cellBackground(dom.style.backgroundColor),
    setDOMAttr: (value: unknown, attrs: Record<string, unknown>) => {
      const color = cellBackground(value)
      if (color) addStyle(attrs, `background-color: ${color}`)
    },
  },
  verticalAlign: {
    ...cleanAttribute(cellVertical, 'table cell vertical alignment', null),
    getFromDOM: (dom: HTMLElement) =>
      cellVertical(dom.style.verticalAlign || dom.getAttribute('valign')),
    setDOMAttr: (value: unknown, attrs: Record<string, unknown>) => {
      const align = cellVertical(value)
      if (align) addStyle(attrs, `vertical-align: ${align}`)
    },
  },
}

function setCellStyle(name: keyof CellStyle, value: string | null): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false
    const cells: Array<{ node: ProseMirrorNode; position: number }> = []
    const { selection } = state
    if (selection instanceof CellSelection) {
      selection.forEachCell((node, position) => {
        cells.push({ node, position })
      })
    } else {
      const $cell = selectionCell(state)
      if ($cell.nodeAfter) cells.push({ node: $cell.nodeAfter, position: $cell.pos })
    }
    const changed = cells.filter(({ node }) => node.attrs[name] !== value)
    if (changed.length === 0) return false
    if (dispatch) {
      const transaction = state.tr
      for (const { node, position } of changed) {
        transaction.setNodeMarkup(position, undefined, { ...node.attrs, [name]: value })
      }
      dispatch(transaction)
    }
    return true
  }
}

function count(value: unknown, fallback: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? Math.min(value, max)
    : fallback
}

function columnWidths(table: ProseMirrorNode): Array<number | null> {
  const widths: Array<number | null> = []
  table.firstChild?.forEach((cell) => {
    const colwidth: unknown = cell.attrs.colwidth
    for (let index = 0; index < Number(cell.attrs.colspan); index++) {
      const width = Array.isArray(colwidth) ? colwidth[index] : null
      widths.push(typeof width === 'number' && width > 0 ? Math.round(width) : null)
    }
  })
  return widths
}

function tableAttributes(style: TableStyle): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (style.width) attrs['data-width'] = style.width
  if (style.align) attrs['data-align'] = style.align
  if (style.border) attrs['data-border'] = style.border
  if (style.striped) attrs['data-striped'] = 'true'
  return attrs
}

function parseTable(dom: HTMLElement): Record<string, unknown> {
  const declaration = BORDER_COLOR_DECLARATION.exec(dom.getAttribute('style') ?? '')
  return {
    width: dom.getAttribute('data-width') === 'full' ? 'full' : null,
    align: dom.getAttribute('data-align') === 'center' ? 'center' : null,
    border: tableBorder(dom.getAttribute('data-border')),
    striped: dom.getAttribute('data-striped') === 'true',
    borderColor: normalizeColor(declaration?.[1]),
  }
}

function renderTable(node: ProseMirrorNode, cellMinWidth: number): DOMOutputSpec {
  const style = tableStyleOf(node)
  const attrs: Record<string, string> = tableAttributes(style)
  const widths = columnWidths(node)
  const sized = !widths.every((width) => width === null)
  const declarations: string[] = []
  if (sized) {
    const total = widths.reduce<number>((sum, width) => sum + (width ?? cellMinWidth), 0)
    const property = widths.includes(null) || style.width === 'full' ? 'min-width' : 'width'
    declarations.push(`${property}: ${total}px`)
  }
  if (style.borderColor) declarations.push(`${BORDER_COLOR}: ${style.borderColor}`)
  if (declarations.length > 0) attrs.style = declarations.join('; ')
  if (!sized) return ['table', attrs, ['tbody', 0]]
  return [
    'table',
    attrs,
    ['colgroup', ...widths.map((width) => ['col', width ? { style: `width: ${width}px` } : {}])],
    ['tbody', 0],
  ]
}

function syncTable(table: HTMLTableElement, node: ProseMirrorNode): void {
  const style = tableStyleOf(node)
  const attrs = tableAttributes(style)
  for (const name of ['data-width', 'data-align', 'data-border', 'data-striped']) {
    const value = attrs[name]
    if (value === undefined) table.removeAttribute(name)
    else if (table.getAttribute(name) !== value) table.setAttribute(name, value)
  }
  if (style.borderColor) table.style.setProperty(BORDER_COLOR, style.borderColor)
  else table.style.removeProperty(BORDER_COLOR)
  if (style.width === 'full' && table.style.width) {
    table.style.minWidth = table.style.width
    table.style.width = ''
  }
}

const inGripLayer = (node: Node): boolean =>
  node instanceof Element && node.closest('.table-touch-grips') !== null

class StyledTableView extends TableView {
  constructor(node: ProseMirrorNode, cellMinWidth: number) {
    super(node, cellMinWidth)
    syncTable(this.table, node)
  }

  override update(node: ProseMirrorNode): boolean {
    if (!super.update(node)) return false
    syncTable(this.table, this.node)
    return true
  }

  override ignoreMutation(record: ViewMutationRecord): boolean {
    if (inGripLayer(record.target)) return true
    if (record.type === 'childList' && record.target === this.dom) {
      const nodes = [...record.addedNodes, ...record.removedNodes]
      if (nodes.length > 0 && nodes.every(inGripLayer)) return true
    }
    return super.ignoreMutation(record)
  }
}

function tablePosition(state: EditorState): number | null {
  if (!isInTable(state)) return null
  return selectedRect(state).tableStart - 1
}

function setTableAttr(name: keyof TableStyle, value: unknown): Command {
  return (state, dispatch) => {
    const position = tablePosition(state)
    const table = position === null ? null : state.doc.nodeAt(position)
    if (position === null || !table) return false
    if (dispatch) {
      dispatch(state.tr.setNodeMarkup(position, undefined, { ...table.attrs, [name]: value }))
    }
    return true
  }
}

function selectCells(kind: 'row' | 'column' | 'table'): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false
    if (dispatch) {
      const { selection } = state
      const $anchor =
        selection instanceof CellSelection ? selection.$anchorCell : selectionCell(state)
      const $head = selection instanceof CellSelection ? selection.$headCell : $anchor
      let next: CellSelection
      if (kind === 'row') next = CellSelection.rowSelection($anchor, $head)
      else if (kind === 'column') next = CellSelection.colSelection($anchor, $head)
      else {
        const { map, tableStart } = selectedRect(state)
        const first = map.map[0] ?? 0
        const last = map.map[map.map.length - 1] ?? first
        next = CellSelection.create(state.doc, tableStart + first, tableStart + last)
      }
      dispatch(state.tr.setSelection(next))
    }
    return true
  }
}

function distributeColumns(cellMinWidth: number): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false
    const { map, table, tableStart } = selectedRect(state)
    const widths = columnWidths(table)
    if (widths.every((width) => width === null)) return false
    if (dispatch) {
      const total = widths.reduce<number>((sum, width) => sum + (width ?? cellMinWidth), 0)
      const base = Math.floor(total / map.width)
      const extra = total - base * map.width
      const equal = Array.from({ length: map.width }, (_column, index) =>
        index < extra ? base + 1 : base,
      )
      const transaction = state.tr
      for (const position of new Set(map.map)) {
        const cell = table.nodeAt(position)
        if (!cell) continue
        const { left, right } = map.findCell(position)
        transaction.setNodeMarkup(tableStart + position, undefined, {
          ...cell.attrs,
          colwidth: equal.slice(left, right),
        })
      }
      dispatch(transaction)
    }
    return true
  }
}

function createTable(schema: Schema, rows: number, cols: number, headerRow: boolean) {
  const types = tableNodeTypes(schema)
  const cell = (header: boolean): ProseMirrorNode => {
    const node = (header ? types.header_cell : types.cell).createAndFill()
    if (!node) throw new Error('Table cells must accept an empty paragraph.')
    return node
  }
  const rowNodes = Array.from({ length: rows }, (_row, index) =>
    types.row.create(
      null,
      Array.from({ length: cols }, () => cell(headerRow && index === 0)),
    ),
  )
  return types.table.create(null, rowNodes)
}

function insertTable(schema: Schema, options: InsertTableOptions, max: number): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    if (isInTable(state) || $from.depth === 0) return false
    if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
    const container = $from.node(-1)
    const index = $from.index(-1)
    const tableType = tableNodeTypes(schema).table
    const replace =
      $from.parent.content.size === 0 && container.canReplaceWith(index, index + 1, tableType)
    if (!replace && !container.canReplaceWith(index + 1, index + 1, tableType)) return false
    if (dispatch) {
      const table = createTable(
        schema,
        count(options.rows, 3, max),
        count(options.cols, 3, max),
        options.headerRow ?? true,
      )
      const nodes = [table]
      const paragraph = schema.nodes.paragraph
      if (index + 1 === container.childCount && paragraph) nodes.push(paragraph.create())
      const from = replace ? $from.before() : $from.after()
      const transaction = state.tr.replaceWith(from, replace ? $from.after() : from, nodes)
      transaction.setSelection(TextSelection.create(transaction.doc, from + 4))
      dispatch(transaction.scrollIntoView())
    }
    return true
  }
}

const appendRow: Command = (state, dispatch) => {
  if (!isInTable(state)) return false
  if (dispatch) {
    const rect = selectedRect(state)
    const transaction = addRow(state.tr, rect, rect.map.height)
    const table = transaction.doc.nodeAt(rect.tableStart - 1)
    if (!table) return false
    const map = TableMap.get(table)
    const first = map.map[(map.height - 1) * map.width] ?? 0
    transaction.setSelection(
      TextSelection.near(transaction.doc.resolve(rect.tableStart + first + 1)),
    )
    dispatch(transaction.scrollIntoView())
  }
  return true
}

function columnCells(map: TableMap, column: number): number[] {
  const cells = new Set<number>()
  for (let row = 0; row < map.height; row++) {
    const position = map.map[row * map.width + column]
    if (position !== undefined) cells.add(position)
  }
  return [...cells]
}

function knownColumnWidth(
  table: ProseMirrorNode,
  map: TableMap,
  cells: number[],
  column: number,
): number | undefined {
  return cells
    .map((position) => {
      const colwidth: unknown = table.nodeAt(position)?.attrs.colwidth
      return Array.isArray(colwidth) ? colwidth[column - map.colCount(position)] : null
    })
    .find((width): width is number => typeof width === 'number' && width > 0)
}

function writeColumnWidth(
  transaction: Transaction,
  table: ProseMirrorNode,
  tableStart: number,
  column: number,
  width: number,
): Transaction {
  const map = TableMap.get(table)
  for (const position of columnCells(map, column)) {
    const cell = table.nodeAt(position)
    if (!cell) continue
    const colspan = Number(cell.attrs.colspan)
    const colwidth: unknown = cell.attrs.colwidth
    const widths: number[] = Array.isArray(colwidth)
      ? colwidth.map((value) => (typeof value === 'number' ? value : 0))
      : Array.from({ length: colspan }, () => 0)
    widths[column - map.colCount(position)] = width
    transaction.setNodeMarkup(tableStart + position, undefined, {
      ...cell.attrs,
      colwidth: widths,
    })
  }
  return transaction
}

function resizeColumn(delta: number, cellMinWidth: number): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state) || !Number.isFinite(delta) || delta === 0) return false
    if (!dispatch) return true
    const { map, table, tableStart, left } = selectedRect(state)
    const cells = columnCells(map, left)
    const known = knownColumnWidth(table, map, cells, left)
    const first = cells[0]
    const dom = first === undefined ? null : view?.nodeDOM(tableStart + first)
    const measured = dom instanceof HTMLElement ? dom.offsetWidth : 0
    const width = Math.max(
      cellMinWidth,
      Math.round((known ?? (measured || FALLBACK_WIDTH)) + delta),
    )
    dispatch(writeColumnWidth(state.tr, table, tableStart, left, width))
    return true
  }
}

interface SelectedRow {
  node: ProseMirrorNode
  position: number
}

function selectedRows(state: EditorState): SelectedRow[] {
  if (!isInTable(state)) return []
  const { table, tableStart, top, bottom } = selectedRect(state)
  const rows: SelectedRow[] = []
  table.forEach((node, offset, index) => {
    if (index >= top && index < bottom) rows.push({ node, position: tableStart + offset })
  })
  return rows
}

function setRowHeight(height: number | null): Command {
  return (state, dispatch) => {
    const changed = selectedRows(state).filter(({ node }) => node.attrs.height !== height)
    if (changed.length === 0) return false
    if (dispatch) {
      const transaction = state.tr
      for (const { node, position } of changed) {
        transaction.setNodeMarkup(position, undefined, { ...node.attrs, height })
      }
      dispatch(transaction)
    }
    return true
  }
}

function resizeRow(delta: number): Command {
  return (state, dispatch, view) => {
    const rows = selectedRows(state)
    const first = rows[0]
    if (!first || !Number.isFinite(delta) || delta === 0) return false
    if (!dispatch) return true
    const known = rows
      .map(({ node }) => rowHeightOf(node.attrs.height))
      .find((height): height is number => height !== null)
    const dom = view?.nodeDOM(first.position)
    const measured = dom instanceof HTMLElement ? dom.offsetHeight : 0
    const base = Math.max(known ?? 0, measured || FALLBACK_HEIGHT)
    const height = rowHeightOf(Math.max(MIN_ROW_HEIGHT, base + delta))
    return setRowHeight(height)(state, dispatch)
  }
}

function rowHeight(state: EditorState): number | null {
  const heights = selectedRows(state).map(({ node }) => rowHeightOf(node.attrs.height))
  const first = heights[0] ?? null
  return heights.every((height) => height === first) ? first : null
}

interface RowDrag {
  startY: number
  startHeight: number
  height: number
  moved: boolean
}

interface RowResizeState {
  row: number
  drag: RowDrag | null
}

const rowResizingKey = new PluginKey<RowResizeState>('tableRowResizing')
const IDLE: RowResizeState = { row: -1, drag: null }

function rowAt(state: EditorState, position: number): ProseMirrorNode | null {
  if (position < 0) return null
  const node = state.doc.nodeAt(position)
  return node?.type.spec.tableRole === 'row' ? node : null
}

function rowAtPointer(view: EditorView, event: MouseEvent): number {
  const target = event.target instanceof Element ? event.target.closest('td, th') : null
  if (!(target instanceof HTMLElement) || !view.dom.contains(target)) return -1
  const box = target.getBoundingClientRect()
  if (event.clientX - box.left <= COLUMN_HANDLE || box.right - event.clientX <= COLUMN_HANDLE) {
    return -1
  }
  const below = box.bottom - event.clientY <= ROW_HANDLE
  if (!below && event.clientY - box.top > ROW_HANDLE) return -1
  const $inside = view.state.doc.resolve(view.posAtDOM(target, 0))
  let depth = $inside.depth
  while (depth > 0 && !String($inside.node(depth).type.spec.tableRole).endsWith('cell')) depth--
  if (depth < 2) return -1
  const table = $inside.node(depth - 2)
  const tableStart = $inside.start(depth - 2)
  const rect = TableMap.get(table).findCell($inside.before(depth) - tableStart)
  const index = below ? rect.bottom - 1 : rect.top - 1
  if (index < 0) return -1
  let position = tableStart
  for (let row = 0; row < index; row++) position += table.child(row).nodeSize
  return position
}

function rowDecorations(state: EditorState): DecorationSet {
  const resize = rowResizingKey.getState(state) ?? IDLE
  const row = rowAt(state, resize.row)
  if (!row) return DecorationSet.empty
  const $row = state.doc.resolve(resize.row)
  const table = $row.parent
  const tableStart = $row.start()
  const index = $row.index()
  const map = TableMap.get(table)
  const edge = index === map.height - 1 ? ' row-resize-edge' : ''
  const decorations: Decoration[] = []
  for (const position of new Set(map.map.slice(index * map.width, (index + 1) * map.width))) {
    const cell = table.nodeAt(position)
    if (!cell || map.findCell(position).bottom !== index + 1) continue
    const from = tableStart + position
    decorations.push(
      Decoration.node(from, from + cell.nodeSize, { class: `row-resize-handle${edge}` }),
    )
  }
  if (resize.drag?.moved) {
    decorations.push(
      Decoration.node(resize.row, resize.row + row.nodeSize, {
        class: 'row-resizing',
        style: `--vive-row-height: ${resize.drag.height}px`,
      }),
    )
  }
  return DecorationSet.create(state.doc, decorations)
}

function rowResizing(): Plugin<RowResizeState> {
  let stop: (() => void) | null = null
  const current = (view: EditorView): RowResizeState => rowResizingKey.getState(view.state) ?? IDLE
  const update = (view: EditorView, next: Partial<RowResizeState>): void => {
    view.dispatch(view.state.tr.setMeta(rowResizingKey, { ...current(view), ...next }))
  }
  const startDrag = (view: EditorView, event: MouseEvent, row: number): boolean => {
    const dom = view.nodeDOM(row)
    if (!(dom instanceof HTMLElement)) return false
    const startHeight = dom.getBoundingClientRect().height
    update(view, {
      drag: { startY: event.clientY, startHeight, height: Math.round(startHeight), moved: false },
    })
    const owner = dom.ownerDocument.defaultView ?? window
    const finish = (): void => {
      stop?.()
      const { row: position, drag } = current(view)
      const transaction = view.state.tr.setMeta(rowResizingKey, { row: position, drag: null })
      const node = rowAt(view.state, position)
      if (drag?.moved && node) {
        transaction.setNodeMarkup(position, undefined, {
          ...node.attrs,
          height: rowHeightOf(drag.height),
        })
      }
      view.dispatch(transaction)
    }
    const move = (moveEvent: MouseEvent): void => {
      if (moveEvent.buttons === 0) {
        finish()
        return
      }
      const drag = current(view).drag
      if (!drag) return
      const height = rowHeightOf(drag.startHeight + moveEvent.clientY - drag.startY)
      if (height === null || (height === drag.height && drag.moved)) return
      update(view, { drag: { ...drag, height, moved: true } })
    }
    owner.addEventListener('mousemove', move)
    owner.addEventListener('mouseup', finish)
    stop = () => {
      owner.removeEventListener('mousemove', move)
      owner.removeEventListener('mouseup', finish)
      stop = null
    }
    event.preventDefault()
    return true
  }
  return new Plugin<RowResizeState>({
    key: rowResizingKey,
    state: {
      init: () => IDLE,
      apply: (transaction, previous) => {
        const meta: RowResizeState | undefined = transaction.getMeta(rowResizingKey)
        if (meta) return meta
        if (previous.row < 0 || !transaction.docChanged) return previous
        const mapped = transaction.mapping.mapResult(previous.row, 1)
        return mapped.deleted ? IDLE : { ...previous, row: mapped.pos }
      },
    },
    view: () => ({ destroy: () => stop?.() }),
    props: {
      attributes: (state): Record<string, string> =>
        (rowResizingKey.getState(state)?.row ?? -1) >= 0 ? { class: 'row-resize-cursor' } : {},
      decorations: rowDecorations,
      handleDOMEvents: {
        mousemove: (view, event) => {
          const resize = current(view)
          if (resize.drag) return false
          const column = columnResizingPluginKey.getState(view.state)
          const blocked =
            !view.editable || (column && (column.activeHandle > -1 || column.dragging))
          const row = blocked ? -1 : rowAtPointer(view, event)
          if (row !== resize.row) update(view, { row })
          return false
        },
        mouseleave: (view) => {
          const resize = current(view)
          if (resize.row >= 0 && !resize.drag) update(view, { row: -1 })
          return false
        },
        mousedown: (view, event) => {
          const { row, drag } = current(view)
          if (row < 0 || drag || !view.editable || event.button !== 0) return false
          return startDrag(view, event, row)
        },
        dblclick: (view, event) => {
          const { row } = current(view)
          const node = rowAt(view.state, row)
          if (!node || !view.editable) return false
          event.preventDefault()
          if (node.attrs.height !== null) {
            view.dispatch(
              view.state.tr.setNodeMarkup(row, undefined, { ...node.attrs, height: null }),
            )
          }
          return true
        },
      },
    },
  })
}

const GRIP_LAYER = 'table-touch-grips'
const GRIP_SIZE = 44
const GRIP_SLOP = 4
const SCROLL_SETTLE = 160

type GripAxis = 'column' | 'row'

interface GripTarget {
  table: number
  column: number
  row: number
  first: number
  last: number
}

interface GripDrag {
  axis: GripAxis
  pointer: number
  origin: number
  start: number
  value: number
  moved: boolean
  target: GripTarget
}

function gripTarget(state: EditorState): GripTarget | null {
  if (!isInTable(state)) return null
  const { map, tableStart, top, left, bottom, right } = selectedRect(state)
  const first = map.map[top * map.width + left]
  const last = map.map[(bottom - 1) * map.width + right - 1]
  if (first === undefined || last === undefined) return null
  return {
    table: tableStart - 1,
    column: right - 1,
    row: bottom - 1,
    first: tableStart + first,
    last: tableStart + last,
  }
}

function rowPosition(state: EditorState, table: number, index: number): number {
  const node = state.doc.nodeAt(table)
  let position = table + 1
  for (let row = 0; node && row < index; row++) position += node.child(row).nodeSize
  return position
}

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(value, max)))
}

function placeGrip(grip: HTMLElement, x: number, y: number, width: number, height: number) {
  const across = grip.dataset.axis === 'column' ? 3 : 10
  const along = 13 - across
  const pillX = clamp(x, across, width - across)
  const pillY = clamp(y, along, height - along)
  const left = clamp(pillX - GRIP_SIZE / 2, 0, width - GRIP_SIZE)
  const top = clamp(pillY - GRIP_SIZE / 2, 0, height - GRIP_SIZE)
  grip.style.cssText = `left: ${left}px; top: ${top}px; --vive-grip-x: ${pillX - left}px; --vive-grip-y: ${pillY - top}px`
}

function capture(element: Element, pointer: number): boolean {
  try {
    element.setPointerCapture(pointer)
    return true
  } catch {
    return false
  }
}

function touchResizing(cellMinWidth: number): Plugin {
  return new Plugin({
    view: (view) => {
      const document = view.dom.ownerDocument
      const owner = document.defaultView ?? window
      const layer = document.createElement('div')
      layer.className = GRIP_LAYER
      layer.contentEditable = 'false'
      layer.setAttribute('aria-hidden', 'true')
      layer.hidden = true
      let touch = false
      let paused = false
      let scrolling = false
      let settle: ReturnType<typeof setTimeout> | undefined
      let drag: GripDrag | null = null
      const listeners: Array<() => void> = []
      const listen = (
        target: EventTarget,
        type: string,
        handler: (event: Event) => void,
        options?: AddEventListenerOptions,
      ): void => {
        target.addEventListener(type, handler, options)
        listeners.push(() => target.removeEventListener(type, handler, options))
      }
      const elementAt = (position: number): HTMLElement | null => {
        const dom = view.nodeDOM(position)
        return dom instanceof HTMLElement ? dom : null
      }
      const tableAt = (position: number): HTMLTableElement | null =>
        elementAt(position)?.querySelector(':scope > table') ?? null
      const render = (): void => {
        const target =
          touch && !paused && !scrolling && view.editable ? gripTarget(view.state) : null
        const wrapper = target && elementAt(target.table)
        const table = target && tableAt(target.table)
        const first = target && elementAt(target.first)
        const last = target && elementAt(target.last)
        if (!wrapper || !table || !first || !last) {
          layer.hidden = true
          return
        }
        if (layer.parentNode !== wrapper) wrapper.append(layer)
        const box = wrapper.getBoundingClientRect()
        const x = box.left + wrapper.clientLeft - wrapper.scrollLeft
        const y = box.top + wrapper.clientTop - wrapper.scrollTop
        const from = first.getBoundingClientRect()
        const to = last.getBoundingClientRect()
        const width = Math.max(wrapper.clientWidth, table.offsetLeft + table.offsetWidth)
        const height = table.offsetTop + table.offsetHeight
        placeGrip(columnGrip, to.right - x, (from.top + to.bottom) / 2 - y, width, height)
        placeGrip(rowGrip, (from.left + to.right) / 2 - x, to.bottom - y, width, height)
        layer.hidden = false
      }
      const preview = (current: GripDrag, value: number | null): void => {
        const { table, column, row } = current.target
        if (current.axis === 'row') {
          const resize: RowResizeState = {
            row: rowPosition(view.state, table, row),
            drag: {
              startY: current.origin,
              startHeight: current.start,
              height: value ?? 0,
              moved: true,
            },
          }
          view.dispatch(view.state.tr.setMeta(rowResizingKey, value === null ? IDLE : resize))
          return
        }
        const node = view.state.doc.nodeAt(table)
        const dom = tableAt(table)
        const colgroup = dom?.querySelector<HTMLTableColElement>(':scope > colgroup')
        if (node && dom && colgroup) {
          updateColumnsOnResize(
            node,
            colgroup,
            dom,
            cellMinWidth,
            value === null ? undefined : column,
            value ?? undefined,
          )
        }
        render()
      }
      const commit = (finished: GripDrag): void => {
        const { state } = view
        const { table, column, row } = finished.target
        const node = state.doc.nodeAt(table)
        if (finished.axis === 'column') {
          if (node?.type.spec.tableRole === 'table') {
            view.dispatch(writeColumnWidth(state.tr, node, table + 1, column, finished.value))
          }
          return
        }
        const position = rowPosition(state, table, row)
        const current = rowAt(state, position)
        const height = rowHeightOf(finished.value)
        const transaction = state.tr.setMeta(rowResizingKey, IDLE)
        if (current && current.attrs.height !== height) {
          transaction.setNodeMarkup(position, undefined, { ...current.attrs, height })
        }
        view.dispatch(transaction)
      }
      const start = (axis: GripAxis, event: PointerEvent): void => {
        const target = gripTarget(view.state)
        const node = target && view.state.doc.nodeAt(target.table)
        if (event.pointerType === 'mouse' || !target || !node || drag || !view.editable) return
        event.preventDefault()
        event.stopPropagation()
        if (event.currentTarget instanceof Element) capture(event.currentTarget, event.pointerId)
        let base: number
        if (axis === 'column') {
          const map = TableMap.get(node)
          const col = tableAt(target.table)?.querySelector(':scope > colgroup')?.children[
            target.column
          ]
          base =
            knownColumnWidth(node, map, columnCells(map, target.column), target.column) ??
            (Math.round(col?.getBoundingClientRect().width ?? 0) || FALLBACK_WIDTH)
        } else {
          const dom = elementAt(rowPosition(view.state, target.table, target.row))
          base = Math.round(dom?.getBoundingClientRect().height ?? 0) || FALLBACK_HEIGHT
        }
        const origin = axis === 'column' ? event.clientX : event.clientY
        drag = {
          axis,
          pointer: event.pointerId,
          origin,
          start: base,
          value: base,
          moved: false,
          target,
        }
        layer.dataset.dragging = axis
      }
      const move = (event: PointerEvent): void => {
        if (!drag || event.pointerId !== drag.pointer) return
        event.preventDefault()
        const delta = (drag.axis === 'column' ? event.clientX : event.clientY) - drag.origin
        if (!drag.moved && Math.abs(delta) < GRIP_SLOP) return
        drag.moved = true
        drag.value =
          drag.axis === 'column'
            ? Math.max(cellMinWidth, Math.round(drag.start + delta))
            : (rowHeightOf(drag.start + delta) ?? MIN_ROW_HEIGHT)
        preview(drag, drag.value)
      }
      const tap = (event: PointerEvent): void => {
        layer.hidden = true
        const found = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (found) {
          const $position = view.state.doc.resolve(found.pos)
          view.dispatch(view.state.tr.setSelection(TextSelection.near($position)))
        }
        view.focus()
        render()
      }
      const end = (event: PointerEvent, cancelled: boolean): void => {
        const finished = drag
        if (!finished || event.pointerId !== finished.pointer) return
        drag = null
        delete layer.dataset.dragging
        if (finished.moved && cancelled) preview(finished, null)
        else if (finished.moved) commit(finished)
        else if (!cancelled) tap(event)
        render()
      }
      const grip = (axis: GripAxis): HTMLElement => {
        const element = document.createElement('div')
        element.className = 'table-touch-grip'
        element.dataset.axis = axis
        listen(element, 'pointerdown', (event) => start(axis, event as PointerEvent))
        listen(element, 'pointermove', (event) => move(event as PointerEvent))
        listen(element, 'pointerup', (event) => end(event as PointerEvent, false))
        listen(element, 'pointercancel', (event) => end(event as PointerEvent, true))
        listen(
          element,
          'touchstart',
          (event) => {
            event.preventDefault()
            event.stopPropagation()
          },
          { passive: false },
        )
        layer.append(element)
        return element
      }
      const columnGrip = grip('column')
      const rowGrip = grip('row')
      const pointer = (type: string): void => {
        const next = type === 'touch' || type === 'pen'
        if (next === touch && !paused) return
        touch = next
        paused = false
        render()
      }
      const pause = (): void => {
        if (drag || paused) return
        paused = true
        render()
      }
      listen(view.dom, 'pointerdown', (event) => pointer((event as PointerEvent).pointerType))
      listen(view.dom, 'touchstart', () => pointer('touch'), { passive: true })
      listen(view.dom, 'keydown', pause)
      listen(view.dom, 'beforeinput', pause)
      listen(view.dom, 'blur', pause)
      listen(owner, 'resize', render)
      listen(
        owner,
        'scroll',
        () => {
          if (!touch || drag) return
          clearTimeout(settle)
          settle = setTimeout(() => {
            scrolling = false
            render()
          }, SCROLL_SETTLE)
          if (scrolling) return
          scrolling = true
          render()
        },
        { capture: true, passive: true },
      )
      return {
        update: () => render(),
        destroy: () => {
          clearTimeout(settle)
          for (const remove of listeners) remove()
          layer.remove()
        },
      }
    },
  })
}

function tableSpecs(cellMinWidth: number): Record<string, NodeSpec> {
  const specs = tableNodes({
    tableGroup: 'block',
    cellContent: 'block+',
    cellAttributes: CELL_ATTRIBUTES,
  })
  return {
    table: {
      ...specs.table,
      content: 'tableRow+',
      attrs: {
        width: { default: null, validate: valid((value) => value === 'full', 'width') },
        align: { default: null, validate: valid((value) => value === 'center', 'alignment') },
        border: {
          default: null,
          validate: valid((value) => tableBorder(value) !== null, 'border'),
        },
        striped: {
          default: false,
          validate: attributeValidator((value) => typeof value === 'boolean', 'table stripes'),
        },
        borderColor: cleanAttribute(normalizeColor, 'table border colour', null),
      },
      parseDOM: [{ tag: 'table', getAttrs: (dom) => parseTable(dom) }],
      toDOM: (node) => renderTable(node, cellMinWidth),
    },
    tableRow: {
      ...specs.table_row,
      content: '(tableCell | tableHeader)*',
      attrs: {
        height: cleanAttribute(rowHeightOf, 'table row height', null),
      },
      parseDOM: [{ tag: 'tr', getAttrs: (dom) => ({ height: parseRowHeight(dom) }) }],
      toDOM: renderRow,
    },
    tableCell: cellSpec(specs.table_cell),
    tableHeader: cellSpec(specs.table_header),
  }
}

function parsedCell(attrs: Record<string, unknown>): Record<string, unknown> {
  const colspan = spanOf(attrs.colspan) ?? 1
  const colwidth = columnWidthsOf(attrs.colwidth)
  return {
    ...attrs,
    colspan,
    rowspan: spanOf(attrs.rowspan) ?? 1,
    colwidth: colwidth?.length === colspan ? colwidth : null,
  }
}

function cellSpec(spec: NodeSpec): NodeSpec {
  const extra = Object.fromEntries(
    Object.entries(CELL_ATTRIBUTES).map(([name, { default: initial, validate, clean }]) => [
      name,
      { default: initial, validate, clean },
    ]),
  )
  return {
    ...spec,
    attrs: {
      ...spec.attrs,
      ...extra,
      colspan: cleanAttribute(spanOf, 'table cell span', 1),
      rowspan: cleanAttribute(spanOf, 'table cell span', 1),
      colwidth: cleanAttribute(columnWidthsOf, 'table column widths', null),
    },
    ...(spec.parseDOM
      ? {
          parseDOM: spec.parseDOM.map((rule) => ({
            ...rule,
            getAttrs: (dom: HTMLElement) => {
              const attrs = rule.getAttrs ? rule.getAttrs(dom) : {}
              return attrs ? parsedCell(attrs) : attrs
            },
          })),
        }
      : {}),
  }
}

export const Table: Extension<TableOptions> = defineExtension({
  name: 'table',
  priority: 90,
  defaultOptions: { resizable: true, cellMinWidth: 48, maxSize: 20 },
  schemaOptions: (options) => ({ cellMinWidth: options.cellMinWidth }),
  nodes: (options) => tableSpecs(options.cellMinWidth),
  commands: ({ schema, options }) => ({
    insertTable: (insert?: InsertTableOptions) =>
      limitDepth(insertTable(schema, insert ?? {}, options.maxSize)),
    deleteTable: () => deleteTable,
    addRowBefore: () => addRowBefore,
    addRowAfter: () => addRowAfter,
    deleteRow: () => deleteRow,
    addColumnBefore: () => addColumnBefore,
    addColumnAfter: () => addColumnAfter,
    deleteColumn: () => deleteColumn,
    mergeCells: () => mergeCells,
    splitCell: () => splitCell,
    toggleHeaderRow: () => toggleHeaderRow,
    toggleHeaderColumn: () => toggleHeaderColumn,
    resizeColumn: (delta: number) => resizeColumn(delta, options.cellMinWidth),
    setRowHeight: (height: number | null) =>
      height === null || rowHeightOf(height) !== null
        ? setRowHeight(rowHeightOf(height))
        : () => false,
    resizeRow: (delta: number) => resizeRow(delta),
    setCellBackground: (color: string | null) => {
      const value = cellBackground(color)
      return color !== null && value === null ? () => false : setCellStyle('background', value)
    },
    setCellVerticalAlign: (align: CellVerticalAlign | null) => {
      const value = cellVertical(align)
      return align !== null && value === null ? () => false : setCellStyle('verticalAlign', value)
    },
    setCellTextAlign: (align: CellTextAlign | null) => {
      const value = cellTextAlign(align)
      return align !== null && value === null ? () => false : setCellStyle('textAlign', value)
    },
    setTableWidth: (width: TableWidth | null) =>
      width === null || width === 'full' ? setTableAttr('width', width) : () => false,
    setTableAlign: (align: TableAlign | null) =>
      align === null || align === 'center' ? setTableAttr('align', align) : () => false,
    setTableBorder: (border: TableBorder | null) =>
      border === null || tableBorder(border) ? setTableAttr('border', border) : () => false,
    setTableStriped: (striped: boolean) =>
      typeof striped === 'boolean' ? setTableAttr('striped', striped) : () => false,
    setTableBorderColor: (color: string | null) => {
      const value = normalizeColor(color)
      return color !== null && value === null ? () => false : setTableAttr('borderColor', value)
    },
    selectRow: () => selectCells('row'),
    selectColumn: () => selectCells('column'),
    selectTable: () => selectCells('table'),
    distributeColumns: () => distributeColumns(options.cellMinWidth),
  }),
  queries: () => ({
    inTable: (state) => isInTable(state),
    cellStyle: (state) => {
      if (!isInTable(state)) return null
      const attrs = selectionCell(state).nodeAfter?.attrs
      return {
        background: cellBackground(attrs?.background),
        verticalAlign: cellVertical(attrs?.verticalAlign),
        textAlign: cellTextAlign(attrs?.textAlign),
      }
    },
    tableStyle: (state) => {
      const position = tablePosition(state)
      const table = position === null ? null : state.doc.nodeAt(position)
      return table ? tableStyleOf(table) : null
    },
    rowHeight: (state) => rowHeight(state),
  }),
  keymap: () => ({
    Tab: (state, dispatch) => goToNextCell(1)(state, dispatch) || appendRow(state, dispatch),
    'Shift-Tab': goToNextCell(-1),
  }),
  plugins: ({ options }) => {
    let escaped = false
    const view = (node: ProseMirrorNode) => new StyledTableView(node, options.cellMinWidth)
    return [
      options.resizable
        ? columnResizing({ cellMinWidth: options.cellMinWidth, View: StyledTableView })
        : new Plugin({ props: { nodeViews: { table: view } } }),
      ...(options.resizable ? [rowResizing(), touchResizing(options.cellMinWidth)] : []),
      tableEditing(),
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown: (editorView, event) => {
              if (event.key === 'Escape') {
                escaped = isInTable(editorView.state)
                return false
              }
              if (event.key === 'Tab' && escaped) {
                escaped = false
                return isInTable(editorView.state)
              }
              if (event.key !== 'Shift') escaped = false
              return false
            },
          },
        },
      }),
    ]
  },
})
