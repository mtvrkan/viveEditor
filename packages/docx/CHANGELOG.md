# @viveeditor/docx

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0
  - @viveeditor/ext-format@1.1.0
  - @viveeditor/ext-image@1.1.0

## 1.0.0

### Minor Changes

- 101a48a: Word comments. `exportDocx(editor, { threads })` writes anchored comment threads as real Word comments, with replies and the resolved state. `importDocx` reads Word comments back as comment anchors and returns them in the new `threads` field (pass `comments: false` to skip them).
- 9f59c19: Word export and import carry the new formatting: cell alignment, full-width and centred tables, row-only or no borders, border colour, striped rows, line height, font families (new `fontFamilies` import option), numbered list types and start numbers, bullet styles, links that open in a new tab and linked images.
  Images read from a Word file no longer bring an empty paragraph with them.
- 2a59676: Word tracked changes: suggestions are exported as Word revisions (`w:ins`, `w:del` with `w:delText`, and paragraph-mark revisions), and `importDocx(file, { trackedChanges: 'keep' })` reads insertions, deletions, moves and paragraph-mark revisions back as suggestions, with Word authors marked `word:` and every change counted toward the import limits. The default `'accept'` keeps today's behaviour. The File menu keeps tracked changes when the editor has track changes. Markdown output writes only the approved text: pending insertions are left out and pending deletions are written as plain text.
- 9f59c19: Font size can be set in points. `setFontSize` takes a point value from 6 to 96 in half points (the old size steps still work), `stepFontSize` moves through the usual sizes from 8 to 72 pt, and the new `fontSizePoints` query reads the current size. The toolbar gets a font size control that shows the current size and opens a panel where you can type a size, step it up or down, pick a common size or go back to the default. Word export and import keep point sizes. The five size items left the text style menu, so the `fontTiny`, `fontSmall`, `fontNormal`, `fontBig` and `fontHuge` message keys are gone.
- 96ea657: Image captions and positions, table cell colour and vertical alignment. `@viveeditor/ext-image` gives the image node `caption` and `align` (`'left' | 'center' | 'right'`, exported as `ImageAlign`), set through `setImageAttributes` and returned by `selectedImage`; an image with either is written as `<figure data-align><img><figcaption>`, one with neither stays a plain `<img>`. `@viveeditor/ext-table` gives cells `background` and `verticalAlign` with `setCellBackground`, `setCellVerticalAlign` and `query.cellStyle()`. `@viveeditor/core` now exports `normalizeColor` (still re-exported by `@viveeditor/ext-format`, whose highlight no longer picks up a cell background). The interface adds caption and position to the image panel and cell colour and vertical alignment to the table panel. `@viveeditor/sanitize` keeps `figure` with a checked `data-align`, `figcaption` and the two cell styles; its profile gains `imageAlign` and `verticalAlign`. Both sanitizers now also drop fully transparent `hsl()` and `hsla()` colours. `@viveeditor/docx` writes and reads cell shading and vertical alignment and writes captions as Caption paragraphs; `@viveeditor/markdown` writes a caption as an italic line under the image.
  
  `getJSON()` now writes `caption: null, align: null` on every image and `background: null, verticalAlign: null` on every table cell. Documents from 0.1.0 load unchanged and their HTML and Markdown output is identical, but code that compares `getJSON()` output with a stored object must allow the new attributes.
- 05a641f: Table rows get a height. Drag a row's bottom edge to set it (double-click the handle to reset), or use "Make row taller", "Make row shorter" and "Reset row height" in the table panel and the Row submenu of the context menu. New `setRowHeight` and `resizeRow` commands and a `rowHeight` query; the height is a minimum, saved as `<tr style="height: Npx">` (24 to 2000 px). Both sanitizers keep it within the new `maxRowHeight` limit, and Word files write and read it as an at-least row height.
- 96ea657: Writing tools. `@viveeditor/ext-format` adds `Subscript`, `Superscript`, `FontSize` (`FONT_SIZES`, `setFontSize`, `unsetFontSize`, `stepFontSize`), `Indent` (`indent`, `outdent`, `indentLevel`), `ChangeCase` (`changeCase`, `cycleCase`, language-aware) and `Typography` (smart quotes, dashes, ellipsis and symbols), all part of `formatExtensions`; `ClearFormatting` now also resets `indent`. `@viveeditor/core` exports `textInputRule`. The interface adds a "Text style" menu, indent items in the alignment menu and a lazy special characters panel. `@viveeditor/sanitize` keeps `<sub>`, plain `<sup>`, editor font sizes on `span` and indent on paragraphs and headings, and drops nested font sizes and nested superscript or subscript; its profile gains `fontSizes` and `indents`. `@viveeditor/docx` maps superscript and subscript to `w:vertAlign`.
  
  `getJSON()` now writes `indent: null` on every paragraph and heading. Documents from 0.1.0 load unchanged, but code that compares `getJSON()` output with a stored object must allow the new attribute.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- f9eb638: `importDocx` reads image captions back: a paragraph in Word's built-in caption style (found by its style name, so localized documents work too) right after a picture paragraph becomes that image's `figcaption`. A caption paragraph anywhere else stays a normal paragraph. Picture alignment was already read.
- 06bd356: Word export writes paragraph and heading indents as half-inch steps (`w:ind w:left`), and import reads `w:ind w:start`/`w:left` back into the nearest indent level, clamped to 8; list paragraphs keep their indent on the list. Run sizes are also written as `w:szCs`, and a right-to-left or complex-script run without `w:sz` takes its size from `w:szCs`.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [1602a36]
- Updated dependencies [7b3b8ec]
- Updated dependencies [7b3b8ec]
- Updated dependencies [c70aa2f]
- Updated dependencies [9f59c19]
- Updated dependencies [e8c82d0]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [1a1a861]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [7b60e61]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0
  - @viveeditor/ext-format@1.0.0
  - @viveeditor/ext-image@1.0.0

## 1.0.0-rc.2

### Patch Changes

- Updated dependencies [7b60e61]
  - @viveeditor/core@1.0.0-rc.2
  - @viveeditor/ext-format@1.0.0-rc.2
  - @viveeditor/ext-image@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- @viveeditor/core@1.0.0-rc.1
  - @viveeditor/ext-format@1.0.0-rc.1
  - @viveeditor/ext-image@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 101a48a: Word comments. `exportDocx(editor, { threads })` writes anchored comment threads as real Word comments, with replies and the resolved state. `importDocx` reads Word comments back as comment anchors and returns them in the new `threads` field (pass `comments: false` to skip them).
- 9f59c19: Word export and import carry the new formatting: cell alignment, full-width and centred tables, row-only or no borders, border colour, striped rows, line height, font families (new `fontFamilies` import option), numbered list types and start numbers, bullet styles, links that open in a new tab and linked images.
  Images read from a Word file no longer bring an empty paragraph with them.
- 2a59676: Word tracked changes: suggestions are exported as Word revisions (`w:ins`, `w:del` with `w:delText`, and paragraph-mark revisions), and `importDocx(file, { trackedChanges: 'keep' })` reads insertions, deletions, moves and paragraph-mark revisions back as suggestions, with Word authors marked `word:` and every change counted toward the import limits. The default `'accept'` keeps today's behaviour. The File menu keeps tracked changes when the editor has track changes. Markdown output writes only the approved text: pending insertions are left out and pending deletions are written as plain text.
- 9f59c19: Font size can be set in points. `setFontSize` takes a point value from 6 to 96 in half points (the old size steps still work), `stepFontSize` moves through the usual sizes from 8 to 72 pt, and the new `fontSizePoints` query reads the current size. The toolbar gets a font size control that shows the current size and opens a panel where you can type a size, step it up or down, pick a common size or go back to the default. Word export and import keep point sizes. The five size items left the text style menu, so the `fontTiny`, `fontSmall`, `fontNormal`, `fontBig` and `fontHuge` message keys are gone.
- 96ea657: Image captions and positions, table cell colour and vertical alignment. `@viveeditor/ext-image` gives the image node `caption` and `align` (`'left' | 'center' | 'right'`, exported as `ImageAlign`), set through `setImageAttributes` and returned by `selectedImage`; an image with either is written as `<figure data-align><img><figcaption>`, one with neither stays a plain `<img>`. `@viveeditor/ext-table` gives cells `background` and `verticalAlign` with `setCellBackground`, `setCellVerticalAlign` and `query.cellStyle()`. `@viveeditor/core` now exports `normalizeColor` (still re-exported by `@viveeditor/ext-format`, whose highlight no longer picks up a cell background). The interface adds caption and position to the image panel and cell colour and vertical alignment to the table panel. `@viveeditor/sanitize` keeps `figure` with a checked `data-align`, `figcaption` and the two cell styles; its profile gains `imageAlign` and `verticalAlign`. Both sanitizers now also drop fully transparent `hsl()` and `hsla()` colours. `@viveeditor/docx` writes and reads cell shading and vertical alignment and writes captions as Caption paragraphs; `@viveeditor/markdown` writes a caption as an italic line under the image.
  
  `getJSON()` now writes `caption: null, align: null` on every image and `background: null, verticalAlign: null` on every table cell. Documents from 0.1.0 load unchanged and their HTML and Markdown output is identical, but code that compares `getJSON()` output with a stored object must allow the new attributes.
- 05a641f: Table rows get a height. Drag a row's bottom edge to set it (double-click the handle to reset), or use "Make row taller", "Make row shorter" and "Reset row height" in the table panel and the Row submenu of the context menu. New `setRowHeight` and `resizeRow` commands and a `rowHeight` query; the height is a minimum, saved as `<tr style="height: Npx">` (24 to 2000 px). Both sanitizers keep it within the new `maxRowHeight` limit, and Word files write and read it as an at-least row height.
- 96ea657: Writing tools. `@viveeditor/ext-format` adds `Subscript`, `Superscript`, `FontSize` (`FONT_SIZES`, `setFontSize`, `unsetFontSize`, `stepFontSize`), `Indent` (`indent`, `outdent`, `indentLevel`), `ChangeCase` (`changeCase`, `cycleCase`, language-aware) and `Typography` (smart quotes, dashes, ellipsis and symbols), all part of `formatExtensions`; `ClearFormatting` now also resets `indent`. `@viveeditor/core` exports `textInputRule`. The interface adds a "Text style" menu, indent items in the alignment menu and a lazy special characters panel. `@viveeditor/sanitize` keeps `<sub>`, plain `<sup>`, editor font sizes on `span` and indent on paragraphs and headings, and drops nested font sizes and nested superscript or subscript; its profile gains `fontSizes` and `indents`. `@viveeditor/docx` maps superscript and subscript to `w:vertAlign`.
  
  `getJSON()` now writes `indent: null` on every paragraph and heading. Documents from 0.1.0 load unchanged, but code that compares `getJSON()` output with a stored object must allow the new attribute.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- f9eb638: `importDocx` reads image captions back: a paragraph in Word's built-in caption style (found by its style name, so localized documents work too) right after a picture paragraph becomes that image's `figcaption`. A caption paragraph anywhere else stays a normal paragraph. Picture alignment was already read.
- 06bd356: Word export writes paragraph and heading indents as half-inch steps (`w:ind w:left`), and import reads `w:ind w:start`/`w:left` back into the nearest indent level, clamped to 8; list paragraphs keep their indent on the list. Run sizes are also written as `w:szCs`, and a right-to-left or complex-script run without `w:sz` takes its size from `w:szCs`.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [1602a36]
- Updated dependencies [7b3b8ec]
- Updated dependencies [7b3b8ec]
- Updated dependencies [c70aa2f]
- Updated dependencies [9f59c19]
- Updated dependencies [e8c82d0]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [1a1a861]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0-rc.0
  - @viveeditor/ext-format@1.0.0-rc.0
  - @viveeditor/ext-image@1.0.0-rc.0

## 0.1.0

### Minor Changes

- 7f36bb3: First public release of viveEditor: the one-script editor, the core engine and its extensions, the toolbar, React, Vue, Svelte, Angular and custom-element components, Markdown and Word conversion, and the Node sanitizer.

### Patch Changes

- Updated dependencies [7f36bb3]
  - @viveeditor/core@0.1.0
  - @viveeditor/ext-format@0.1.0
  - @viveeditor/ext-image@0.1.0
