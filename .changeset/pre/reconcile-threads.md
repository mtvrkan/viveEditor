---
"@viveeditor/ext-comments": minor
---

`reconcileThreads(stored, incoming, { user, moderator?, now? })` merges thread data sent from the browser into the stored threads on the server, so people can only change their own comments: new comments get the saving user and the server time, stored comments keep their author and date, and edits or deletions of someone else's comment are undone unless a moderator saves. The PHP sanitizer gets the same `Threads::reconcile()`, and `Threads::cleanJson()` now throws `INVALID_JSON` for JSON it cannot read instead of returning an empty list, so a broken request cannot wipe the stored comments.
