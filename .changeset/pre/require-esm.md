---
"@viveeditor/collab": patch
"@viveeditor/collab-server": patch
"@viveeditor/core": patch
"@viveeditor/docx": patch
"@viveeditor/element": patch
"@viveeditor/emoji-data": patch
"@viveeditor/ext-basic": patch
"@viveeditor/ext-character-count": patch
"@viveeditor/ext-code-block": patch
"@viveeditor/ext-comments": patch
"@viveeditor/ext-embed": patch
"@viveeditor/ext-footnote": patch
"@viveeditor/ext-format": patch
"@viveeditor/ext-image": patch
"@viveeditor/ext-list": patch
"@viveeditor/ext-math": patch
"@viveeditor/ext-mention": patch
"@viveeditor/ext-office-paste": patch
"@viveeditor/ext-search": patch
"@viveeditor/ext-table": patch
"@viveeditor/ext-task-list": patch
"@viveeditor/ext-track-changes": patch
"@viveeditor/markdown": patch
"@viveeditor/react": patch
"@viveeditor/sanitize": patch
"@viveeditor/ui": patch
"viveeditor": patch
"@viveeditor/vue": patch
---

Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
