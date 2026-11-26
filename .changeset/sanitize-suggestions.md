---
"@viveeditor/sanitize": minor
---

`suggestions: 'reject' | 'accept' | 'keep'` option for track changes. The default `'reject'` publishes only approved text (pending insertions are removed, pending deletions keep their text), `'accept'` publishes the text as if every suggestion were accepted, and `'keep'` keeps validated `<ins>`/`<del>` suggestions and paragraph-break attributes for stored drafts. New limits `maxChangeId`, `maxAuthorId` and `maxAuthorName`. The PHP sanitizer gets the same option with identical output, and the Laravel `ViveHtml` cast keeps suggestions while `@viveHtml` publishes the approved text.
