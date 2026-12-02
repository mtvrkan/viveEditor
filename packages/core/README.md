# @viveeditor/core

Core engine of viveEditor, an open-source rich text editor.

Part of [viveEditor](https://github.com/mtvrkan/viveeditor#readme), a free, open-source rich text editor.

## Install

```sh
npm install @viveeditor/core
```

## Usage

```ts
import { Editor } from '@viveeditor/core'
import '@viveeditor/core/style.css'
import { basicExtensions } from '@viveeditor/ext-basic'

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: basicExtensions,
  content: '<p>Hello <strong>world</strong></p>',
  label: 'Article body',
})

editor.on('change', () => console.log(editor.getHTML()))
```

The core holds the document schema, the extension system (`defineExtension`), commands (`editor.commands`, `editor.can`, `editor.isActive`), HTML and JSON input and output, and paste cleaning. It has no toolbar; add `@viveeditor/ui` for one, or use the `viveeditor` package for everything at once.

## TipTap JSON

`getJSON()` writes ProseMirror JSON with the same node and mark names as TipTap's StarterKit (`paragraph`, `heading`, `bulletList`, `orderedList`, `listItem`, `blockquote`, `codeBlock`, `horizontalRule`, `hardBreak`, `bold`, `italic`, `underline`, `strike`, `code`, `link`), so code that reads or writes TipTap JSON works with viveEditor JSON. `setContent` and `Editor.create` take TipTap JSON as it is. The differences:

| What                                                                  | viveEditor                                                | TipTap                      |
| --------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------- |
| Root key `schemaVersion`                                              | written by `getJSON()`                                    | ignored when loaded         |
| Extra attributes (`bulletList.bulletStyle`, `paragraph.textAlign`, …) | written, `null` when unset                                | ignored when loaded         |
| `link` attributes `rel` and `class`                                   | dropped when loaded (`rel` comes from the `Link` options) | written                     |
| Text colour, highlight, font size and family                          | marks `textColor`, `highlight`, `fontSize`, `fontFamily`  | `textStyle` and `highlight` |

A node the registered extensions do not know (for example `codeBlock` without `@viveeditor/ext-code-block`) makes the content invalid (`INVALID_CONTENT`). The compatibility is checked against TipTap itself in `packages/viveeditor/test/tiptap-compat.test.ts`.

## License

MIT
