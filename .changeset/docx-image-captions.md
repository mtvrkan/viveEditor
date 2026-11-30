---
"@viveeditor/docx": patch
"viveeditor": patch
---

`importDocx` reads image captions back: a paragraph in Word's built-in caption style (found by its style name, so localized documents work too) right after a picture paragraph becomes that image's `figcaption`. A caption paragraph anywhere else stays a normal paragraph. Picture alignment was already read.
