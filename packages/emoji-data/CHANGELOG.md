# @viveeditor/emoji-data

## 1.1.0

No changes in this release.

## 1.0.0

### Minor Changes

- 06bd356: Turkish emoji search. `@viveeditor/emoji-data/tr` holds Turkish names and keywords generated from the Unicode CLDR 49 annotations (Unicode License v3, see `NOTICE`), and `emojiMenu` takes `locales: { tr: () => import('@viveeditor/emoji-data/tr') }`. When the editor's locale is `tr` the menu loads it with the English list, shows the Turkish name and matches Turkish and English words without regard to case or accents, with Turkish İ/ı casing; English editors never download it.

### Patch Changes

- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.

## 1.0.0-rc.2

No changes in this release.

## 1.0.0-rc.1

No changes in this release.

## 1.0.0-rc.0

### Minor Changes

- 06bd356: Turkish emoji search. `@viveeditor/emoji-data/tr` holds Turkish names and keywords generated from the Unicode CLDR 49 annotations (Unicode License v3, see `NOTICE`), and `emojiMenu` takes `locales: { tr: () => import('@viveeditor/emoji-data/tr') }`. When the editor's locale is `tr` the menu loads it with the English list, shows the Turkish name and matches Turkish and English words without regard to case or accents, with Turkish İ/ı casing; English editors never download it.

### Patch Changes

- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.

## 0.1.0

### Minor Changes

- 7f36bb3: First public release of viveEditor: the one-script editor, the core engine and its extensions, the toolbar, React, Vue, Svelte, Angular and custom-element components, Markdown and Word conversion, and the Node sanitizer.
