---
"@viveeditor/ui": patch
"@viveeditor/ext-comments": patch
"viveeditor": patch
---

The review panel stays fast in long documents: typing inside commented or suggested text rebuilds only the affected card instead of every card, date formatters are reused, and the thread store looks threads up by id instead of scanning the list. With 1,000 threads, typing inside commented text with the panel open dropped from 152 ms to 24 ms per key.
