---
"@viveeditor/docx": minor
---

Word comments. `exportDocx(editor, { threads })` writes anchored comment threads as real Word comments, with replies and the resolved state. `importDocx` reads Word comments back as comment anchors and returns them in the new `threads` field (pass `comments: false` to skip them).
