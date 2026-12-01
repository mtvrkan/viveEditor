---
"@viveeditor/core": minor
"viveeditor": minor
"@viveeditor/react": minor
"@viveeditor/vue": minor
"@viveeditor/svelte": minor
"@viveeditor/angular": minor
"@viveeditor/element": minor
---

Store documents as JSON. Every framework component can now take and give the editor's JSON instead of HTML: `format="json"` with `value`/`onChange` in React and with `[formControl]` or `ngModel` in Angular, `format="json"` with `v-model:json` in Vue and `bind:json` in Svelte, and `format="json"` on `<vive-editor>`, which then sends JSON text with the form. An empty document is `null` (`''` for `<vive-editor>`). Values are copies, the same document in another key order is not loaded again, a string is read as HTML so older rows still open, and a value that does not fit keeps the current document and goes to `onError` (Angular `editorError`, a cancelable `error` event on `<vive-editor>`, thrown where the browser shows it when nothing handles it). Svelte adds `onjsonchange`. `mountEditor` takes the same `format` option. New `cleanContent(schema, json)` in `@viveeditor/core` checks JSON on the server without a DOM, using the same rules as the editor (schema, schema version, nesting depth, link and other attribute checks), removes NUL characters and broken surrogate pairs, and returns it in the form `getJSON` writes (`null` for `null` or an empty document).

Fixed: `getJSON` returns a copy and JSON given to the editor is copied on the way in, so changing either object (or passing a Vue or Svelte reactive proxy) no longer changes the document behind the editor's back or breaks `getJSON`, and `setContent`, `replaceContent` and `Editor.create` refuse JSON whose root is not a document instead of loading it as a broken document (`insertContent` still takes a single node).
