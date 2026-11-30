---
"@viveeditor/markdown": minor
---

Superscript and subscript are written as `<sup>` and `<sub>` tags and read back by `markdownToHtml`; only balanced, attribute-free `<sup>`/`<sub>` pairs are read, and every other HTML tag stays escaped.
