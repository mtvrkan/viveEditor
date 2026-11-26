---
"@viveeditor/ext-track-changes": minor
"@viveeditor/core": minor
---

New `@viveeditor/ext-track-changes`: a suggestion mode that records typing, deletions and paragraph breaks by author instead of changing the text, with accept and reject per change or all at once (each one undo step). Formatting and structural edits are refused while suggesting, code blocks cannot hold suggestions, input-method typing is marked when the composition ends, pasted HTML cannot carry pending suggestions, and every change attribute is validated. Suggestions are stored as `<ins>`/`<del>` with `data-vive-change`, `data-author`, `data-name` and `data-time`, and paragraph breaks as `data-vive-break` on the paragraph. Core gains `pausesInputRules` so Markdown shortcuts stay quiet while an extension asks, and global attributes can declare a `validate` function. `commitSuggestions()` marks text still being typed with an input method at once (it is also marked on blur), and an edit that cannot be tracked is refused instead of applied untracked.
