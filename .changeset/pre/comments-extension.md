---
"@viveeditor/ext-comments": minor
"@viveeditor/core": minor
"@viveeditor/ext-format": patch
---

New `@viveeditor/ext-comments` package. The `Comments` extension anchors comments with a `comment` mark (`<span data-vive-comment="id">`) that may overlap other comments, does not grow while typing at its edge and is stripped from pasted content. Commands `addComment`, `removeComment` and `setActiveComment`, queries `comments`, `commentsAt` and `activeComment`. `@viveeditor/ext-comments/threads` keeps plain-text threads outside the document: `createThreadStore`, `cleanThreads` (drops anything that fails validation) and `createCommentId`. Core adds `isAnnotationMark`, and clear formatting and the format painter now leave annotation marks such as comments in place.
