<div align="center">

<img src="apps/site/public/icon-256.png" width="96" height="96" alt="viveEditor icon">

# viveEditor

**The free rich text editor that suits any website.**

An open-source editor that drops into any page with one script and a textarea, or into React, Vue, Svelte and Angular. Image uploads, tables, video, Word and Markdown files are all included, with no paid tier.

**English** · [Türkçe](README.tr.md)

[Website](https://editor.vivepdf.com/) · [Documentation](https://editor.vivepdf.com/en/docs/) · [Live demo](https://editor.vivepdf.com/#try) · [npm](https://www.npmjs.com/package/viveeditor) · [Changelog](CHANGELOG.md)

[![npm](https://img.shields.io/npm/v/viveeditor?label=npm)](https://www.npmjs.com/package/viveeditor)
[![License: MIT](https://img.shields.io/github/license/mtvrkan/viveeditor)](LICENSE)
![WCAG 2.2 AA](https://img.shields.io/badge/accessibility-WCAG%202.2%20AA-2F8FE6)

<img src=".github/readme/og-en.png" width="800" alt="viveEditor: the free text editor that suits any website">

</div>

## Why viveEditor

- **Everything free.** MIT licensed: image uploads, tables, embeds, Word import and export, track changes and comments. No paid tier and no feature behind a key.
- **Drop-in.** One `<script>` and a `<textarea>`, or a typed npm package for React, Vue, Svelte, Angular and a `<vive-editor>` form field.
- **Safe by default.** The document schema is an allowlist, so unknown markup never reaches the output, and the same rules run on the server in Node, PHP and Laravel.
- **Small and fast.** Every feature is its own package; heavy parts load only when they are used.
- **Accessible.** WCAG 2.2 AA, full keyboard control and screen reader announcements, in Turkish and English.
- **Never lose text.** Drafts survive a closed tab or a browser crash.

## Features

- **Writing** — headings, lists, checklists, quotes, code blocks, text colour, highlight, alignment, links, sub- and superscript, special characters, a `/` block menu and a selection bubble.
- **Paste from Office** — Word, Google Docs and LibreOffice paste arrives clean, with fake bullets turned into real nested lists.
- **Files** — open `.docx`, `.md`, `.html` and `.txt`, save as Word, Markdown or HTML, and print.
- **Images and video** — uploads to your own endpoint with checked addresses, captions and alt-text reminders; YouTube, Vimeo and Spotify players that load nothing until someone presses play.
- **Tables** — merged cells, header rows, column widths and cell colours, kept in Word files too.
- **Find and replace** — matches Turkish capitals correctly: “İSTANBUL” finds “istanbul”.
- **Review** — track changes, comments and live collaboration.
- **Extras on npm** — LaTeX formulas, footnotes, `@` mentions, emoji, templates and an AI assistant that calls your own server.
- **Checks** — readability score, word count and character limit, outline, and an accessibility check for missing alt text, skipped heading levels and low contrast.
- **Your storage** — HTML or the editor's JSON, with a DOM-free `cleanContent` check for the server.

## Install

### One script

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/viveeditor@x.y.z/dist/viveeditor.css" />
<script src="https://cdn.jsdelivr.net/npm/viveeditor@x.y.z/dist/viveeditor.classic.iife.js"></script>

<form method="post">
  <label for="body">Article</label>
  <textarea id="body" name="body" data-editor required></textarea>
</form>
```

Replace `x.y.z` with the exact version you use. The form posts clean HTML under the textarea's name; always [sanitize it again on the server](https://editor.vivepdf.com/en/docs/server-sanitizing/).

### npm

```sh
npm install viveeditor @viveeditor/react
```

```tsx
import 'viveeditor/style.css'
import { ViveEditor } from '@viveeditor/react'

;<ViveEditor value={html} onChange={setHtml} locale="en" label="Article body" />
```

Vue (`v-model`), Svelte (`bind:value`), Angular (`ngModel` and reactive forms) and the `<vive-editor>` form field work the same way. To store JSON instead of HTML, give the component `format="json"`. Both are on the [Frameworks](https://editor.vivepdf.com/en/docs/frameworks/) page.

### Only what you use

`viveeditor` brings every feature. To ship only some, build the editor from the core and the features you pick; `viveeditor/mount` and `@viveeditor/react/core` load nothing else:

```tsx
import '@viveeditor/core/style.css'
import '@viveeditor/ui/style.css'
import { basicExtensions } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { createUI } from '@viveeditor/ui'
import { ViveEditor } from '@viveeditor/react/core'

const extensions = [...basicExtensions, ...listExtensions]

;<ViveEditor
  extensions={extensions}
  ui={(editor) => createUI(editor)}
  format="json"
  value={doc}
  onChange={setDoc}
/>
```

Measured with brotli: the core with text formatting, links and lists is about 69 KB, 114 KB with the toolbar; `viveeditor` with everything is about 155 KB. Without React, `mountEditorCore(host, { extensions, ui })` from `viveeditor/mount` does the same. The JSON uses TipTap's node and mark names; see [`@viveeditor/core`](packages/core/README.md#tiptap-json).

Step-by-step guides: [Your first editor](https://editor.vivepdf.com/en/docs/first-editor/), [Installation](https://editor.vivepdf.com/en/docs/installation/), [Images and uploads](https://editor.vivepdf.com/en/docs/images-and-uploads/), [Security and CSP](https://editor.vivepdf.com/en/docs/security-and-csp/), [Laravel](https://editor.vivepdf.com/en/docs/laravel/), [Troubleshooting](https://editor.vivepdf.com/en/docs/troubleshooting/), [FAQ](https://editor.vivepdf.com/en/docs/faq/).

## Packages

All npm packages are released together with one version number; see [Versioning](https://editor.vivepdf.com/en/docs/versioning/).

<details>
<summary>Every package</summary>

| Package                        | Description                                                        |
| ------------------------------ | ------------------------------------------------------------------ |
| `viveeditor`                   | One script that turns textareas into editors, with the toolbar     |
| `@viveeditor/core`             | Editor engine and extension system built on ProseMirror            |
| `@viveeditor/ui`               | Floating toolbar, selection bubble, `/` menu and panels            |
| `@viveeditor/ext-basic`        | Text formatting, links, headings, quotes, rules, line breaks       |
| `@viveeditor/ext-list`         | Bullet and ordered lists                                           |
| `@viveeditor/ext-format`       | Text alignment, text colour and highlight                          |
| `@viveeditor/ext-task-list`    | Checklists                                                         |
| `@viveeditor/ext-code-block`   | Code blocks with a language picker and optional syntax colouring   |
| `@viveeditor/ext-table`        | Tables with merged cells and column widths                         |
| `@viveeditor/ext-search`       | Find and replace that handles Turkish capitals                     |
| `@viveeditor/ext-image`        | Images with checked addresses, safe uploads and alt-text reminders |
| `@viveeditor/ext-embed`        | YouTube, Vimeo and Spotify players rebuilt from checked links      |
| `@viveeditor/ext-office-paste` | Clean paste from Word, Google Docs and LibreOffice with real lists |
| `@viveeditor/ext-mention`      | `@` mentions with checked ids                                      |
| `@viveeditor/ext-math`         | LaTeX formulas drawn by your own KaTeX                             |
| `@viveeditor/ext-footnote`     | Footnotes edited in place, numbered on published pages             |
| `@viveeditor/emoji-data`       | Compact emoji list for the emoji menu                              |
| `@viveeditor/markdown`         | Markdown import and export, and Markdown-aware paste               |
| `@viveeditor/docx`             | Word (`.docx`) import and export with limits for untrusted files   |
| `@viveeditor/react`            | React component and `useViveEditor` hook                           |
| `@viveeditor/vue`              | Vue component with `v-model` and `useViveEditor` composable        |
| `@viveeditor/svelte`           | Svelte component with `bind:value` and a `use:viveEditor` action   |
| `@viveeditor/angular`          | Angular component for `ngModel` and reactive forms                 |
| `@viveeditor/element`          | `<vive-editor>` form field for any page                            |
| `@viveeditor/sanitize`         | Server-side HTML cleaning for Node that matches the editor output  |
| `viveeditor/sanitizer` (PHP)   | The same sanitizer for PHP 8.4+, without dependencies              |
| `viveeditor/laravel` (PHP)     | Blade component, local editor files and `@viveHtml` for Laravel    |

</details>

## Development

Requirements: Node.js 22.12+ and pnpm 10.

```sh
pnpm install
pnpm dev        # playground on http://localhost:5173
pnpm verify     # lint, typecheck, unit tests, build, size budget, e2e
```

The PHP packages run in Docker, with images pinned by digest:

```sh
scripts/php.sh sanitizer install && scripts/php.sh sanitizer test
node scripts/build-laravel.mjs   # copies the built editor files into the Laravel package
scripts/php.sh laravel install && scripts/php.sh laravel test
```

The public API of each package is recorded in `api/` (`pnpm api:check`, `pnpm api:update`), so a change there is visible in review.

## Website

The site at https://editor.vivepdf.com lives in `apps/site` (Astro, English home at `/`, Turkish home at `/tr/`, with the documentation under `/en/docs/` and `/dokumantasyon/`) and runs a live editor built from this repository. `pnpm --filter @viveeditor/site dev` runs it locally. `scripts/deploy-site.sh` builds it into the `gh-pages` branch for GitHub Pages; add `--push` to publish it.

## Contributing and support

Bug reports and ideas go to [Issues](https://github.com/mtvrkan/viveeditor/issues). Pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). Security problems: please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

MIT — see [LICENSE](LICENSE). viveEditor is part of the [vivePDF](https://vivepdf.com) family.
