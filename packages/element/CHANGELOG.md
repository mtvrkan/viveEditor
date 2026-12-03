# @viveeditor/element

## 1.1.0

### Patch Changes

- Updated dependencies [80ead82]
  - viveeditor@1.1.0

## 1.0.0

### Minor Changes

- 7b60e61: Store documents as JSON. Every framework component can now take and give the editor's JSON instead of HTML: `format="json"` with `value`/`onChange` in React and with `[formControl]` or `ngModel` in Angular, `format="json"` with `v-model:json` in Vue and `bind:json` in Svelte, and `format="json"` on `<vive-editor>`, which then sends JSON text with the form. An empty document is `null` (`''` for `<vive-editor>`). Values are copies, the same document in another key order is not loaded again, a string is read as HTML so older rows still open, and a value that does not fit keeps the current document and goes to `onError` (Angular `editorError`, a cancelable `error` event on `<vive-editor>`, thrown where the browser shows it when nothing handles it). Svelte adds `onjsonchange`. `mountEditor` takes the same `format` option. New `cleanContent(schema, json)` in `@viveeditor/core` checks JSON on the server without a DOM, using the same rules as the editor (schema, schema version, nesting depth, link and other attribute checks), removes NUL characters and broken surrogate pairs, and returns it in the form `getJSON` writes (`null` for `null` or an empty document).
  
  Fixed: `getJSON` returns a copy and JSON given to the editor is copied on the way in, so changing either object (or passing a Vue or Svelte reactive proxy) no longer changes the document behind the editor's back or breaks `getJSON`, and `setContent`, `replaceContent` and `Editor.create` refuse JSON whose root is not a document instead of loading it as a broken document (`insertContent` still takes a single node).

### Patch Changes

- f9eb638: `<vive-editor>` is a block that may shrink below its toolbar's width by default (`display: block; min-width: 0`, added with zero specificity so page styles still win). In a grid or flex form it no longer pushes the page sideways; the toolbar folds its tools into the More menu as in the other adapters.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [da47091]
- Updated dependencies [7b3b8ec]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [101a48a]
- Updated dependencies [2a59676]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [7b60e61]
- Updated dependencies [06bd356]
- Updated dependencies [454c370]
- Updated dependencies [1a1a861]
- Updated dependencies [f9eb638]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [e1bf101]
- Updated dependencies [f9eb638]
  - viveeditor@1.0.0

## 1.0.0-rc.2

### Minor Changes

- 7b60e61: Store documents as JSON. Every framework component can now take and give the editor's JSON instead of HTML: `format="json"` with `value`/`onChange` in React and with `[formControl]` or `ngModel` in Angular, `format="json"` with `v-model:json` in Vue and `bind:json` in Svelte, and `format="json"` on `<vive-editor>`, which then sends JSON text with the form. An empty document is `null` (`''` for `<vive-editor>`). Values are copies, the same document in another key order is not loaded again, a string is read as HTML so older rows still open, and a value that does not fit keeps the current document and goes to `onError` (Angular `editorError`, a cancelable `error` event on `<vive-editor>`, thrown where the browser shows it when nothing handles it). Svelte adds `onjsonchange`. `mountEditor` takes the same `format` option. New `cleanContent(schema, json)` in `@viveeditor/core` checks JSON on the server without a DOM, using the same rules as the editor (schema, schema version, nesting depth, link and other attribute checks), removes NUL characters and broken surrogate pairs, and returns it in the form `getJSON` writes (`null` for `null` or an empty document).
  
  Fixed: `getJSON` returns a copy and JSON given to the editor is copied on the way in, so changing either object (or passing a Vue or Svelte reactive proxy) no longer changes the document behind the editor's back or breaks `getJSON`, and `setContent`, `replaceContent` and `Editor.create` refuse JSON whose root is not a document instead of loading it as a broken document (`insertContent` still takes a single node).

### Patch Changes

- Updated dependencies [7b60e61]
  - viveeditor@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- viveeditor@1.0.0-rc.1

## 1.0.0-rc.0

### Patch Changes

- f9eb638: `<vive-editor>` is a block that may shrink below its toolbar's width by default (`display: block; min-width: 0`, added with zero specificity so page styles still win). In a grid or flex form it no longer pushes the page sideways; the toolbar folds its tools into the More menu as in the other adapters.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- Updated dependencies [7b3b8ec]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [101a48a]
- Updated dependencies [2a59676]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [06bd356]
- Updated dependencies [454c370]
- Updated dependencies [1a1a861]
- Updated dependencies [f9eb638]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [e1bf101]
- Updated dependencies [f9eb638]
  - viveeditor@1.0.0-rc.0

## 0.1.0

### Minor Changes

- 7f36bb3: First public release of viveEditor: the one-script editor, the core engine and its extensions, the toolbar, React, Vue, Svelte, Angular and custom-element components, Markdown and Word conversion, and the Node sanitizer.

### Patch Changes

- Updated dependencies [7f36bb3]
  - viveeditor@0.1.0
