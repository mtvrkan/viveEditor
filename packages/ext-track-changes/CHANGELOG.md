# @viveeditor/ext-track-changes

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0

## 1.0.0

### Minor Changes

- 2a59676: New `@viveeditor/ext-track-changes`: a suggestion mode that records typing, deletions and paragraph breaks by author instead of changing the text, with accept and reject per change or all at once (each one undo step). Formatting and structural edits are refused while suggesting, code blocks cannot hold suggestions, input-method typing is marked when the composition ends, pasted HTML cannot carry pending suggestions, and every change attribute is validated. Suggestions are stored as `<ins>`/`<del>` with `data-vive-change`, `data-author`, `data-name` and `data-time`, and paragraph breaks as `data-vive-break` on the paragraph. Core gains `pausesInputRules` so Markdown shortcuts stay quiet while an extension asks, and global attributes can declare a `validate` function. `commitSuggestions()` marks text still being typed with an input method at once (it is also marked on blur), and an edit that cannot be tracked is refused instead of applied untracked.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- 06bd356: Moving or splitting part of someone else's suggestion in a shared document no longer disconnects the writer: each moved piece must come, in order and without mixing sources, from text deleted under the same suggestion, and a new empty paragraph can carry someone else's block change only when one of their changed paragraphs was deleted with it. Enter at the start of someone else's changed paragraph keeps their change off the new empty paragraph, and accepting or rejecting a suggestion in a shared document is left out of undo. The server works out where each new piece of text really lands, so text aimed inside someone else's suggestion, or deleting only the end of their suggestion, is refused; a change that is too long to check is held as too large, and large moves of changed paragraphs are checked quickly. A new paragraph placed after someone else's empty changed paragraph no longer takes their change. A change listing the same writer twice is refused, two people typing at one spot inside a suggestion are both accepted, changes that keep too many suggestions open or need too much checking work are refused quickly as too large, and `workers.memory` caps each worker's heap (default 4096 MB). A deletion list that repeats or overlaps itself is refused and deletions are checked in clock order, moved suggestion text must keep its kind (a suggested deletion cannot come back as an insertion), and adding suggestion marks that would keep more than 256 open at one point is refused when written, so a paragraph cannot be locked for others.
- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
- 454c370: Letters typed through an input method (accented letters in Firefox, phone keyboards, Asian input methods) in suggestion mode now join the suggestion they follow instead of starting a new one; text next to someone else's suggestion still gets its own.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- d259f7c: While suggesting, a paragraph inserted into an empty list item you had just added stays a suggestion, so rejecting all changes removes it again. Before, its text could land in the document unmarked. An edit that would join your own suggested list item into the line above and leave an empty filler line behind is now refused instead of corrupting the list.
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

- d259f7c: While suggesting, a paragraph inserted into an empty list item you had just added stays a suggestion, so rejecting all changes removes it again. Before, its text could land in the document unmarked. An edit that would join your own suggested list item into the line above and leave an empty filler line behind is now refused instead of corrupting the list.
- @viveeditor/core@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 2a59676: New `@viveeditor/ext-track-changes`: a suggestion mode that records typing, deletions and paragraph breaks by author instead of changing the text, with accept and reject per change or all at once (each one undo step). Formatting and structural edits are refused while suggesting, code blocks cannot hold suggestions, input-method typing is marked when the composition ends, pasted HTML cannot carry pending suggestions, and every change attribute is validated. Suggestions are stored as `<ins>`/`<del>` with `data-vive-change`, `data-author`, `data-name` and `data-time`, and paragraph breaks as `data-vive-break` on the paragraph. Core gains `pausesInputRules` so Markdown shortcuts stay quiet while an extension asks, and global attributes can declare a `validate` function. `commitSuggestions()` marks text still being typed with an input method at once (it is also marked on blur), and an edit that cannot be tracked is refused instead of applied untracked.

### Patch Changes

- e1bf101: Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
- 06bd356: Moving or splitting part of someone else's suggestion in a shared document no longer disconnects the writer: each moved piece must come, in order and without mixing sources, from text deleted under the same suggestion, and a new empty paragraph can carry someone else's block change only when one of their changed paragraphs was deleted with it. Enter at the start of someone else's changed paragraph keeps their change off the new empty paragraph, and accepting or rejecting a suggestion in a shared document is left out of undo. The server works out where each new piece of text really lands, so text aimed inside someone else's suggestion, or deleting only the end of their suggestion, is refused; a change that is too long to check is held as too large, and large moves of changed paragraphs are checked quickly. A new paragraph placed after someone else's empty changed paragraph no longer takes their change. A change listing the same writer twice is refused, two people typing at one spot inside a suggestion are both accepted, changes that keep too many suggestions open or need too much checking work are refused quickly as too large, and `workers.memory` caps each worker's heap (default 4096 MB). A deletion list that repeats or overlaps itself is refused and deletions are checked in clock order, moved suggestion text must keep its kind (a suggested deletion cannot come back as an insertion), and adding suggestion marks that would keep more than 256 open at one point is refused when written, so a paragraph cannot be locked for others.
- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
- 454c370: Letters typed through an input method (accented letters in Firefox, phone keyboards, Asian input methods) in suggestion mode now join the suggestion they follow instead of starting a new one; text next to someone else's suggestion still gets its own.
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
