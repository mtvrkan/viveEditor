---
"@viveeditor/sanitize": minor
---

`comments: 'strip' | 'keep'` option. Comment anchors (`<span data-vive-comment="id">`, id `[A-Za-z0-9_-]{1,64}`) are removed by default and kept with `'keep'`, which is meant for stored drafts. The PHP sanitizer gets the same option, a `Threads::cleanJson` validator for comment threads that gives the same result as `cleanThreads`, and the Laravel `ViveHtml` cast now keeps comment anchors while a new `ViveThreads` cast stores only valid threads.
