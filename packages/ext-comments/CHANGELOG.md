# @viveeditor/ext-comments

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0

## 1.0.0

### Minor Changes

- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.
- c70aa2f: New `@viveeditor/ext-comments` package. The `Comments` extension anchors comments with a `comment` mark (`<span data-vive-comment="id">`) that may overlap other comments, does not grow while typing at its edge and is stripped from pasted content. Commands `addComment`, `removeComment` and `setActiveComment`, queries `comments`, `commentsAt` and `activeComment`. `@viveeditor/ext-comments/threads` keeps plain-text threads outside the document: `createThreadStore`, `cleanThreads` (drops anything that fails validation) and `createCommentId`. Core adds `isAnnotationMark`, and clear formatting and the format painter now leave annotation marks such as comments in place.
- 101a48a: `reconcileThreads(stored, incoming, { user, moderator?, now? })` merges thread data sent from the browser into the stored threads on the server, so people can only change their own comments: new comments get the saving user and the server time, stored comments keep their author and date, and edits or deletions of someone else's comment are undone unless a moderator saves. The PHP sanitizer gets the same `Threads::reconcile()`, and `Threads::cleanJson()` now throws `INVALID_JSON` for JSON it cannot read instead of returning an empty list, so a broken request cannot wipe the stored comments.

### Patch Changes

- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- e1bf101: The review panel stays fast in long documents: typing inside commented or suggested text rebuilds only the affected card instead of every card, date formatters are reused, and the thread store looks threads up by id instead of scanning the list. With 1,000 threads, typing inside commented text with the panel open dropped from 152 ms to 24 ms per key.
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

- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.
- c70aa2f: New `@viveeditor/ext-comments` package. The `Comments` extension anchors comments with a `comment` mark (`<span data-vive-comment="id">`) that may overlap other comments, does not grow while typing at its edge and is stripped from pasted content. Commands `addComment`, `removeComment` and `setActiveComment`, queries `comments`, `commentsAt` and `activeComment`. `@viveeditor/ext-comments/threads` keeps plain-text threads outside the document: `createThreadStore`, `cleanThreads` (drops anything that fails validation) and `createCommentId`. Core adds `isAnnotationMark`, and clear formatting and the format painter now leave annotation marks such as comments in place.
- 101a48a: `reconcileThreads(stored, incoming, { user, moderator?, now? })` merges thread data sent from the browser into the stored threads on the server, so people can only change their own comments: new comments get the saving user and the server time, stored comments keep their author and date, and edits or deletions of someone else's comment are undone unless a moderator saves. The PHP sanitizer gets the same `Threads::reconcile()`, and `Threads::cleanJson()` now throws `INVALID_JSON` for JSON it cannot read instead of returning an empty list, so a broken request cannot wipe the stored comments.

### Patch Changes

- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- e1bf101: The review panel stays fast in long documents: typing inside commented or suggested text rebuilds only the affected card instead of every card, date formatters are reused, and the thread store looks threads up by id instead of scanning the list. With 1,000 threads, typing inside commented text with the panel open dropped from 152 ms to 24 ms per key.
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
