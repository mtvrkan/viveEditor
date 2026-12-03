# @viveeditor/collab

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0
  - @viveeditor/ext-comments@1.1.0

## 1.0.0

### Minor Changes

- 06bd356: New `diverged` provider status: when the server refuses the browser's own copy right after it connects (close code 4422, for example after a backup was restored with the old epoch), the provider stops reconnecting and keeps that copy as ProseMirror JSON in `provider.localDocument`, so the app can offer the text before reloading. A refusal later in the session still reports `refused`. The people button shows "Out of sync — copy your text" (Turkish: "Eşitlenemedi — metninizi kopyalayın").
- 454c370: A change the server refuses (close code `4422`) now sets the provider status to `refused` instead of `denied`; the people button says "Change refused" and asks for a reload instead of "No access".
- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.

### Patch Changes

- 517535e: Fast typing on a slow device no longer stops shared editing. The provider sends at most ten cursor updates a second (the latest one always goes out), so the server's presence limit no longer closes the connection with 4429, and after a reconnect it waits for the server's state before sending edits, so a change typed during the reconnect is no longer refused as a gap with 4422 and the writer keeps syncing.
- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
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
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0
  - @viveeditor/ext-comments@1.0.0

## 1.0.0-rc.2

### Patch Changes

- 517535e: Fast typing on a slow device no longer stops shared editing. The provider sends at most ten cursor updates a second (the latest one always goes out), so the server's presence limit no longer closes the connection with 4429, and after a reconnect it waits for the server's state before sending edits, so a change typed during the reconnect is no longer refused as a gap with 4422 and the writer keeps syncing.
- Updated dependencies [7b60e61]
  - @viveeditor/core@1.0.0-rc.2
  - @viveeditor/ext-comments@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- @viveeditor/core@1.0.0-rc.1
  - @viveeditor/ext-comments@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 06bd356: New `diverged` provider status: when the server refuses the browser's own copy right after it connects (close code 4422, for example after a backup was restored with the old epoch), the provider stops reconnecting and keeps that copy as ProseMirror JSON in `provider.localDocument`, so the app can offer the text before reloading. A refusal later in the session still reports `refused`. The people button shows "Out of sync — copy your text" (Turkish: "Eşitlenemedi — metninizi kopyalayın").
- 454c370: A change the server refuses (close code `4422`) now sets the provider status to `refused` instead of `denied`; the people button says "Change refused" and asks for a reload instead of "No access".
- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.

### Patch Changes

- 7b3b8ec: Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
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
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [2a59676]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0-rc.0
  - @viveeditor/ext-comments@1.0.0-rc.0
