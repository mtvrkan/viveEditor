---
"@viveeditor/ext-office-paste": patch
"@viveeditor/ext-format": patch
---

Paste from Word and Google Docs maps paragraph and heading `margin-left` (pt, px, in, cm) to the nearest indent level in 36pt steps, clamped to 8; `text-indent` and list paragraphs are left alone. The indent attribute now clamps a parsed level above a lower `max` to `max` instead of dropping it.
