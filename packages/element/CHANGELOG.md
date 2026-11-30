# @viveeditor/element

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
