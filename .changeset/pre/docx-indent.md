---
"@viveeditor/docx": patch
---

Word export writes paragraph and heading indents as half-inch steps (`w:ind w:left`), and import reads `w:ind w:start`/`w:left` back into the nearest indent level, clamped to 8; list paragraphs keep their indent on the list. Run sizes are also written as `w:szCs`, and a right-to-left or complex-script run without `w:sz` takes its size from `w:szCs`.
