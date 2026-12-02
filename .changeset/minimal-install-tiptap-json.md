---
"viveeditor": minor
"@viveeditor/react": minor
"@viveeditor/core": minor
---

Ship only the features you use. New `viveeditor/mount` entry with `mountEditorCore(host, { extensions, ui })`, which loads only `@viveeditor/core` and the extensions you pass; the toolbar comes from a `ui` function such as `(editor) => createUI(editor)`. `mountEditor` is unchanged and now builds on it. New `@viveeditor/react/core` entry with the same `ViveEditor` and `useViveEditor`, where `extensions` is required and the toolbar comes from `ui`. With text formatting, links and lists the editor is about 69 KB brotli (114 KB with the toolbar) instead of 155 KB. The install size does not change yet. The `@viveeditor/core` README documents TipTap JSON compatibility: node and mark names match TipTap's StarterKit, TipTap JSON loads as it is, and the differences are listed; it is checked against TipTap itself in both directions.
