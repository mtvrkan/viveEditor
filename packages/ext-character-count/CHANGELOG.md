# @viveeditor/ext-character-count

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0

## 1.0.0

### Patch Changes

- e8c82d0: Core hooks for comments, track changes and collaboration. An extension can set `replacesHistory: true` so the core history is left out and its own `undo` and `redo` commands are used (both answer false if it registers none). `transformTransaction(transaction, state, context)` lets an extension rewrite a local edit before it is applied, in priority order; it is skipped for remote and selection-only transactions, and a result built for another state is reported as `INVALID_TRANSACTION` and the original edit is kept. `isRemote(transaction)` and `REMOTE_META` mark edits from a peer or a sync, and the `change` event now carries `remote`. Autosave and the character limit ignore remote edits.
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

### Patch Changes

- e8c82d0: Core hooks for comments, track changes and collaboration. An extension can set `replacesHistory: true` so the core history is left out and its own `undo` and `redo` commands are used (both answer false if it registers none). `transformTransaction(transaction, state, context)` lets an extension rewrite a local edit before it is applied, in priority order; it is skipped for remote and selection-only transactions, and a result built for another state is reported as `INVALID_TRANSACTION` and the original edit is kept. `isRemote(transaction)` and `REMOTE_META` mark edits from a peer or a sync, and the `change` event now carries `remote`. Autosave and the character limit ignore remote edits.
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
