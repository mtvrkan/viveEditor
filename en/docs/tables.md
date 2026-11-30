# Tables

> Tables with merged cells, header rows, draggable column widths and row heights, cell alignment and colour, borders, striped rows and the table panel.

URL: https://editor.vivepdf.com/en/docs/tables/
Last updated: 2026-11-23

`@viveeditor/ext-table` adds tables to the editor: merged cells, header rows, column widths set by dragging, cell alignment and colour, table width, borders and striped rows, and `Tab` to move between cells. The saved HTML carries the column widths, so a table looks the same on any site. This page covers setup, the table panel, the right-click menu and keyboard use.

## Setup

```ts
import { Editor } from '@viveeditor/core'
import { Table } from '@viveeditor/ext-table'
import '@viveeditor/ext-table/style.css'

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [Table],
})

editor.commands.insertTable({ rows: 3, cols: 3, headerRow: true })
```

The one-script build already includes the table extension.

| Option | Default | Description |
| --- | --- | --- |
| `resizable` | `true` | Lets writers drag a column edge to set its width and a row's bottom edge to set its height. |
| `cellMinWidth` | `48` | The smallest column width, in pixels. |
| `maxSize` | `20` | The most rows and columns `insertTable` can add. |

## Insert a table

- The table button in the toolbar opens a 6×6 grid. Choose the size with the mouse or the arrow keys, then click or press `Enter`. The table gets a header row.
- The "Table" entry in the `/` menu inserts a 3×3 table with a header row (`/table`).
- In code, use `insertTable({ rows, cols, headerRow })`. Without values the table is 3×3 and starts with a header row.

A table inserted in an empty paragraph replaces that paragraph. You cannot insert a table inside another table.

## Table panel

While the cursor is inside a table, the table button in the toolbar opens the table panel instead of the grid. The panel has two tabs:

| Tab | Tools |
| --- | --- |
| Cell | Horizontal alignment (Align left, Center, Align right, Justify), Vertical alignment (Top, Middle, Bottom), Cell colour; Merge cells, Split cell, Select row, Select column; Insert row above, Insert row below, Insert column left, Insert column right; Delete row, Delete column; Header row, Header column |
| Table | Width (Auto width, Full width), Table alignment (Align left, Center), Borders (All borders, Rows only, No borders), Striped rows, Border color; Distribute columns, Widen column, Narrow column, Make row taller, Make row shorter, Reset row height, Select table; Delete table |

The panel stays open while you work, so you can change several things in one go; every change applies at once and one undo takes it back. Tools that cannot run at that moment are shown as disabled. For example, "Merge cells" is not available while a single cell is selected. "Delete table" closes the panel. `←` and `→` move between the tabs, and `Esc` closes the panel.

## Cell alignment and colour

"Horizontal alignment" aligns the content of the whole cell left, centre, right or justified. "Vertical alignment" places it at the top, middle or bottom. The alignment menu in the toolbar still aligns single paragraphs inside a cell.

"Cell colour" gives the cell one of seven light background colours; the crossed-out circle removes it. Below the palette you can pick any colour with the colour picker or type a colour code such as `#1a73e8`; colours you used recently are listed there.

Every cell tool acts on the cell at the cursor, or on all selected cells. To select cells, drag with the mouse or use "Select row" and "Select column". The values are saved as a style on each cell, such as `<td style="text-align: center; background-color: #cde8ff; vertical-align: middle">`. Background colours pasted from Word and Google Docs are kept, except plain white.

The commands are `setCellTextAlign('center' | 'right' | 'justify' | null)`, `setCellVerticalAlign('middle' | 'bottom' | null)` and `setCellBackground(color)`; `null` goes back to left, top and no colour. `editor.query.cellStyle()` returns `{ background, verticalAlign, textAlign }` for the cell at the cursor.

## Table width, alignment and borders

The "Table" tab sets properties of the whole table:

- **Width**: "Auto width" keeps the column widths you set; "Full width" stretches the table across the text column.
- **Table alignment**: tables sit on the left by default; "Center" centres a table that is narrower than the text column.
- **Borders**: "All borders" (the default), "Rows only" (lines between rows, no lines between columns) or "No borders". In the editor a borderless table keeps a dashed guide so you can see the cells; it does not appear on the published page.
- **Striped rows**: shades every second row. A cell with its own colour keeps it.
- **Border color**: the colour of the table lines, from a short palette or any colour code. "Default" goes back to the stylesheet colour.
- **Distribute columns** gives every column the same width. It works once at least one column has a width.

The table carries these values as data attributes and the border colour as a CSS variable:

```html
<table data-width="full" data-align="center" data-border="rows" data-striped="true" style="--vive-table-border-color: #98a2b3">
```

The editor stylesheet already draws them. To show the same look on your own pages, add these rules there too:

```css
table[data-width="full"] { width: 100%; }
table[data-align="center"] { margin-inline: auto; }
td, th { border: 1px solid var(--vive-table-border-color, hsl(220 13% 85%)); }
table[data-border="rows"] :is(td, th) { border-inline-width: 0; }
table[data-border="none"] :is(td, th) { border-width: 0; }
table[data-striped="true"] tr:nth-child(even) > td { background-color: hsl(220 14% 95%); }
```

The [server sanitizer](https://editor.vivepdf.com/en/docs/server-sanitizing/) keeps all of these values. In code, use `setTableWidth('full' | null)`, `setTableAlign('center' | null)`, `setTableBorder('rows' | 'none' | null)`, `setTableStriped(true | false)` and `setTableBorderColor(color | null)`; `editor.query.tableStyle()` returns `{ width, align, border, striped, borderColor }`.

## Right-click menu

Right-clicking a table opens a menu with "Cell", "Row" and "Column" submenus, "Table properties…" (which opens the table panel) and "Delete table". The Cell submenu holds the horizontal and vertical alignment, merge and split; Row and Column hold insert, delete, select and the header toggle, Row also "Make row taller", "Make row shorter" and "Reset row height", and Column also "Distribute columns". From the keyboard, `Shift+F10` or the menu key opens the same menu. See [Toolbar and shortcuts](https://editor.vivepdf.com/en/docs/toolbar-and-shortcuts/) for how the menu works.

## Merged cells

Drag with the mouse to select several cells, then choose "Merge cells" in the table panel or the right-click menu. To undo a merge, click inside the merged cell and choose "Split cell". Merged cells are kept when you save as Word.

## Header row and column

"Header row" turns the first row into header cells, or back; "Header column" does the same for the first column. Header cells are written as `th` in the HTML, so screen readers can announce the row and column headings. In code, use `toggleHeaderRow()` and `toggleHeaderColumn()`.

## Column widths

With `resizable` on, drag the right edge of a column to change its width. From the keyboard, "Widen column" and "Narrow column" in the table panel change the column at the cursor by 40 pixels. A column cannot be narrower than `cellMinWidth`.

A table with set widths carries a `colgroup` and a `width` style per column in the saved HTML. The table itself gets the total width; if some columns have no width, or the table is full width, that total is used as a minimum width. Tables without any set width carry no style.

## Row heights

With `resizable` on, point at the bottom edge of a row: a horizontal handle appears. Drag it to make the row taller or shorter, and release the mouse to keep the height; one undo takes it back. Double-click the handle to go back to the automatic height. Near a column edge the column handle wins. From the keyboard, use "Make row taller" and "Make row shorter" in the table panel's Table tab or the Row submenu of the right-click menu. They change the rows at the cursor or the selected rows by 16 pixels; "Reset row height" clears the height.

The height is a minimum height: a row never gets shorter than its content, and it grows when you type more. Heights are between 24 and 2000 pixels and are saved as a style on the row, such as `<tr style="height: 48px">`. The [server sanitizer](https://editor.vivepdf.com/en/docs/server-sanitizing/) keeps them, and Word saves them as an "at least" row height.

## On touch screens

On a phone or tablet, tap a cell: a small grip appears on its right edge and another on its bottom edge. Drag the right grip sideways to set the column width, or the bottom grip up or down to set the row height; lifting your finger keeps the size, and one undo takes it back. For merged cells and selected cells the grips sit on the outer right and bottom edges. The grips only appear after a finger or pen touch, never for a mouse, and they hide while you type or scroll, in read-only mode and with `resizable` off. Swiping elsewhere still scrolls the page, and long-press still selects text. Screen readers skip the grips; the table panel and the right-click menu offer the same actions from the keyboard.

## Keyboard

- `Tab` moves to the next cell. In the last cell it adds a new row.
- `Shift+Tab` moves to the previous cell.
- `Esc` and then `Tab` moves focus out of the table and the editor.
- `Shift+F10` or the menu key opens the right-click menu for the table.

## Commands

| Command | What it does |
| --- | --- |
| `insertTable(options)` | Inserts a table. |
| `addRowBefore()`, `addRowAfter()` | Adds a row. |
| `addColumnBefore()`, `addColumnAfter()` | Adds a column. |
| `deleteRow()`, `deleteColumn()`, `deleteTable()` | Deletes the row, column or table. |
| `mergeCells()`, `splitCell()` | Merges or splits cells. |
| `toggleHeaderRow()`, `toggleHeaderColumn()` | Turns the header row or column on or off. |
| `resizeColumn(delta)` | Widens or narrows the column at the cursor, in pixels. |
| `setRowHeight(height)` | Sets the minimum height of the rows at the cursor or in the selection, in pixels; `null` goes back to automatic. |
| `resizeRow(delta)` | Makes those rows taller or shorter, in pixels, starting from their current height. |
| `setCellBackground(color)` | Sets or clears (`null`) the background colour of the selected cells. |
| `setCellVerticalAlign(align)` | Sets the vertical alignment of the selected cells: `'middle'`, `'bottom'` or `null` for top. |
| `setCellTextAlign(align)` | Sets the horizontal alignment of the selected cells: `'center'`, `'right'`, `'justify'` or `null` for left. |
| `setTableWidth(width)` | `'full'` stretches the table across the text column; `null` goes back to auto width. |
| `setTableAlign(align)` | `'center'` centres the table; `null` puts it back on the left. |
| `setTableBorder(border)` | `'rows'` or `'none'`; `null` goes back to all borders. |
| `setTableStriped(striped)` | Turns striped rows on (`true`) or off (`false`). |
| `setTableBorderColor(color)` | Sets or clears (`null`) the border colour. |
| `selectRow()`, `selectColumn()`, `selectTable()` | Selects the row, column or every cell of the table. |
| `distributeColumns()` | Gives every column the same width. |

`editor.query.inTable()` returns `true` while the cursor is inside a table; `cellStyle()` and `tableStyle()` return the cell and table values, or `null` outside a table. `rowHeight()` returns the height of the selected rows, or `null` when they have none or different ones. To test a command first, use the `can` form, such as `editor.can.mergeCells()`.

Tables are also saved to Markdown and Word files. Word keeps the cell alignment and colour, row heights, the table width, alignment, borders, border colour and striped rows; see [Open, save and print](https://editor.vivepdf.com/en/docs/open-save-print/).

## Do column widths survive on the published page?

Yes. Widths are written into the saved HTML as a colgroup and styles, so the table looks the same on any site. The server sanitizer keeps table widths.

## Can I put a table inside a table?

No. While the cursor is inside a table, the insert command does nothing; the toolbar's table button opens the table panel instead.

## How do I leave a table with the keyboard?

Press Esc and then Tab. Tab alone moves between cells, so this order moves focus to the next element after the editor.

## Why do borders and striped rows look different on my site?

Width, alignment, borders and striped rows are saved as data attributes on the table, and the editor stylesheet draws them. Add the CSS rules from the "Table width, alignment and borders" section to the pages that show the content.
