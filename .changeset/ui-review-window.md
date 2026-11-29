---
"@viveeditor/ui": patch
---

The suggestions tab of the review panel renders only the cards on screen and a few around them, with measured heights and spacers for the rest; the focused card stays in the page, and each card carries `aria-posinset` and `aria-setsize` inside a list. With 200 or more review items the panel count and lists update once typing pauses instead of on every keystroke. In the dark theme, browsers without CSS relative colours show authored text colours in the theme text colour.
