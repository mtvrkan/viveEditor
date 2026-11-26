---
"@viveeditor/docx": minor
"@viveeditor/markdown": minor
"@viveeditor/ui": patch
---

Word tracked changes: suggestions are exported as Word revisions (`w:ins`, `w:del` with `w:delText`, and paragraph-mark revisions), and `importDocx(file, { trackedChanges: 'keep' })` reads insertions, deletions, moves and paragraph-mark revisions back as suggestions, with Word authors marked `word:` and every change counted toward the import limits. The default `'accept'` keeps today's behaviour. The File menu keeps tracked changes when the editor has track changes. Markdown output writes only the approved text: pending insertions are left out and pending deletions are written as plain text.
