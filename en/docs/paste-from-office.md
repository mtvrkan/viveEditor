# Paste from Office

> Clean paste from Word, Google Docs and LibreOffice; fake bullets become real lists, and pasted Markdown text becomes formatted content.

URL: https://editor.vivepdf.com/en/docs/paste-from-office/
Last updated: 2026-11-21

`@viveeditor/ext-office-paste` cleans content pasted from Word, Google Docs and LibreOffice. It turns Word's fake bullets and numbers into real nested lists, keeps Word's title and quote styles and fixes lists that Google Docs nests the wrong way. This page also covers `MarkdownPaste`, which turns Markdown pasted as plain text into formatted content.

## Setup

```ts
import { Editor } from '@viveeditor/core'
import { OfficePaste } from '@viveeditor/ext-office-paste'

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [
    OfficePaste.configure({ onDropped: ({ images }) => console.warn(`${images} images left out`) }),
  ],
})
```

The one-script build already includes the extension. Its only option is `onDropped`.

## What gets fixed

In content from Word:

- Word's lists are not real lists but paragraphs with markers. These paragraphs become real, nested bulleted and numbered lists. The list type and start number come from Word's list definition, or from the marker itself.
- Marker characters are removed everywhere.
- Word's Title style becomes a level 1 heading, and its Quote style becomes a quote.

From Word and Google Docs:

- A paragraph or heading indented with the margin (not the first-line indent) gets the nearest indent level, one level per 36 pt (half an inch), up to the `Indent` extension's maximum. List paragraphs keep their list nesting instead.

From every source:

- A sub-list sitting directly inside a list moves into the item above it. Google Docs copies lists this way.
- Text that is both underlined and struck through keeps both.
- Images that point at files on the copying computer (`file:` and `blob:` addresses) are left out and counted.

HTML that does not come from Word, Google Docs or LibreOffice passes through this extension unchanged. Every paste, whatever its source, then goes through the document rules, so unknown markup never reaches the output.

## Left-out images

Images that point at files on the copying computer cannot be pasted. When images are left out, `onDropped` is called with:

| Field | Value |
| --- | --- |
| `source` | `'word'`, `'docs'` or `'libreoffice'` |
| `images` | The number of images left out |

Use it to show the writer a message asking them to upload those images separately. For image uploads, see [Images and uploads](https://editor.vivepdf.com/en/docs/images-and-uploads/).

## Helper functions

To run the same cleaning outside paste, the package exports three functions:

| Function | Returns |
| --- | --- |
| `detectOffice(html)` | `'word'`, `'docs'`, `'libreoffice'` or `null` |
| `cleanOffice(html)` | `{ html, source, droppedImages }` |
| `cleanOfficeHtml(html)` | Only the cleaned HTML |

## Paste options

After a formatted paste, a small clipboard button appears next to the cursor. It offers three ways to paste the same clipboard again:

- **Keep formatting**: the paste as it came in (after the clean-up above).
- **Keep only headings, lists and links**: headings, lists, tables and links stay; bold, italic, colours and other character formatting go.
- **Text only**: plain text, one paragraph per line, in the style of the text around the cursor.

`Ctrl` pressed and released on its own opens the menu from the keyboard, on Mac as well; `Esc` hides the button, and typing anything removes it. Switching runs the clipboard through the same clean-up again, so nothing reaches the document that a normal paste would not let through. The button comes from `PasteOptions` in `@viveeditor/ext-format` (part of `formatExtensions`); in code, `editor.query.lastPaste()` tells whether there is a paste to switch and `editor.commands.pasteAs('keep' | 'clean' | 'plain')` switches it.

## Markdown paste

`MarkdownPaste` from `@viveeditor/markdown/paste` turns Markdown pasted as plain text into formatted content. The converter loads only when needed:

```ts
import { MarkdownPaste } from '@viveeditor/markdown/paste'

const markdownPaste = MarkdownPaste.configure({ load: () => import('@viveeditor/markdown') })
```

It converts only when:

- the clipboard holds plain text and no HTML,
- the text looks like Markdown: it has a heading, fenced code, a quote, a table, bold text, a link, a checklist item or at least two list lines,
- the cursor is not in a code block,
- the paste is not a plain-text paste (`Ctrl`/`⌘+Shift+V`), which always keeps the text as typed.

If the converter fails to load, the text is pasted as plain text. Text longer than one million characters is not converted. Raw HTML inside Markdown is never let through. To check in advance whether text would be converted, use `looksLikeMarkdown(text)` from the same package.

Markdown paste is on in the one-script CDN version; the converter loads from the add-on file on first use. To open and save Markdown files, see [Open, save and print](https://editor.vivepdf.com/en/docs/open-save-print/).

## Why are images pasted from Word missing?

Word puts some images on the clipboard as addresses of files on the copying computer. The browser cannot read those, so they are left out; onDropped tells you how many.

## Is Office paste on in the one-script build?

Yes. The Office paste extension is loaded by default in the one-script build, and Markdown paste is on in the CDN version.

## When does Markdown paste kick in?

Only when the clipboard has no HTML and the plain text looks like Markdown. Text pasted inside a code block is never converted.
