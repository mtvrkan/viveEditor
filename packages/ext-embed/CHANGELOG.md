# @viveeditor/ext-embed

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0

## 1.0.0

### Minor Changes

- 9f59c19: Right-clicking a table, image, link, code block, video or formula opens a menu with the actions for that object, with submenus for cell, row and column actions. Plain text keeps the browser's own menu so spelling suggestions stay; Shift+right-click always shows the browser menu, Shift+F10 or the menu key opens it from the keyboard, and touch devices are left alone. The new `contextMenu` UI option (`'objects'`, `'always'` or `false`) controls it. Menus support submenus. Core gains the `selectAt` command and ext-embed the `selectedEmbedUrl` query.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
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
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [7b60e61]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0

## 1.0.0-rc.2

### Patch Changes

- Updated dependencies [7b60e61]
  - @viveeditor/core@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- @viveeditor/core@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 9f59c19: Right-clicking a table, image, link, code block, video or formula opens a menu with the actions for that object, with submenus for cell, row and column actions. Plain text keeps the browser's own menu so spelling suggestions stay; Shift+right-click always shows the browser menu, Shift+F10 or the menu key opens it from the keyboard, and touch devices are left alone. The new `contextMenu` UI option (`'objects'`, `'always'` or `false`) controls it. Menus support submenus. Core gains the `selectAt` command and ext-embed the `selectedEmbedUrl` query.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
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
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0-rc.0

## 0.1.0

### Minor Changes

- 7f36bb3: First public release of viveEditor: the one-script editor, the core engine and its extensions, the toolbar, React, Vue, Svelte, Angular and custom-element components, Markdown and Word conversion, and the Node sanitizer.

### Patch Changes

- Updated dependencies [7f36bb3]
  - @viveeditor/core@0.1.0
