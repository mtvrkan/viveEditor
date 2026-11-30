---
"@viveeditor/sanitize": patch
---

`sanitizeHtml` counts how much the HTML parser walks its open-element stack and refuses input past a bound with `TOO_COMPLEX`, so deeply nested HTML followed by many end tags no longer takes a second; long quoted attribute values are also skipped in one step by the attribute pre-check.

Text and elements that the parser moves out of a table are inserted without searching the table's siblings again, so `<br>`×99 000 + `<table>` + 700 000 words no longer takes 18 s.
