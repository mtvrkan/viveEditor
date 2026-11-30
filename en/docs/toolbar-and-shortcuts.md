# Toolbar and shortcuts

> The toolbar, font and spacing controls, right-click and / menus, block menu, outline, accessibility check, word count and every keyboard shortcut.

URL: https://editor.vivepdf.com/en/docs/toolbar-and-shortcuts/
Last updated: 2026-11-23

The viveEditor interface comes from `@viveeditor/ui`: a floating toolbar below the text, a small bubble when you select text, a right-click menu for tables, images and other objects, a block menu that opens with `/`, and a word count. This page explains what each part does, how to turn it off and which keyboard shortcuts exist. The one-script build and the framework components show the toolbar already; with the npm packages you call `createUI` yourself.

## Set up the interface

```ts
import { createUI } from '@viveeditor/ui'
import '@viveeditor/ui/style.css'

const ui = createUI(editor, { locale: 'en', theme: 'auto' })
```

`createUI` mounts into the element that holds the editor and removes itself when the editor is destroyed. It only shows tools whose commands are registered: without the table extension there is no table button. The interface talks to the editor only through commands and queries.

| Option | What it does |
| --- | --- |
| `locale` | `'tr'` or `'en'`. Without it, the page's `lang` decides: Turkish if it starts with `tr`, English otherwise. |
| `messages` | Replaces some of the labels with your own text. |
| `theme` | `'light'` (default), `'dark'` or `'auto'`. Use the `--ve-accent` CSS variable for your brand colour. |
| `readability` | `'atesman'`, `'flesch'` or `false`. The default follows the language. |
| `bubble` | `false` turns off the selection bubble. |
| `slash` | `false` turns off the `/` menu. |
| `contextMenu` | `'objects'` (default) opens the editor's menu when you right-click a table, image, link, code block, video or formula; `'always'` opens it on plain text too; `false` keeps the browser menu everywhere. See [Right-click menu](#right-click-menu). |
| `source` | `false` removes the HTML source button. |
| `files` | The File menu; `false` hides it. See [Open, save and print](https://editor.vivepdf.com/en/docs/open-save-print/). |
| `exclude` | Tool names to leave out, such as `['fullscreen', 'shortcuts']`. |
| `autosave` | Keeps a draft of unsaved text. See [Drafts and autosave](https://editor.vivepdf.com/en/docs/autosave-and-drafts/). |
| `plugins` | Extra menus such as mentions, emoji and templates plug in here from `@viveeditor/ui/extras`. |
| `onError` | Receives errors raised in the interface. |

## Floating toolbar

The toolbar sits below the text and stays at the bottom of the screen while you scroll a long article. On phones it moves above the on-screen keyboard.

From left to right: the block type button; font and font size; bold, italic, underline, strikethrough, inline code, clear formatting and format painter; text colour, highlight and text style (superscript, subscript, letter case); bulleted list, numbered list, list style, task list, quote, table, image, video and special characters; alignment and indent, and line spacing; link and find and replace; undo, redo, File and HTML source; outline, accessibility check, keyboard shortcuts and full screen. The word count sits at the end.

Below 560 pixels only bold, italic, link, undo and redo stay in place, and the other tools move to the "More tools" menu. If even those do not fit, link moves first, then redo, then undo; link is still in the selection toolbar. In wider spaces, tools that do not fit move into that menu in a fixed order, but undo, redo and File always stay on the toolbar. The menu shows only the tools that moved, grouped by category.

The HTML source button opens the document's HTML in an editable text area. While it is open the other tools are disabled; when you close it, your changes are applied to the editor.

## Font, size and line spacing

**Font** opens a list of fonts, each shown in its own face; "Default font" removes the font from the selection. The default list has eight families: `serif`, `sans-serif`, `monospace`, `Arial, Helvetica, sans-serif`, `Georgia, serif`, `'Times New Roman', Times, serif`, `'Courier New', Courier, monospace` and `Verdana, Geneva, sans-serif`. To offer your own fonts, configure `FontFamily` from `@viveeditor/ext-format` with `fontFamilies`:

```ts
import { Editor } from '@viveeditor/core'
import { FontFamily, formatExtensions } from '@viveeditor/ext-format'

const fontFamilies = ['Inter, sans-serif', 'Georgia, serif', "'Fira Code', monospace"]

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [
    ...formatExtensions.filter((extension) => extension.name !== 'fontFamily'),
    FontFamily.configure({ fontFamilies }),
  ],
})
```

Each entry is a comma-separated list of plain family names, such as `Inter, sans-serif` or `'Fira Code', monospace`; an entry with anything else throws a `TypeError` when the editor starts. Only fonts from the list are applied: pasted or loaded text keeps its font when it matches an entry, or when its first font name is the first name of an entry (so `"Times New Roman", serif` from Word becomes `'Times New Roman', Times, serif`); other fonts are dropped. The server sanitizer follows the same rule.

> **Give the server the same list**
>
> The server sanitizer keeps only the fonts in its own `fontFamilies` option, which has the same eight families by default. If you change the list in the editor, pass exactly the same list to the sanitizer, or the fonts disappear when the content is saved. See [Server sanitizing](https://editor.vivepdf.com/en/docs/server-sanitizing/).

In code, `setFontFamily(family)` applies an entry of the list, `unsetFontFamily()` removes the font, `editor.query.fontFamily()` returns the entry at the cursor and `editor.query.fontFamilies()` the configured list.

**Font size** shows the size at the cursor in points. Its panel has a field where you type a size from 6 to 96 pt (half points such as 10.5 work), − and + buttons that step through the common sizes, a grid of common sizes from 8 to 72 pt and "Default size", which removes the size. `Ctrl+Shift+.` and `Ctrl+Shift+,` step up and down from the text; text without a size counts as 12 pt.

Sizes are saved in points, such as `<span style="font-size: 10.5pt">`. In code, `setFontSize(14)` takes a number from 6 to 96 and rounds it to the nearest half point; `stepFontSize(1)` and `stepFontSize(-1)` move through `FONT_POINT_PRESETS` (8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48 and 72); `unsetFontSize()` removes the size and `editor.query.fontSizePoints()` returns it as a number, or `null`. The older steps `'tiny'`, `'small'`, `'big'` and `'huge'` still work with `setFontSize`, and documents saved with them load unchanged.

**Line spacing** sets the line height of the selected paragraphs and headings: Single (1), 1.15, 1.5, Double (2), or Default, which removes it. It is saved as `line-height` on the paragraph or heading. Pasted text keeps these four values, and Word's 100%, 115%, 150% and 200% become 1, 1.15, 1.5 and 2; other line heights are dropped. In code, use `setLineHeight('1' | '1.15' | '1.5' | '2' | null)`; `editor.query.lineHeight()` returns the value at the cursor.

Leave any of these out with `exclude: ['fontFamily', 'fontSize', 'lineHeight']`.

## List style and links

**List style** opens a panel while the cursor is in a list. In a bulleted list it sets the bullet: Filled circle, Hollow circle or Square. In a numbered list it sets the numbering (1, 2, 3; a, b, c; A, B, C; i, ii, iii; I, II, III) and the start number, from 0 to 99999. The group that does not fit the list is disabled. The values are saved as `list-style-type` on `ul` and as `type` and `start` on `ol`. In code, use `setBulletStyle('disc' | 'circle' | 'square' | null)`, `setListType('1' | 'a' | 'A' | 'i' | 'I')` and `setListStart(5)`; `editor.query.listStyle()` returns `{ kind: 'bullet', style }` or `{ kind: 'ordered', type, start }`, or `null` outside a list. `exclude: ['listStyle']` removes the button.

**Link** has an "Open in a new tab" checkbox. Such a link is saved with `target="_blank"`, and every link carries `rel="noopener noreferrer nofollow"`. In code, use `setLink({ href, title, newTab: true })`; `editor.query.link()` returns `{ href, title, newTab }` for the link at the cursor, or `null`.

## Outline, accessibility check and full screen

**Outline** lists the document's headings, indented by level. Choose one and the cursor moves to it and the page scrolls there. The button appears only when headings are available.

**Accessibility check** looks for problems a screen reader user would meet and lists them in document order:

- an empty heading, or a heading that skips a level (Heading 2 followed by Heading 4);
- an image without alt text, or a video without a title;
- a table without a header row;
- a link with no text or with vague text such as "click here";
- a text colour with a contrast below 4.5:1 on the background behind it: the page, a table cell colour or a highlight. With the dark theme on, the page is the dark surface.

"Show" next to a problem selects it in the text, and selects the whole image or video for a missing alt text or title; "Check again" runs the check after your changes. The check helps the writer and does not replace a full review.

**Keyboard shortcuts** shows the shortcuts of the tools that are loaded, with the right keys for your operating system. `Alt+0` opens it from the text; on a Mac, `⌃+⌥+0`.

**Full screen** fills the browser window with the editor and keeps the text in a readable column. The page behind it stops scrolling. `Esc` in the text or the button again leaves full screen; while a menu or panel is open, `Esc` closes that first.

Leave out any of these with `exclude: ['outline', 'accessibility', 'shortcuts', 'fullscreen']`. In code, `editor.query.findNodes(['heading'])` and `editor.query.findMarks(['link'])` return the same lists the panels use, as `{ name, attrs, text, from, to }` in document order (at most 2000).

## Selection bubble

When you select text, a small toolbar opens just above the selection. On touch screens it opens below the selection, so your finger does not cover it. It holds bold, italic, link, inline code and clear formatting; plugins such as the [AI assistant](https://editor.vivepdf.com/en/docs/ai-assistant/) add their own buttons. The bubble does not open while an image is selected. `Esc` closes it, and `bubble: false` removes it.

## Right-click menu

Right-clicking an object in the text opens a menu with the actions for that object. The editor selects the object first, so the actions apply to what you clicked.

| Object | Menu |
| --- | --- |
| Table | "Cell", "Row" and "Column" submenus, "Table properties…" and "Delete table"; see [Tables](https://editor.vivepdf.com/en/docs/tables/) |
| Image | "Edit image…", Align left, Align center, Align right, "Copy image address", "Delete image" |
| Link | "Open link" (in a new tab), "Edit link…", "Copy link address", "Remove link" |
| Code block | "Language" submenu, "Copy code", "Delete code block" |
| Video | "Edit video…", "Copy link", "Delete" |
| Formula | "Edit formula…", "Delete" |

- Plain text keeps the browser's own menu, so spelling suggestions stay. With `contextMenu: 'always'` plain text gets the editor's menu as well: Cut, Copy, Bold, Italic, Link and Clear formatting.
- `Shift`+right-click always shows the browser's menu.
- From the keyboard, `Shift+F10` or the menu key opens the menu for the object at the cursor. `↑` and `↓` move, `→` opens a submenu, `←` closes it and `Esc` closes the menu.
- On touch screens the editor leaves the long press to the browser.
- In a read-only editor only the items that copy or open something appear; tables and formulas keep the browser's menu.

`contextMenu: false` turns the menu off.

## The / menu

Type `/` at the start of a paragraph to open the block menu. The letters you type next filter the list. Search ignores Turkish letter marks, and English keywords also work (`/table`, `/video`).

The entries are: Heading 1, 2 and 3, bulleted list, numbered list, task list, quote, code block, table (3×3 with a header row), image, video and divider. Image and video do not insert anything directly; they open their panel.

Move with `↑` and `↓`, choose with `Enter` or `Tab`, and close with `Esc`. Focus stays in the text, and screen readers announce the active entry. The mention, emoji, formula, footnote and template plugins add their own entries.

## Block menu

The button at the start of the toolbar shows the type of the block at the cursor, such as Paragraph, Heading 2 or Quote. Open it to switch between paragraph, Heading 1–3, the lists, quote and code block. Choosing Paragraph also removes a list or quote around the block.

## Word count and readability

The count at the end of the toolbar shows how many words the document has. If you set a [character limit](https://editor.vivepdf.com/en/docs/character-limit/), it shows the characters used and the limit instead. The count updates when you pause typing.

Click the count to open the "Text statistics" panel:

- the readability score (0–100) and its band,
- the number of words and sentences,
- the average sentence length,
- the reading time (based on 200 words per minute).

The Turkish interface uses the Ateşman formula and the English interface uses Flesch. Pass `readability` to choose another formula; `false` hides the score and keeps the statistics. The score needs at least 10 words.

| Band | Ateşman | Flesch |
| --- | --- | --- |
| Very easy | 90 and above | 80 and above |
| Easy | 70–89 | 60–79 |
| Fair | 50–69 | 50–59 |
| Hard | 30–49 | 30–49 |
| Very hard | below 30 | below 30 |

To use the same measure in your own code, call `measureText(text, 'flesch')` from `@viveeditor/ui`.

## Keyboard shortcuts

On a Mac, use `⌘` instead of `Ctrl` and `⌥` instead of `Alt`. The toolbar hints show each shortcut for your operating system. A shortcut works when its extension is loaded.

| Action | Windows and Linux | Mac |
| --- | --- | --- |
| Bold | `Ctrl+B` | `⌘+B` |
| Italic | `Ctrl+I` | `⌘+I` |
| Underline | `Ctrl+U` | `⌘+U` |
| Strikethrough | `Ctrl+Shift+S` | `⌘+⇧+S` |
| Inline code | `Ctrl+E` | `⌘+E` |
| Highlight | `Ctrl+Shift+H` | `⌘+⇧+H` |
| Clear formatting | `Ctrl+&#92;` | `⌘+&#92;` |
| Paste as plain text | `Ctrl+Shift+V` | `⌘+⇧+V` or `⌘+⌥+⇧+V` |
| Heading 1–6 | `Ctrl+Alt+1` … `6` | `⌘+⌥+1` … `6` |
| Bulleted list | `Ctrl+Shift+8` | `⌘+⇧+8` |
| Numbered list | `Ctrl+Shift+7` | `⌘+⇧+7` |
| Task list | `Ctrl+Shift+9` | `⌘+⇧+9` |
| Quote | `Ctrl+Shift+B` | `⌘+⇧+B` |
| Code block | `Ctrl+Alt+C` | `⌘+⌥+C` |
| Align left | `Ctrl+Shift+L` | `⌘+⇧+L` |
| Align center | `Ctrl+Shift+E` | `⌘+⇧+E` |
| Align right | `Ctrl+Shift+R` | `⌘+⇧+R` |
| Justify | `Ctrl+Shift+J` | `⌘+⇧+J` |
| Superscript | `Ctrl+.` | `⌘+.` |
| Subscript | `Ctrl+,` | `⌘+,` |
| Increase font size (next common size) | `Ctrl+Shift+.` | `⌘+⇧+.` |
| Decrease font size | `Ctrl+Shift+,` | `⌘+⇧+,` |
| Increase indent | `Ctrl+]` | `⌘+]` |
| Decrease indent | `Ctrl+[` | `⌘+[` |
| Change letter case | `Shift+F3` | `⇧+F3` |
| Link | `Ctrl+K` | `⌘+K` |
| Find and replace | `Ctrl+F` | `⌘+F` |
| Undo | `Ctrl+Z` | `⌘+Z` |
| Redo | `Ctrl+Shift+Z` or `Ctrl+Y` | `⌘+⇧+Z` or `⌘+Y` |
| New line in the same paragraph | `Shift+Enter` | `⇧+Enter` |
| Move to the toolbar | `Alt+F10` | `⌥+F10` |
| Open the right-click menu | `Shift+F10` or the menu key | `⇧+F10` |
| Keyboard shortcut list | `Alt+0` | `⌃+⌥+0` |
| AI assistant | `Ctrl+J` | `⌘+J` |

Clear formatting removes bold, italic, underline, strikethrough, inline code, text colour, highlight, font, font size, superscript and subscript from the selection and resets the alignment and line spacing of the selected paragraphs and headings. Links and block types such as headings and lists stay. With only a cursor, the text you type next is plain. `ClearFormatting.configure({ keepMarks: ['link', 'code'] })` from `@viveeditor/ext-format` keeps more marks; the command is `editor.commands.clearFormatting()`.

The format painter copies the formatting of the text under the cursor or the start of the selection. Then select other text with the mouse, or with `Shift` and the arrow keys, and the formatting is applied as soon as you let go: the target gets the same bold, italic, underline, strikethrough, inline code, colour and highlight, and links stay. The pointer shows a copy cursor while the painter is on; `Esc` or a second click on the button turns it off. In code the commands are `copyFormat()`, `applyFormat()` and `cancelFormat()`, and `editor.query.isPaintingFormat()` tells whether it is on.

Paste as plain text drops all formatting from the clipboard and takes the style of the text around the cursor; each line becomes a paragraph. Pasted links do not turn into video embeds and Markdown is not converted. Safari has no built-in `⌘+⇧+V`, so the editor reads the clipboard itself and Safari shows a small Paste button to confirm; `⌘+⌥+⇧+V` pastes without that step.

The text style menu sets superscript or subscript and letter case. Font size has its own control (see [Font, size and line spacing](#font-size-and-line-spacing)), so the menu no longer lists sizes and the `fontTiny`, `fontSmall`, `fontNormal`, `fontBig` and `fontHuge` keys of `messages` are gone. Case change follows the language of the text: Turkish text turns `i` into `İ` and `I` into `ı`. With only a cursor, case change and `Shift+F3` act on the word under the cursor; pressing it again cycles UPPER, lower and Title Case.

Indent moves paragraphs and headings in by 2 em steps, up to eight levels; inside lists `Tab` still nests the list. Clear formatting resets the indent too.

While you type, straight quotes become curly quotes, `--` becomes an em dash, `...` an ellipsis, `(c)`, `(r)` and `(tm)` become ©, ® and ™, and `->` / `<-` become arrows. `Backspace` right after the change brings back what you typed. Nothing changes inside code. `Typography.configure({ quotes: null })` from `@viveeditor/ext-format` turns quote replacement off; `quotes: ['«', '»', '‹', '›']` picks other quote marks.

The special characters panel groups punctuation, currency (₺, €, …), math, arrows, accented letters, Greek letters and symbols. Arrow keys move between characters and `Enter` inserts one.

The AI shortcut works only when the [AI assistant](https://editor.vivepdf.com/en/docs/ai-assistant/) plugin is added.

On a Mac, `⌥+0` types `º` on many keyboard layouts, so the shortcut list uses `⌃+⌥+0` there and `⌥+0` keeps typing its character.

### Moving around

- In the toolbar, `←` and `→` move between buttons, and `Home` and `End` jump to the first and last. `Esc` takes you back to the text.
- In a list, `Tab` indents the item and `Shift+Tab` outdents it.
- In a table, `Tab` moves to the next cell and adds a row in the last cell; `Shift+Tab` goes back.
- In a code block, `Tab` indents and `Shift+Tab` outdents.
- To leave a table or code block with the keyboard, press `Esc` and then `Tab`; focus moves to the next element after the editor.
- Panels and menus close with `Esc`, and focus returns to their button or to the text.
- In full screen, `Esc` in the text leaves full screen.

### Typing shortcuts

Some marks typed at the start of a line turn into blocks:

| Type | Result |
| --- | --- |
| `#` to `######` and a space | Heading 1–6 |
| `-`, `*` or `+` and a space | Bulleted list |
| `1.` and a space | Numbered list (another number starts from that number) |
| `[ ]` and a space | Task list (`[x]` starts checked) |
| `>` and a space | Quote |
| `` ``` `` and a space | Code block (you can add a language name) |
| `---` | Divider |

Inside text, `**bold**` or `__bold__`, `*italic*` or `_italic_`, `~~strikethrough~~` and backticks for inline code are formatted as you type.

## Can I turn the toolbar off completely?

Yes. Pass ui false to the framework components or mountEditor; with the npm packages, do not call createUI. Keyboard shortcuts come from the extensions, so they still work without the toolbar.

## Why does the readability score show a dash?

The score needs at least 10 words. For shorter text the panel says "Write at least 10 words for a score." Words, sentences and reading time are still shown.

## Why is a tool missing?

The toolbar only shows tools whose commands are registered. Without the table extension there is no table button, for example. In narrow spaces some tools move to the More tools menu.

## Why does right-clicking plain text show the browser's menu?

So the browser's spelling suggestions stay available. The editor's own menu opens only on tables, images, links, code blocks, videos and formulas. Set contextMenu to 'always' to use it on plain text too.
