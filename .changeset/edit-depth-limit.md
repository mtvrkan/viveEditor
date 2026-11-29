---
"@viveeditor/core": minor
"@viveeditor/ext-list": patch
"@viveeditor/ext-task-list": patch
"@viveeditor/ext-basic": patch
"@viveeditor/ext-table": patch
"@viveeditor/collab-server": patch
---

Content made in the editor now stays at most `MAX_EDIT_DEPTH` (32) levels deep, so it always opens again and the collaboration server with default limits always accepts it. `limitDepth(command)` makes a command answer `false` when its change would go deeper; Tab in lists and task lists, `toggleBlockquote` and `insertTable` use it. `insertContent`, `replaceContent` and paste move blocks that would land too deep up a level and keep all text in order, and any other local change past the limit is dropped and reported to `error` listeners as `ViveEditorError('TOO_DEEP')`. Remote changes and `setContent` are not limited, and saved documents up to 256 levels deep still open and can be edited, but not made deeper. The collaboration server's default `limits.depth` is now `MAX_EDIT_DEPTH`.
