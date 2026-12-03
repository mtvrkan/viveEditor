# @viveeditor/collab-server

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0
  - @viveeditor/collab@1.1.0
  - @viveeditor/ext-comments@1.1.0

## 1.0.0

### Minor Changes

- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.

### Patch Changes

- 06bd356: When a document's byte budget runs out, the collaboration server now closes only a writer who used more than an even share of it recently; others keep writing on a slower allowance. The schema fingerprint (version 3) also covers each attribute's validator name and whether an attribute or node has a cleaner, so update the editor and the server together.
  
  After each change the server also checks the existing elements it added to or removed from against their content rules; a failure is kept, since simultaneous honest edits reach the same states, and reported to `onEvent` as `failed` with stage `check` and the writer's `userId`. Elements deleted in the same change are not reported, the check walks at most 4096 items per change, and each writer is reported at most once every 10 seconds.
- 06bd356: Moving or splitting part of someone else's suggestion in a shared document no longer disconnects the writer: each moved piece must come, in order and without mixing sources, from text deleted under the same suggestion, and a new empty paragraph can carry someone else's block change only when one of their changed paragraphs was deleted with it. Enter at the start of someone else's changed paragraph keeps their change off the new empty paragraph, and accepting or rejecting a suggestion in a shared document is left out of undo. The server works out where each new piece of text really lands, so text aimed inside someone else's suggestion, or deleting only the end of their suggestion, is refused; a change that is too long to check is held as too large, and large moves of changed paragraphs are checked quickly. A new paragraph placed after someone else's empty changed paragraph no longer takes their change. A change listing the same writer twice is refused, two people typing at one spot inside a suggestion are both accepted, changes that keep too many suggestions open or need too much checking work are refused quickly as too large, and `workers.memory` caps each worker's heap (default 4096 MB). A deletion list that repeats or overlaps itself is refused and deletions are checked in clock order, moved suggestion text must keep its kind (a suggested deletion cannot come back as an insertion), and adding suggestion marks that would keep more than 256 open at one point is refused when written, so a paragraph cannot be locked for others.
- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
- 06bd356: Content made in the editor now stays at most `MAX_EDIT_DEPTH` (32) levels deep, so it always opens again and the collaboration server with default limits always accepts it. `limitDepth(command)` makes a command answer `false` when its change would go deeper; Tab in lists and task lists, `toggleBlockquote` and `insertTable` use it. `insertContent`, `replaceContent` and paste move blocks that would land too deep up a level and keep all text in order, and any other local change past the limit is dropped and reported to `error` listeners as `ViveEditorError('TOO_DEEP')`. Remote changes and `setContent` are not limited, and saved documents up to 256 levels deep still open and can be edited, but not made deeper. The collaboration server's default `limits.depth` is now `MAX_EDIT_DEPTH`.
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [517535e]
- Updated dependencies [454c370]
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
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0
  - @viveeditor/collab@1.0.0
  - @viveeditor/ext-comments@1.0.0

## 1.0.0-rc.2

### Patch Changes

- Updated dependencies [517535e]
- Updated dependencies [7b60e61]
  - @viveeditor/collab@1.0.0-rc.2
  - @viveeditor/core@1.0.0-rc.2
  - @viveeditor/ext-comments@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- @viveeditor/collab@1.0.0-rc.1
  - @viveeditor/core@1.0.0-rc.1
  - @viveeditor/ext-comments@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 1602a36: The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.

### Patch Changes

- 06bd356: When a document's byte budget runs out, the collaboration server now closes only a writer who used more than an even share of it recently; others keep writing on a slower allowance. The schema fingerprint (version 3) also covers each attribute's validator name and whether an attribute or node has a cleaner, so update the editor and the server together.
  
  After each change the server also checks the existing elements it added to or removed from against their content rules; a failure is kept, since simultaneous honest edits reach the same states, and reported to `onEvent` as `failed` with stage `check` and the writer's `userId`. Elements deleted in the same change are not reported, the check walks at most 4096 items per change, and each writer is reported at most once every 10 seconds.
- 06bd356: Moving or splitting part of someone else's suggestion in a shared document no longer disconnects the writer: each moved piece must come, in order and without mixing sources, from text deleted under the same suggestion, and a new empty paragraph can carry someone else's block change only when one of their changed paragraphs was deleted with it. Enter at the start of someone else's changed paragraph keeps their change off the new empty paragraph, and accepting or rejecting a suggestion in a shared document is left out of undo. The server works out where each new piece of text really lands, so text aimed inside someone else's suggestion, or deleting only the end of their suggestion, is refused; a change that is too long to check is held as too large, and large moves of changed paragraphs are checked quickly. A new paragraph placed after someone else's empty changed paragraph no longer takes their change. A change listing the same writer twice is refused, two people typing at one spot inside a suggestion are both accepted, changes that keep too many suggestions open or need too much checking work are refused quickly as too large, and `workers.memory` caps each worker's heap (default 4096 MB). A deletion list that repeats or overlaps itself is refused and deletions are checked in clock order, moved suggestion text must keep its kind (a suggested deletion cannot come back as an insertion), and adding suggestion marks that would keep more than 256 open at one point is refused when written, so a paragraph cannot be locked for others.
- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
- 06bd356: Content made in the editor now stays at most `MAX_EDIT_DEPTH` (32) levels deep, so it always opens again and the collaboration server with default limits always accepts it. `limitDepth(command)` makes a command answer `false` when its change would go deeper; Tab in lists and task lists, `toggleBlockquote` and `insertTable` use it. `insertContent`, `replaceContent` and paste move blocks that would land too deep up a level and keep all text in order, and any other local change past the limit is dropped and reported to `error` listeners as `ViveEditorError('TOO_DEEP')`. Remote changes and `setContent` are not limited, and saved documents up to 256 levels deep still open and can be edited, but not made deeper. The collaboration server's default `limits.depth` is now `MAX_EDIT_DEPTH`.
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [e1bf101]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [454c370]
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
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0-rc.0
  - @viveeditor/collab@1.0.0-rc.0
  - @viveeditor/ext-comments@1.0.0-rc.0
